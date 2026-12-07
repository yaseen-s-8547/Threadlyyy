import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse, ConversationDTO, ConversationStatus } from "@/types/api";
import { requireAgent } from "@/server/auth";
import { connectDB } from "@/server/db";
import { toConversationDTOs } from "@/server/dto";
import { isAppError, ValidationError } from "@/server/errors";
import type { LeanConversation } from "@/server/ingest";
import { Conversation } from "@/server/models/Conversation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_VALUES: readonly ConversationStatus[] = ["open", "resolved", "pending"];
const SORT_VALUES = ["recent", "unread", "oldest"] as const;
type SortKey = (typeof SORT_VALUES)[number];

const SORT_SPECS: Record<SortKey, Record<string, 1 | -1>> = {
  recent: { lastMessageAt: -1, _id: -1 },
  unread: { unreadCount: -1, lastMessageAt: -1, _id: -1 },
  oldest: { lastMessageAt: 1, _id: 1 },
};

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const MAX_SEARCH_LENGTH = 100;

interface ConversationFilter {
  status?: ConversationStatus | { $in: ConversationStatus[] };
  assignedTo?: string | null;
  unreadCount?: { $gt: number };
  $or?: Array<{ customerName?: RegExp; customerPhone?: RegExp; waId?: RegExp }>;
}

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/conversations] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /api/conversations
 *
 * Query params (all optional):
 *  - status:     "active" (default: open + pending) | "all" | "open" | "pending" | "resolved"
 *  - assignedTo: "me" | "unassigned" | <agent id/name>
 *  - unread:     "true" -> only conversations with unread messages
 *  - search:     matches customer name, phone, or WhatsApp ID
 *  - sort:       "recent" (default) | "unread" | "oldest"
 *  - limit:      1-200 (default 100)
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const agent = await requireAgent(request);
    const params = request.nextUrl.searchParams;
    const filter: ConversationFilter = {};

    const statusParam = params.get("status") ?? "active";
    if (statusParam === "active") {
      filter.status = { $in: ["open", "pending"] };
    } else if (statusParam !== "all") {
      if (!STATUS_VALUES.includes(statusParam as ConversationStatus)) {
        throw new ValidationError(`Invalid status "${statusParam}". Use active, all, open, pending or resolved.`);
      }
      filter.status = statusParam as ConversationStatus;
    }

    const assignedToParam = params.get("assignedTo");
    if (assignedToParam) {
      if (assignedToParam === "me") {
        filter.assignedTo = agent.id;
      } else if (assignedToParam === "unassigned") {
        filter.assignedTo = null;
      } else {
        filter.assignedTo = assignedToParam;
      }
    }

    if (params.get("unread") === "true") {
      filter.unreadCount = { $gt: 0 };
    }

    const search = params.get("search")?.trim();
    if (search) {
      const pattern = new RegExp(escapeRegex(search.slice(0, MAX_SEARCH_LENGTH)), "i");
      filter.$or = [{ customerName: pattern }, { customerPhone: pattern }, { waId: pattern }];
    }

    const sortParam = params.get("sort") ?? "recent";
    if (!SORT_VALUES.includes(sortParam as SortKey)) {
      throw new ValidationError(`Invalid sort "${sortParam}". Use recent, unread or oldest.`);
    }

    const limitParam = params.get("limit");
    let limit = DEFAULT_LIMIT;
    if (limitParam !== null) {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new ValidationError("limit must be a positive integer");
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    await connectDB();
    const conversations = await Conversation.find(filter)
      .sort(SORT_SPECS[sortParam as SortKey])
      .limit(limit)
      .lean<LeanConversation[]>();

    const body: ApiResponse<ConversationDTO[]> = { ok: true, data: toConversationDTOs(conversations) };
    return NextResponse.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}