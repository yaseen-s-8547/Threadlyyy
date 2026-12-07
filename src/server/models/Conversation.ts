import mongoose, { Schema, type HydratedDocument, type Model } from "mongoose";
import type { ConversationStatus } from "@/types/api";

export interface IConversation {
  /** Customer's WhatsApp ID (phone number without "+"). */
  waId: string;
  customerName: string;
  /** Customer phone in display/E.164 form, e.g. "+919876543210". */
  customerPhone: string;
  lastMessageText: string;
  lastMessageAt: Date | null;
  unreadCount: number;
  status: ConversationStatus;
  /** Agent ID/name the conversation is assigned to. */
  assignedTo: string | null;
  /** When the 24h customer service window closes (last inbound + 24h). */
  windowExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ConversationDocument = HydratedDocument<IConversation>;

const conversationSchema = new Schema<IConversation>(
  {
    waId: { type: String, required: true, unique: true, index: true, trim: true },
    customerName: { type: String, required: true, trim: true, default: "Unknown" },
    customerPhone: { type: String, required: true, trim: true },
    lastMessageText: { type: String, default: "" },
    lastMessageAt: { type: Date, default: null },
    unreadCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["open", "resolved", "pending"],
      default: "open",
      required: true,
    },
    assignedTo: { type: String, default: null },
    windowExpiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Inbox listing: filter by status, newest activity first.
conversationSchema.index({ status: 1, lastMessageAt: -1 });
// Agent-specific queues.
conversationSchema.index({ assignedTo: 1, lastMessageAt: -1 });

export const Conversation: Model<IConversation> =
  (mongoose.models.Conversation as Model<IConversation> | undefined) ??
  mongoose.model<IConversation>("Conversation", conversationSchema);

export default Conversation;