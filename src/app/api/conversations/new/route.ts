import { Types } from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse, CreateConversationRequest, CreateConversationResponse } from "@/types/api";
import { REALTIME_EVENTS } from "@/types/realtime";
import { requireAgent } from "@/server/auth";
import { connectDB } from "@/server/db";
import { toConversationDTO, toMessageDTO } from "@/server/dto";
import { isAppError, MetaApiError, ValidationError } from "@/server/errors";
import type { LeanConversation, LeanMessage } from "@/server/ingest";
import { Conversation } from "@/server/models/Conversation";
import { Message } from "@/server/models/Message";
import { emitRealtime } from "@/server/realtime";
import { sendWhatsAppTemplateMessage, type TemplateBodyParam } from "@/server/whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_PHONE_DIGITS = 10;
/** E.164 allows at most 15 digits. */
const MAX_PHONE_DIGITS = 15;
const MAX_NAME_LENGTH = 100;
/** Greeting used when we have no usable name: "Hi there, ..." */
const NAME_FALLBACK = "there";

interface ApprovedTemplate {
  languageCode: string;
  buildBodyParams: (recipientName: string) => TemplateBodyParam[];
}

/** Server-side allowlist: agents can only trigger templates listed here. */
const APPROVED_TEMPLATES: ReadonlyMap<string, ApprovedTemplate> = new Map([
  [
    "start_conversation",
    {
      languageCode: "en",
      // Template body: "Hi {{name}}, we are reaching out from Threadly. Reply to this message whenever you are ready to chat."
      buildBodyParams: (recipientName: string) => [{ name: "name", text: recipientName }],
    },
  ],
]);

interface ParsedBody {
  cleanPhone: string;
  name: string;
  templateName: string;
  template: ApprovedTemplate;
}

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/conversations/new] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

function parseBody(value: unknown): ParsedBody {
  if (typeof value !== "object" || value === null) {
    throw new ValidationError("Request body must be a JSON object");
  }
  const { phone, name, templateName, languageCode } = value as Partial<Record<keyof CreateConversationRequest, unknown>>;

  if (typeof phone !== "string") {
    throw new ValidationError("phone is required");
  }
  const cleanPhone = phone.replace(/\D/g, "");
  if (cleanPhone.length < MIN_PHONE_DIGITS || cleanPhone.length > MAX_PHONE_DIGITS) {
    throw new ValidationError(
      `phone must contain ${MIN_PHONE_DIGITS}-${MAX_PHONE_DIGITS} digits including the country code`
    );
  }

  if (typeof templateName !== "string" || templateName.trim() === "") {
    throw new ValidationError("templateName is required");
  }
  const template = APPROVED_TEMPLATES.get(templateName);
  if (!template) {
    throw new ValidationError(`Template "${templateName}" is not available`);
  }
  if (languageCode !== undefined && languageCode !== template.languageCode) {
    throw new ValidationError(`languageCode for ${templateName} must be ${template.languageCode}`);
  }

  if (name !== undefined && typeof name !== "string") {
    throw new ValidationError("name must be a string");
  }
  const trimmedName = (name ?? "").trim();
  if (trimmedName.length > MAX_NAME_LENGTH) {
    throw new ValidationError(`name must be at most ${MAX_NAME_LENGTH} characters`);
  }

  return { cleanPhone, name: trimmedName, templateName, template };
}

/**
 * Picks the name used in the template greeting: the first usable candidate, else "there".
 * The Conversation schema defaults `customerName` to "Unknown", which must never be sent to a customer.
 */
function resolveRecipientName(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    const value = (candidate ?? "").trim();
    if (value !== "" && value.toLowerCase() !== "unknown") {
      return value;
    }
  }
  return NAME_FALLBACK;
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === 11000;
}

/**
 * Creates the conversation if it does not exist, otherwise reopens it as `open`.
 * Deliberately does NOT touch unreadCount, assignedTo, an existing name or windowExpiresAt:
 * only an inbound customer reply (ingest.ts) opens the 24h window.
 * Retries once because two concurrent upserts can race on the unique waId index.
 */
async function upsertConversation(waId: string, name: string): Promise<LeanConversation> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const conversation = await Conversation.findOneAndUpdate(
        { waId },
        {
          $set: { status: "open" },
          $setOnInsert: {
            customerPhone: `+${waId}`,
            ...(name !== "" ? { customerName: name } : {}),
          },
        },
        { upsert: true, returnDocument: "after" }
      ).lean<LeanConversation>();
      if (!conversation) {
        throw new Error("Conversation upsert returned no document");
      }
      return conversation;
    } catch (error) {
      lastError = error;
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }
  }
  throw lastError;
}

/**
 * POST /api/conversations/new
 * Starts (or re-engages) a conversation with an approved template message.
 * 1. Validates the session and body, normalises the phone to digits (`waId`)
 * 2. Upserts the conversation
 * 3. Saves the outbound template message as `pending` BEFORE calling Meta
 * 4. Sends via `sendWhatsAppTemplateMessage`, then stores the real wamid and marks it `sent` (or `failed`)
 * 5. Broadcasts `message:new` and `conversation:updated`
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAgent(request);

    const rawBody: unknown = await request.json().catch(() => null);
    const { cleanPhone, name, templateName, template } = parseBody(rawBody);

    await connectDB();

    const conversation = await upsertConversation(cleanPhone, name);
    const recipientName = resolveRecipientName(name, conversation.customerName);

    const outbound = await Message.create({
      waMessageId: `pending_${new Types.ObjectId().toHexString()}`,
      conversationId: conversation._id,
      from: process.env.WHATSAPP_PHONE_NUMBER_ID || "business",
      to: conversation.waId,
      type: "template",
      body: `[Template: ${templateName}]`,
      direction: "outbound",
      status: "pending",
      errorCode: null,
      errorMessage: null,
      timestamp: new Date(),
    });

    let sent: LeanMessage | null;
    try {
      const result = await sendWhatsAppTemplateMessage({
        to: conversation.waId,
        templateName,
        languageCode: template.languageCode,
        bodyParams: template.buildBodyParams(recipientName),
      });
      sent = await Message.findByIdAndUpdate(
        outbound._id,
        { $set: { waMessageId: result.waMessageId, status: "sent" } },
        { returnDocument: "after" }
      ).lean<LeanMessage>();
    } catch (error) {
      const failed = await Message.findByIdAndUpdate(
        outbound._id,
        {
          $set: {
            status: "failed",
            errorCode: error instanceof MetaApiError ? error.metaCode ?? null : null,
            errorMessage: error instanceof Error ? error.message : "Failed to send template",
          },
        },
        { returnDocument: "after" }
      ).lean<LeanMessage>();

      if (failed) {
        await emitRealtime({
          event: REALTIME_EVENTS.messageNew,
          payload: {
            conversationId: String(conversation._id),
            message: toMessageDTO(failed),
            conversation: toConversationDTO(conversation),
          },
        });
      }
      throw error;
    }

    const message = sent ?? (outbound.toObject() as LeanMessage);

    // Same rule as the send route: only the newest message owns the inbox preview.
    await Conversation.updateOne({ _id: conversation._id }, { $max: { lastMessageAt: message.timestamp } });
    await Conversation.updateOne(
      { _id: conversation._id, lastMessageAt: message.timestamp },
      { $set: { lastMessageText: message.body } }
    );

    const updatedConversation = (await Conversation.findById(conversation._id).lean<LeanConversation>()) ?? conversation;
    const conversationDTO = toConversationDTO(updatedConversation);
    const messageDTO = toMessageDTO(message);

    await emitRealtime({
      event: REALTIME_EVENTS.messageNew,
      payload: { conversationId: String(conversation._id), message: messageDTO, conversation: conversationDTO },
    });
    await emitRealtime({
      event: REALTIME_EVENTS.conversationUpdated,
      payload: { conversation: conversationDTO },
    });

    const body: ApiResponse<CreateConversationResponse> = {
      ok: true,
      data: { conversation: conversationDTO, message: messageDTO },
    };
    return NextResponse.json(body, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}