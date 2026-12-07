import type { Types } from "mongoose";
import type { MessageStatus } from "@/types/api";
import type { WhatsAppStatus } from "@/types/whatsapp";
import { connectDB } from "@/server/db";
import { Conversation, type IConversation } from "@/server/models/Conversation";
import { Message, type IMessage } from "@/server/models/Message";
import {
  parseWebhook,
  type IncomingMessageEvent,
  type StatusUpdateEvent,
  type WebhookEvent,
} from "@/server/parseWebhook";
import { toConversationDTO, toMessageDTO } from "@/server/dto";
import { emitRealtime } from "@/server/realtime";
import { computeWindowExpiresAt } from "@/server/window";
import { REALTIME_EVENTS, type RealtimeEnvelope } from "@/types/realtime";

export type LeanConversation = IConversation & { _id: Types.ObjectId };
export type LeanMessage = IMessage & { _id: Types.ObjectId };

export interface IngestMessageResult {
  /** True when this wamid was already stored (Meta retries webhooks), so nothing changed. */
  duplicate: boolean;
  conversation: LeanConversation;
  message: LeanMessage | null;
}

export type StatusIngestOutcome = "updated" | "ignored" | "not_found";

export interface IngestStatusResult {
  outcome: StatusIngestOutcome;
  /** The message after the update (null when not found or ignored). */
  message: LeanMessage | null;
}

export interface IngestSummary {
  received: number;
  messagesIngested: number;
  duplicates: number;
  statusesApplied: number;
  statusesIgnored: number;
  failed: number;
}

/**
 * Status transitions only move forward. `failed` is terminal, and a late/out-of-order
 * receipt (e.g. `sent` arriving after `read`) never regresses a message.
 */
const ALLOWED_PREVIOUS_STATUS: Record<WhatsAppStatus, MessageStatus[]> = {
  sent: ["pending"],
  delivered: ["pending", "sent"],
  read: ["pending", "sent", "delivered"],
  failed: ["pending", "sent"],
};

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === 11000;
}

async function findOrCreateConversation(event: IncomingMessageEvent): Promise<LeanConversation> {
  const update = {
    $setOnInsert: {
      waId: event.waId,
      customerName: event.customerName,
      customerPhone: `+${event.waId}`,
      lastMessageText: "",
      lastMessageAt: null,
      unreadCount: 0,
      status: "open" as const,
      assignedTo: null,
      windowExpiresAt: null,
    },
  };

  // Two concurrent first messages can both try to insert; the loser hits the unique index and retries as a find.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const conversation = await Conversation.findOneAndUpdate({ waId: event.waId }, update, {
        upsert: true,
        new: true,
      }).lean<LeanConversation>();
      if (conversation) {
        return conversation;
      }
    } catch (error) {
      if (!isDuplicateKeyError(error) || attempt === 1) {
        throw error;
      }
    }
  }
  throw new Error(`Failed to find or create conversation for waId ${event.waId}`);
}

/**
 * Stores an inbound customer message:
 *  1. finds or creates the conversation
 *  2. persists the message (unique `waMessageId` makes retries idempotent)
 *  3. bumps `unreadCount`, refreshes last-message preview, resets the 24h window, reopens resolved threads
 */
export async function ingestIncomingMessage(event: IncomingMessageEvent): Promise<IngestMessageResult> {
  await connectDB();

  const conversation = await findOrCreateConversation(event);

  let message: LeanMessage;
  try {
    const created = await Message.create({
      waMessageId: event.waMessageId,
      conversationId: conversation._id,
      from: event.waId,
      to: event.displayPhoneNumber || event.phoneNumberId,
      type: event.type,
      body: event.body,
      direction: "inbound",
      status: "delivered",
      errorCode: null,
      errorMessage: null,
      timestamp: event.timestamp,
    });
    message = created.toObject() as LeanMessage;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return { duplicate: true, conversation, message: null };
    }
    throw error;
  }

  const windowExpiresAt = computeWindowExpiresAt(event.timestamp);
  const hasRealName = event.customerName !== "" && event.customerName !== event.waId;

  // Counters and "never move backwards" fields: safe even if messages arrive out of order.
  await Conversation.updateOne(
    { _id: conversation._id },
    {
      $inc: { unreadCount: 1 },
      $max: { lastMessageAt: event.timestamp, windowExpiresAt },
      ...(hasRealName ? { $set: { customerName: event.customerName } } : {}),
    }
  );

  // Only the newest message owns the inbox preview text.
  await Conversation.updateOne(
    { _id: conversation._id, lastMessageAt: event.timestamp },
    { $set: { lastMessageText: event.body } }
  );

  // A customer writing back reopens a resolved thread.
  await Conversation.updateOne({ _id: conversation._id, status: "resolved" }, { $set: { status: "open" } });

  const updatedConversation = await Conversation.findById(conversation._id).lean<LeanConversation>();

  return { duplicate: false, conversation: updatedConversation ?? conversation, message };
}

/**
 * Applies a delivery receipt to an outbound message. The transition is a single atomic
 * conditional update, so concurrent or out-of-order receipts cannot corrupt the status.
 */
export async function ingestStatusUpdate(event: StatusUpdateEvent): Promise<IngestStatusResult> {
  await connectDB();

  const set: { status: WhatsAppStatus; errorCode?: number | null; errorMessage?: string | null } = {
    status: event.status,
  };
  if (event.status === "failed") {
    set.errorCode = event.errorCode;
    set.errorMessage = event.errorMessage;
  }

  const updated = await Message.findOneAndUpdate(
    {
      waMessageId: event.waMessageId,
      direction: "outbound",
      status: { $in: ALLOWED_PREVIOUS_STATUS[event.status] },
    },
    { $set: set },
    { new: true }
  ).lean<LeanMessage>();

  if (updated) {
    return { outcome: "updated", message: updated };
  }

  const exists = await Message.exists({ waMessageId: event.waMessageId, direction: "outbound" });
  return { outcome: exists ? "ignored" : "not_found", message: null };
}

/**
 * Entry point for the webhook route: parses a raw Meta payload and ingests every event.
 * A failure on one event is logged and counted, but does not stop the rest of the batch.
 */
export async function ingestWebhookPayload(payload: unknown): Promise<IngestSummary> {
  const events: WebhookEvent[] = parseWebhook(payload);
  console.log("👉 [DEBUG 1] PARSED EVENTS COUNT:", events.length);
  console.log("👉 [DEBUG 1] PARSED EVENTS DATA:", JSON.stringify(events, null, 2));

  const summary: IngestSummary = {
    received: events.length,
    messagesIngested: 0,
    duplicates: 0,
    statusesApplied: 0,
    statusesIgnored: 0,
    failed: 0,
  };
  const envelopes: RealtimeEnvelope[] = [];

  for (const event of events) {
    try {
      if (event.kind === "message") {
        console.log("👉 [DEBUG 2] PROCESSING MESSAGE EVENT:", event.waMessageId);
        const result = await ingestIncomingMessage(event);
        console.log("👉 [DEBUG 3] DB UPSERT SUCCESS! CONVERSATION ID:", result.conversation._id);
        if (result.duplicate) {
          console.log("👉 [DEBUG 3b] MESSAGE MARKED AS DUPLICATE (ALREADY STORED)");
          summary.duplicates += 1;
        } else {
          summary.messagesIngested += 1;
          if (result.message) {
            envelopes.push({
              event: REALTIME_EVENTS.messageNew,
              payload: {
                conversationId: String(result.conversation._id),
                message: toMessageDTO(result.message),
                conversation: toConversationDTO(result.conversation),
              },
            });
          }
        }
      } else {
        console.log("👉 [DEBUG 2] PROCESSING STATUS UPDATE:", event.waMessageId, event.status);
        const result = await ingestStatusUpdate(event);
        console.log("👉 [DEBUG 3] STATUS OUTCOME:", result.outcome);
        if (result.outcome === "updated") {
          summary.statusesApplied += 1;
          if (result.message) {
            envelopes.push({
              event: REALTIME_EVENTS.messageStatus,
              payload: {
                conversationId: String(result.message.conversationId),
                message: toMessageDTO(result.message),
              },
            });
          }
        } else {
          summary.statusesIgnored += 1;
        }
      }
    } catch (error) {
      summary.failed += 1;
      console.error(`❌ [DEBUG ERROR] CRASHED ON ${event.kind} EVENT:`, error);
    }
  }

  for (const envelope of envelopes) {
    const socketOk = await emitRealtime(envelope);
    console.log("👉 [DEBUG 4] SOCKET EMIT RESULT:", socketOk ? "SUCCESS" : "FAILED/SKIPPED");
    if (!socketOk) {
      break;
    }
  }

  console.log("👉 [DEBUG 5] FINAL INGEST SUMMARY:", JSON.stringify(summary));
  return summary;
}