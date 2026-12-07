import type { ConversationDTO, MessageDTO } from "@/types/api";

/** Event names shared by the API routes, the Socket.IO server and the browser. */
export const REALTIME_EVENTS = {
  messageNew: "message:new",
  messageStatus: "message:status",
  conversationUpdated: "conversation:updated",
} as const;

export type RealtimeEventName = (typeof REALTIME_EVENTS)[keyof typeof REALTIME_EVENTS];

/** A message was stored (inbound customer message or outbound reply). Includes the updated conversation for the inbox. */
export interface MessageNewPayload {
  conversationId: string;
  message: MessageDTO;
  conversation: ConversationDTO;
}

/** A delivery receipt changed an outbound message's status (sent, delivered, read, failed). */
export interface MessageStatusPayload {
  conversationId: string;
  message: MessageDTO;
}

/** A conversation changed without a new message (for example, it was marked as read). */
export interface ConversationUpdatedPayload {
  conversation: ConversationDTO;
}

/** What API routes hand to the Socket.IO server, which relays `payload` to every connected agent as `event`. */
export type RealtimeEnvelope =
  | { event: typeof REALTIME_EVENTS.messageNew; payload: MessageNewPayload }
  | { event: typeof REALTIME_EVENTS.messageStatus; payload: MessageStatusPayload }
  | { event: typeof REALTIME_EVENTS.conversationUpdated; payload: ConversationUpdatedPayload };

/** Response data of GET /api/auth/socket-token. */
export interface SocketTokenResponse {
  token: string;
}