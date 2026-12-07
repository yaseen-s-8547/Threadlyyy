import { NextRequest, NextResponse } from "next/server";
import type { ApiResponse } from "@/types/api";
import { isAppError } from "@/server/errors";
import { ingestWebhookPayload, type IngestSummary } from "@/server/ingest";
import { verifySignature } from "@/server/verifySignature";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(error: unknown): NextResponse<ApiResponse<never>> {
  if (isAppError(error)) {
    return NextResponse.json({ ok: false, error: error.toBody() }, { status: error.statusCode });
  }
  console.error("[webhook] unexpected error", error);
  return NextResponse.json(
    { ok: false, error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

/**
 * Meta's webhook verification handshake.
 * Meta calls GET ?hub.mode=subscribe&hub.verify_token=...&hub.challenge=... once when the webhook is saved.
 * We must echo `hub.challenge` as plain text if the verify token matches.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!expectedToken) {
    console.error("[webhook] WHATSAPP_VERIFY_TOKEN is not configured");
    return new NextResponse("Webhook verify token is not configured", { status: 500 });
  }

  if (mode === "subscribe" && token === expectedToken && challenge !== null) {
    return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

/**
 * Receives inbound messages and delivery receipts from Meta.
 * The signature MUST be checked against the raw body, so we read text first and parse JSON afterwards.
 * Per-event failures are handled inside `ingestWebhookPayload`; we only return a non-2xx
 * for bad signatures, bad JSON, or infrastructure errors (e.g. database down) so Meta retries those.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-hub-signature-256");

    if (!verifySignature(rawBody, signature)) {
      console.warn("[webhook] rejected request with missing or invalid X-Hub-Signature-256");
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_SIGNATURE", message: "Invalid webhook signature" } },
        { status: 403 }
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { ok: false, error: { code: "VALIDATION_ERROR", message: "Request body is not valid JSON" } },
        { status: 400 }
      );
    }

    const summary = await ingestWebhookPayload(payload);
    const body: ApiResponse<IngestSummary> = { ok: true, data: summary };
    return NextResponse.json(body, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}