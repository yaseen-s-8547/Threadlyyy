import { NextRequest, NextResponse } from "next/server";
import type { AgentDTO, ApiResponse } from "@/types/api";
import { requireAgent } from "@/server/auth";
import { isAppError } from "@/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/auth/me] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/** GET /api/auth/me - returns the logged-in agent, or 401 when there is no valid session. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const agent = await requireAgent(request);
    const body: ApiResponse<AgentDTO> = { ok: true, data: agent };
    return NextResponse.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}