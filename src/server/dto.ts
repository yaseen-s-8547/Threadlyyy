import type { Types } from "mongoose";
import type { ConversationDTO, MessageDTO } from "@/types/api";
import type { IConversation } from "@/server/models/Conversation";
import type { IMessage } from "@/server/models/Message";
import { isWindowOpen } from "@/server/window";

/** Accepts both hydrated Mongoose documents and `.lean()` results. */
type ConversationSource = IConversation & { _id: Types.ObjectId };
type MessageSource = IMessage & { _id: Types.ObjectId };

function toIso(value: Date | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Explicit field-by-field mapping (no spreading) so internal fields such as
 * `__v` or any future server-only column can never leak to the client.
 */
export function toConversationDTO(conversation: ConversationSource, now: Date = new Date()): ConversationDTO {
  return {
    id: String(conversation._id),
    waId: conversation.waId,
    customerName: conversation.customerName,
    customerPhone: conversation.customerPhone,
    lastMessageText: conversation.lastMessageText ?? "",
    lastMessageAt: toIso(conversation.lastMessageAt),
    unreadCount: conversation.unreadCount ?? 0,
    status: conversation.status,
    assignedTo: conversation.assignedTo ?? null,
    windowExpiresAt: toIso(conversation.windowExpiresAt),
    isWindowOpen: isWindowOpen(conversation.windowExpiresAt ?? null, now),
  };
}

export function toMessageDTO(message: MessageSource): MessageDTO {
  return {
    id: String(message._id),
    waMessageId: message.waMessageId,
    conversationId: String(message.conversationId),
    from: message.from,
    to: message.to,
    type: message.type,
    body: message.body ?? "",
    direction: message.direction,
    status: message.status,
    errorCode: message.errorCode ?? null,
    errorMessage: message.errorMessage ?? null,
    timestamp: toIso(message.timestamp) ?? new Date(0).toISOString(),
  };
}

export function toConversationDTOs(conversations: ConversationSource[], now: Date = new Date()): ConversationDTO[] {
  return conversations.map((conversation) => toConversationDTO(conversation, now));
}

export function toMessageDTOs(messages: MessageSource[]): MessageDTO[] {
  return messages.map((message) => toMessageDTO(message));
}