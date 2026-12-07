/**
 * API contract types shared between the Next.js frontend and backend.
 * All dates are serialized as ISO-8601 strings over the wire.
 */

export type ConversationStatus = "open" | "resolved" | "pending";

export type MessageType = "text" | "template" | "image";

export type MessageDirection = "inbound" | "outbound";

export type MessageStatus = "pending" | "sent" | "delivered" | "read" | "failed";

/** Client-safe representation of a conversation (a single WhatsApp customer thread). */
export interface ConversationDTO {
  id: string;
  waId: string;
  customerName: string;
  customerPhone: string;
  lastMessageText: string;
  /** ISO-8601 timestamp of the most recent message, or null if none yet. */
  lastMessageAt: string | null;
  unreadCount: number;
  status: ConversationStatus;
  /** Agent ID/name the conversation is assigned to, or null if unassigned. */
  assignedTo: string | null;
  /** ISO-8601 timestamp when the 24h customer service window closes, or null if never opened. */
  windowExpiresAt: string | null;
  /** Server-computed: true while free-form replies are still allowed. */
  isWindowOpen: boolean;
}

/** Client-safe representation of a single message. */
export interface MessageDTO {
  id: string;
  waMessageId: string;
  conversationId: string;
  from: string;
  to: string;
  type: MessageType;
  body: string;
  direction: MessageDirection;
  status: MessageStatus;
  errorCode: number | null;
  errorMessage: string | null;
  /** ISO-8601 timestamp. */
  timestamp: string;
}

/** Authenticated support agent. */
export interface AgentDTO {
  id: string;
  name: string;
  email: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  error: ApiErrorBody;
}

/** Discriminated union returned by every JSON API route. */
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/** Paginated list wrapper (cursor-based, newest-first by default). */
export interface PaginatedResult<T> {
  items: T[];
  /** Opaque cursor for the next page, or null when there are no more results. */
  nextCursor: string | null;
}

/** Body for POST /api/messages/send. */
export interface SendMessageRequest {
  conversationId: string;
  text: string;
}

/** Body for POST /api/conversations/new. */
export interface CreateConversationRequest {
  /** Any format; the server strips non-digits and requires 10-15 digits including country code. */
  phone: string;
  /** Optional display name, stored only when the conversation is first created. */
  name?: string;
  /** Must be one of the server's approved templates (currently only "hello_world"). */
  templateName: string;
  /** Optional; must match the template's configured language if provided. */
  languageCode?: string;
}

export interface CreateConversationResponse {
  conversation: ConversationDTO;
  message: MessageDTO;
}