import type { MessageType } from "@/types/api";
import type {
  WhatsAppError,
  WhatsAppMessage,
  WhatsAppStatus,
  WhatsAppStatusUpdate,
  WhatsAppValue,
  WhatsAppWebhookPayload,
} from "@/types/whatsapp";

/** A customer message, normalized from `value.messages[]` + `value.contacts[]`. */
export interface IncomingMessageEvent {
  kind: "message";
  waMessageId: string;
  /** Customer's WhatsApp ID (phone number without "+"). */
  waId: string;
  /** Profile name, or the waId when Meta did not send a contact profile. */
  customerName: string;
  type: MessageType;
  body: string;
  timestamp: Date;
  /** Business number the customer wrote to. */
  displayPhoneNumber: string;
  phoneNumberId: string;
}

/** A delivery receipt / failure for an outbound message, normalized from `value.statuses[]`. */
export interface StatusUpdateEvent {
  kind: "status";
  waMessageId: string;
  status: WhatsAppStatus;
  recipientId: string;
  timestamp: Date;
  errorCode: number | null;
  errorMessage: string | null;
  phoneNumberId: string;
}

export type WebhookEvent = IncomingMessageEvent | StatusUpdateEvent;

const VALID_STATUSES: readonly WhatsAppStatus[] = ["sent", "delivered", "read", "failed"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWebhookPayload(payload: unknown): payload is WhatsAppWebhookPayload {
  return (
    isRecord(payload) &&
    payload.object === "whatsapp_business_account" &&
    Array.isArray(payload.entry)
  );
}

/** Meta sends epoch seconds as a string. Falls back to `fallback` if missing/invalid. */
function parseTimestamp(raw: string | undefined, fallback: Date = new Date()): Date {
  if (typeof raw !== "string" || raw.trim() === "") {
    return fallback;
  }
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return fallback;
  }
  return new Date(seconds * 1000);
}

/**
 * Maps any Meta message type to our internal (text | image) model.
 * Returns null for message types that should not create a chat message (reactions).
 */
function describeMessage(message: WhatsAppMessage): { type: MessageType; body: string } | null {
  switch (message.type) {
    case "text":
      return { type: "text", body: message.text?.body ?? "" };
    case "image":
      return { type: "image", body: message.image?.caption?.trim() || "[Image]" };
    case "button":
      return { type: "text", body: message.button?.text ?? "[Button reply]" };
    case "interactive": {
      const reply = message.interactive;
      const title = reply?.button_reply?.title ?? reply?.list_reply?.title;
      return { type: "text", body: title ?? "[Interactive reply]" };
    }
    case "audio":
      return { type: "text", body: "[Audio message]" };
    case "video":
      return { type: "text", body: message.video?.caption?.trim() || "[Video]" };
    case "document":
      return {
        type: "text",
        body: message.document?.caption?.trim() || message.document?.filename || "[Document]",
      };
    case "sticker":
      return { type: "text", body: "[Sticker]" };
    case "location": {
      const label = message.location?.name ?? message.location?.address;
      return { type: "text", body: label ? `[Location] ${label}` : "[Location]" };
    }
    case "contacts":
      return { type: "text", body: "[Contact card]" };
    case "order":
      return { type: "text", body: "[Order]" };
    case "reaction":
      return null;
    case "system":
    case "unsupported":
    default:
      return { type: "text", body: "[Unsupported message]" };
  }
}

function extractError(errors: WhatsAppError[] | undefined): { code: number | null; message: string | null } {
  const first = Array.isArray(errors) ? errors[0] : undefined;
  if (!first) {
    return { code: null, message: null };
  }
  return {
    code: typeof first.code === "number" ? first.code : null,
    message: first.message ?? first.error_data?.details ?? first.title ?? null,
  };
}

function parseStatus(status: WhatsAppStatusUpdate, phoneNumberId: string): StatusUpdateEvent | null {
  if (!status || typeof status.id !== "string" || !VALID_STATUSES.includes(status.status)) {
    return null;
  }
  const error = status.status === "failed" ? extractError(status.errors) : { code: null, message: null };
  return {
    kind: "status",
    waMessageId: status.id,
    status: status.status,
    recipientId: typeof status.recipient_id === "string" ? status.recipient_id : "",
    timestamp: parseTimestamp(status.timestamp),
    errorCode: error.code,
    errorMessage: error.message,
    phoneNumberId,
  };
}

function parseValue(value: WhatsAppValue): WebhookEvent[] {
  const events: WebhookEvent[] = [];
  const phoneNumberId = String(value.metadata.phone_number_id ?? "");
  const displayPhoneNumber = String(value.metadata.display_phone_number ?? "");

  const names = new Map<string, string>();
  if (Array.isArray(value.contacts)) {
    for (const contact of value.contacts) {
      if (contact && typeof contact.wa_id === "string") {
        names.set(contact.wa_id, contact.profile?.name ?? "");
      }
    }
  }

  if (Array.isArray(value.messages)) {
    for (const message of value.messages) {
      if (!message || typeof message.id !== "string" || typeof message.from !== "string") {
        continue;
      }
      const described = describeMessage(message);
      if (!described) {
        continue;
      }
      events.push({
        kind: "message",
        waMessageId: message.id,
        waId: message.from,
        customerName: names.get(message.from)?.trim() || message.from,
        type: described.type,
        body: described.body,
        timestamp: parseTimestamp(message.timestamp),
        displayPhoneNumber,
        phoneNumberId,
      });
    }
  }

  if (Array.isArray(value.statuses)) {
    for (const status of value.statuses) {
      const event = parseStatus(status, phoneNumberId);
      if (event) {
        events.push(event);
      }
    }
  }

  return events;
}

/**
 * Normalizes a raw Meta webhook payload into internal events.
 * Never throws: malformed payloads, non-`messages` fields, and unknown
 * statuses/types are skipped so a single odd item cannot break a whole batch.
 */
export function parseWebhook(payload: unknown): WebhookEvent[] {
  if (!isWebhookPayload(payload)) {
    return [];
  }

  const events: WebhookEvent[] = [];
  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) {
      continue;
    }
    for (const change of entry.changes) {
      if (!isRecord(change) || change.field !== "messages") {
        continue;
      }
      const value = change.value;
      if (!isRecord(value) || !isRecord(value.metadata)) {
        continue;
      }
      events.push(...parseValue(value as unknown as WhatsAppValue));
    }
  }

  return events;
}
