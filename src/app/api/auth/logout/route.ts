import { NextResponse } from "next/server";
import type { ApiResponse } from "@/types/api";
import { getSessionCookieOptions, SESSION_COOKIE_NAME } from "@/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/logout - expires the session cookie. Safe to call when not logged in. */
export async function POST(): Promise<NextResponse> {
  const body: ApiResponse<null> = { ok: true, data: null };
  const response = NextResponse.json(body);
  response.cookies.set(SESSION_COOKIE_NAME, "", { ...getSessionCookieOptions(), maxAge: 0 });
  return response;
}