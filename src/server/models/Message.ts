import mongoose, { Schema, type HydratedDocument, type Model, type Types } from "mongoose";
import type { MessageDirection, MessageStatus, MessageType } from "@/types/api";

export interface IMessage {
  /** WhatsApp message ID (wamid.…); mock mode uses `wamid.mock_<timestamp>`. */
  waMessageId: string;
  conversationId: Types.ObjectId;
  from: string;
  to: string;
  type: MessageType;
  body: string;
  direction: MessageDirection;
  status: MessageStatus;
  errorCode: number | null;
  errorMessage: string | null;
  /** When the message was sent/received (from Meta's timestamp for inbound). */
  timestamp: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type MessageDocument = HydratedDocument<IMessage>;

const messageSchema = new Schema<IMessage>(
  {
    waMessageId: { type: String, required: true, unique: true, index: true, trim: true },
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    from: { type: String, required: true, trim: true },
    to: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["text", "template", "image"],
      default: "text",
      required: true,
    },
    body: { type: String, default: "" },
    direction: {
      type: String,
      enum: ["inbound", "outbound"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "sent", "delivered", "read", "failed"],
      default: "pending",
      required: true,
    },
    errorCode: { type: Number, default: null },
    errorMessage: { type: String, default: null },
    timestamp: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: true }
);

// Paginated history for a conversation, newest first.
messageSchema.index({ conversationId: 1, timestamp: -1 });

export const Message: Model<IMessage> =
  (mongoose.models.Message as Model<IMessage> | undefined) ??
  mongoose.model<IMessage>("Message", messageSchema);

export default Message;