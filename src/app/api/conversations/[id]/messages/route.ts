import { Types } from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse, MessageDTO, PaginatedResult } from "@/types/api";
import { requireAgent } from "@/server/auth";
import { connectDB } from "@/server/db";
import { toMessageDTOs } from "@/server/dto";
import { isAppError, NotFoundError, ValidationError } from "@/server/errors";
import type { LeanMessage } from "@/server/ingest";
import { Conversation } from "@/server/models/Conversation";
import { Message } from "@/server/models/Message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

interface MessageFilter {
  conversationId: Types.ObjectId;
  $or?: Array<{ timestamp: Date | { $lt: Date }; _id?: { $lt: Types.ObjectId } }>;
}

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/conversations/:id/messages] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/** Cursor = base64url("<timestampMs>:<messageId>"); the id breaks ties between identical timestamps. */
function encodeCursor(message: LeanMessage): string {
  return Buffer.from(`${message.timestamp.getTime()}:${String(message._id)}`).toString("base64url");
}

function decodeCursor(cursor: string): { timestamp: Date; id: Types.ObjectId } {
  const decoded = Buffer.from(cursor, "base64url").toString("utf8");
  const separatorIndex = decoded.indexOf(":");
  const millis = Number(decoded.slice(0, separatorIndex));
  const id = decoded.slice(separatorIndex + 1);
  if (separatorIndex === -1 || !Number.isFinite(millis) || !OBJECT_ID_PATTERN.test(id)) {
    throw new ValidationError("Invalid cursor");
  }
  return { timestamp: new Date(millis), id: new Types.ObjectId(id) };
}

/**
 * GET /api/conversations/:id/messages?limit=30&cursor=<nextCursor>
 * Returns messages newest-first. Pass `nextCursor` from the previous response to load older messages;
 * the UI should reverse each page for display.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  try {
    await requireAgent(request);

    if (!OBJECT_ID_PATTERN.test(params.id)) {
      throw new ValidationError("Invalid conversation id");
    }

    const searchParams = request.nextUrl.searchParams;
    let limit = DEFAULT_LIMIT;
    const limitParam = searchParams.get("limit");
    if (limitParam !== null) {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new ValidationError("limit must be a positive integer");
      }
      limit = Math.min(parsed, MAX_LIMIT);
    }

    const filter: MessageFilter = { conversationId: new Types.ObjectId(params.id) };
    const cursorParam = searchParams.get("cursor");
    if (cursorParam) {
      const cursor = decodeCursor(cursorParam);
      filter.$or = [{ timestamp: { $lt: cursor.timestamp } }, { timestamp: cursor.timestamp, _id: { $lt: cursor.id } }];
    }

    await connectDB();

    const conversationExists = await Conversation.exists({ _id: params.id });
    if (!conversationExists) {
      throw new NotFoundError("Conversation not found");
    }

    // Fetch one extra row to know whether another page exists.
    const rows = await Message.find(filter)
      .sort({ timestamp: -1, _id: -1 })
      .limit(limit + 1)
      .lean<LeanMessage[]>();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const lastOnPage = page[page.length - 1];

    const body: ApiResponse<PaginatedResult<MessageDTO>> = {
      ok: true,
      data: {
        items: toMessageDTOs(page),
        nextCursor: hasMore && lastOnPage ? encodeCursor(lastOnPage) : null,
      },
    };
    return NextResponse.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}