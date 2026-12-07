/**
 * Strict typings for the Meta WhatsApp Cloud API webhook payloads (Graph v25.0).
 * Reference: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components
 *
 * Note: Meta sends all numeric-looking fields (timestamps, ids) as strings.
 */

/** Error object attached to failed statuses, failed messages, or value-level errors. */
export interface WhatsAppError {
  code: number;
  title?: string;
  message?: string;
  type?: string;
  href?: string;
  error_data?: {
    details: string;
  };
  error_subcode?: number;
  fbtrace_id?: string;
}

/** Customer profile information included alongside inbound messages. */
export interface WhatsAppContact {
  wa_id: string;
  user_id?: string;
  profile: {
    name: string;
  };
}

export interface WhatsAppTextContent {
  body: string;
}

export interface WhatsAppMediaContent {
  id: string;
  mime_type: string;
  sha256: string;
  caption?: string;
  filename?: string;
  animated?: boolean;
  voice?: boolean;
}

export interface WhatsAppLocationContent {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
  url?: string;
}

export interface WhatsAppReactionContent {
  message_id: string;
  emoji?: string;
}

export interface WhatsAppButtonContent {
  text: string;
  payload: string;
}

export interface WhatsAppInteractiveReply {
  type: "button_reply" | "list_reply";
  button_reply?: {
    id: string;
    title: string;
  };
  list_reply?: {
    id: string;
    title: string;
    description?: string;
  };
}

/** Present when the customer's message is a reply to / forward of another message. */
export interface WhatsAppMessageContext {
  from?: string;
  id?: string;
  forwarded?: boolean;
  frequently_forwarded?: boolean;
  referred_product?: {
    catalog_id: string;
    product_retailer_id: string;
  };
}

export type WhatsAppMessageType =
  | "text"
  | "image"
  | "audio"
  | "video"
  | "document"
  | "sticker"
  | "location"
  | "contacts"
  | "interactive"
  | "button"
  | "reaction"
  | "order"
  | "system"
  | "unsupported";

/** An inbound customer message as delivered in `value.messages[]`. */
export interface WhatsAppMessage {
  /** Customer's WhatsApp ID (phone number without "+"). */
  from: string;
  /** Unique WhatsApp message ID (wamid.…). */
  id: string;
  /** Unix epoch seconds, as a string. */
  timestamp: string;
  type: WhatsAppMessageType;
  text?: WhatsAppTextContent;
  image?: WhatsAppMediaContent;
  audio?: WhatsAppMediaContent;
  video?: WhatsAppMediaContent;
  document?: WhatsAppMediaContent;
  sticker?: WhatsAppMediaContent;
  location?: WhatsAppLocationContent;
  reaction?: WhatsAppReactionContent;
  button?: WhatsAppButtonContent;
  interactive?: WhatsAppInteractiveReply;
  context?: WhatsAppMessageContext;
  errors?: WhatsAppError[];
}

export type WhatsAppStatus = "sent" | "delivered" | "read" | "failed";

export interface WhatsAppStatusConversation {
  id: string;
  expiration_timestamp?: string;
  origin?: {
    type: string;
  };
}

export interface WhatsAppStatusPricing {
  billable?: boolean;
  pricing_model?: string;
  category?: string;
  type?: string;
}

/** A delivery receipt / status transition for an outbound message in `value.statuses[]`. */
export interface WhatsAppStatusUpdate {
  /** The wamid of the outbound message this status refers to. */
  id: string;
  status: WhatsAppStatus;
  /** Unix epoch seconds, as a string. */
  timestamp: string;
  /** The customer's WhatsApp ID. */
  recipient_id: string;
  conversation?: WhatsAppStatusConversation;
  pricing?: WhatsAppStatusPricing;
  /** Populated when status === "failed" (e.g. code 131031). */
  errors?: WhatsAppError[];
}

export interface WhatsAppMetadata {
  display_phone_number: string;
  phone_number_id: string;
}

/** The `value` object of a `messages` webhook change. */
export interface WhatsAppValue {
  messaging_product: "whatsapp";
  metadata: WhatsAppMetadata;
  contacts?: WhatsAppContact[];
  messages?: WhatsAppMessage[];
  statuses?: WhatsAppStatusUpdate[];
  errors?: WhatsAppError[];
}

export interface WhatsAppChange {
  field: string;
  value: WhatsAppValue;
}

export interface WhatsAppEntry {
  /** WhatsApp Business Account (WABA) ID. */
  id: string;
  changes: WhatsAppChange[];
}

export interface WhatsAppWebhookPayload {
  object: "whatsapp_business_account" | string;
  entry: WhatsAppEntry[];
}