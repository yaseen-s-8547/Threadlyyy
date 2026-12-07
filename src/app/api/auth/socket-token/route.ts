import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse } from "@/types/api";
import type { SocketTokenResponse } from "@/types/realtime";
import { createSocketToken, requireAgent } from "@/server/auth";
import { isAppError } from "@/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/auth/socket-token] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/**
 * GET /api/auth/socket-token
 * Returns a 60-second token the browser uses once to open its Socket.IO connection.
 * Requires a valid session cookie, so only signed-in agents can get one.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const agent = await requireAgent(request);
    const token = await createSocketToken(agent);
    const body: ApiResponse<SocketTokenResponse> = { ok: true, data: { token } };
    return NextResponse.json(body);
  } catch (error) {
    return errorResponse(error);
  }
}