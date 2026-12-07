import type { RealtimeEnvelope } from "@/types/realtime";

const EMIT_TIMEOUT_MS = 1500;

/**
 * Tells the Socket.IO server to broadcast an event to every connected agent.
 *
 * Never throws: if realtime is not configured or the socket server is down, the API request that
 * triggered it must still succeed (the UI falls back to polling). Returns true when the event was accepted.
 */
export async function emitRealtime(envelope: RealtimeEnvelope): Promise<boolean> {
  const baseUrl = process.env.SOCKET_INTERNAL_URL;
  const secret = process.env.SOCKET_INTERNAL_SECRET;
  if (!baseUrl || !secret) {
    return false;
  }

  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, "")}/internal/emit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": secret },
      body: JSON.stringify(envelope),
      cache: "no-store",
      signal: AbortSignal.timeout(EMIT_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`[realtime] socket server rejected ${envelope.event} (HTTP ${response.status})`);
      return false;
    }
    return true;
  } catch (error) {
    console.warn(
      `[realtime] could not reach the socket server for ${envelope.event}:`,
      error instanceof Error ? error.message : error
    );
    return false;
  }
}