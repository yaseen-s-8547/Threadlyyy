import { NextRequest, NextResponse } from "next/server";
import type { AgentDTO, ApiResponse } from "@/types/api";
import {
  authenticateAgent,
  createSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/server/auth";
import { isAppError, UnauthorizedError, ValidationError } from "@/server/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[api/auth/login] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/** POST /api/auth/login  body: { email, password } -> sets the HttpOnly session cookie. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const rawBody: unknown = await request.json().catch(() => null);
    if (typeof rawBody !== "object" || rawBody === null) {
      throw new ValidationError("Request body must be a JSON object");
    }
    const { email, password } = rawBody as Record<string, unknown>;
    if (typeof email !== "string" || typeof password !== "string" || email.trim() === "" || password === "") {
      throw new ValidationError("email and password are required");
    }

    const agent = authenticateAgent(email, password);
    if (!agent) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const token = await createSessionToken(agent);
    const body: ApiResponse<AgentDTO> = { ok: true, data: agent };
    const response = NextResponse.json(body);
    response.cookies.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}