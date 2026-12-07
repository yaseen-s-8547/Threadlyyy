import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse, ConversationDTO } from "@/types/api";
import { REALTIME_EVENTS } from "@/types/realtime";
import { requireAgent } from "@/server/auth";
import { connectDB } from "@/server/db";
import { toConversationDTO } from "@/server/dto";
import { isAppError, NotFoundError, ValidationError } from "@/server/errors";
import type { LeanConversation } from "@/server/ingest";
import { Conversation } from "@/server/models/Conversation";
import { emitRealtime } from "@/server/realtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/conversations/:id/read] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/** POST /api/conversations/:id/read - marks the conversation as read (unreadCount = 0) and tells other dashboards. */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
): Promise<NextResponse> {
  try {
    await requireAgent(request);

    if (!OBJECT_ID_PATTERN.test(params.id)) {
      throw new ValidationError("Invalid conversation id");
    }

    await connectDB();
    const conversation = await Conversation.findByIdAndUpdate(
      params.id,
      { $set: { unreadCount: 0 } },
      { returnDocument: "after" }
    ).lean<LeanConversation>();

    if (!conversation) {
      throw new NotFoundError("Conversation not found");
    }

    const dto = toConversationDTO(conversation);
    await emitRealtime({ event: REALTIME_EVENTS.conversationUpdated, payload: { conversation: dto } });

    const body: ApiResponse<ConversationDTO> = { ok: true, data: dto };
    return NextResponse.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}