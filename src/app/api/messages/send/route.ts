import { Types } from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse, MessageDTO, SendMessageRequest } from "@/types/api";
import { REALTIME_EVENTS } from "@/types/realtime";
import { requireAgent } from "@/server/auth";
import { connectDB } from "@/server/db";
import { toConversationDTO, toMessageDTO } from "@/server/dto";
import { AppError, isAppError, MetaApiError, NotFoundError, ValidationError } from "@/server/errors";
import type { LeanConversation, LeanMessage } from "@/server/ingest";
import { Conversation } from "@/server/models/Conversation";
import { Message } from "@/server/models/Message";
import { emitRealtime } from "@/server/realtime";
import { sendWhatsAppMessage } from "@/server/whatsapp";
import { isWindowOpen } from "@/server/window";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const MAX_TEXT_LENGTH = 4096;

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/messages/send] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

function parseBody(value: unknown): SendMessageRequest {
  if (typeof value !== "object" || value === null) {
    throw new ValidationError("Request body must be a JSON object");
  }
  const { conversationId, text } = value as Record<string, unknown>;

  if (typeof conversationId !== "string" || !OBJECT_ID_PATTERN.test(conversationId)) {
    throw new ValidationError("conversationId must be a valid conversation id");
  }
  if (typeof text !== "string" || text.trim() === "") {
    throw new ValidationError("text is required");
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new ValidationError(`text must be at most ${MAX_TEXT_LENGTH} characters`);
  }
  return { conversationId, text: text.trim() };
}

/**
 * POST /api/messages/send
 * 1. Validates the session and body
 * 2. Enforces Meta's 24h customer service window (free-form replies only)
 * 3. Saves the outbound message as `pending` BEFORE calling Meta, so a failure is still recorded
 * 4. Sends via `sendWhatsAppMessage` (mock or live), then stores the real wamid and marks it `sent`
 * 5. Broadcasts the message over Socket.IO so every open dashboard updates instantly
 * Delivery receipts (`delivered`, `read`, `failed`) arrive later through the webhook.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    await requireAgent(request);

    const rawBody: unknown = await request.json().catch(() => null);
    const { conversationId, text } = parseBody(rawBody);

    await connectDB();

    const conversation = await Conversation.findById(conversationId).lean<LeanConversation>();
    if (!conversation) {
      throw new NotFoundError("Conversation not found");
    }

    if (!isWindowOpen(conversation.windowExpiresAt ?? null)) {
      throw new AppError(
        "The 24-hour customer service window has closed. Only an approved template message can be sent now.",
        422,
        "WINDOW_CLOSED"
      );
    }

    const outbound = await Message.create({
      // Placeholder keeps the unique index satisfied until Meta (or the mock) returns the real wamid.
      waMessageId: `pending_${new Types.ObjectId().toHexString()}`,
      conversationId: conversation._id,
      from: process.env.WHATSAPP_PHONE_NUMBER_ID || "business",
      to: conversation.waId,
      type: "text",
      body: text,
      direction: "outbound",
      status: "pending",
      errorCode: null,
      errorMessage: null,
      timestamp: new Date(),
    });

    let sent: LeanMessage | null;
    try {
      const result = await sendWhatsAppMessage(conversation.waId, text);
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
            errorMessage: error instanceof Error ? error.message : "Failed to send message",
          },
        },
        { returnDocument: "after" }
      ).lean<LeanMessage>();

      // Other open dashboards should see the failed bubble right away too.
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

    // Same rule as inbound ingestion: only the newest message owns the inbox preview.
    await Conversation.updateOne({ _id: conversation._id }, { $max: { lastMessageAt: message.timestamp } });
    await Conversation.updateOne(
      { _id: conversation._id, lastMessageAt: message.timestamp },
      { $set: { lastMessageText: text } }
    );

    const updatedConversation = await Conversation.findById(conversation._id).lean<LeanConversation>();

    await emitRealtime({
      event: REALTIME_EVENTS.messageNew,
      payload: {
        conversationId: String(conversation._id),
        message: toMessageDTO(message),
        conversation: toConversationDTO(updatedConversation ?? conversation),
      },
    });

    const body: ApiResponse<MessageDTO> = { ok: true, data: toMessageDTO(message) };
    return NextResponse.json(body, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}