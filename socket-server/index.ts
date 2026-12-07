/**
 * Threadly realtime server (Socket.IO). Run it next to the Next.js app:
 *
 *   npm run socket          (or `npm run dev:all` to start both)
 *
 * - Browsers connect with a short-lived token from GET /api/auth/socket-token.
 * - Next.js API routes push events with POST /internal/emit (protected by SOCKET_INTERNAL_SECRET).
 * - Every event is relayed to all connected agents.
 *
 * Reads .env.local: SOCKET_PORT, JWT_SECRET, SOCKET_INTERNAL_SECRET, SOCKET_CORS_ORIGIN.
 * This file is deliberately self-contained (no "@/..." imports) so it runs with plain `tsx`.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadEnvConfig } from "@next/env";
import { Server } from "socket.io";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const PORT = Number(process.env.SOCKET_PORT ?? 3001);
const JWT_SECRET = process.env.JWT_SECRET ?? "";
const INTERNAL_SECRET = process.env.SOCKET_INTERNAL_SECRET ?? "";
const CORS_ORIGINS = (process.env.SOCKET_CORS_ORIGIN ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin !== "");

/** Must match SOCKET_TOKEN_AUDIENCE in src/server/auth.ts. */
const SOCKET_AUDIENCE = "threadly-socket";
const AGENTS_ROOM = "agents";
const MAX_BODY_BYTES = 256 * 1024;

/** Keep in sync with REALTIME_EVENTS in src/types/realtime.ts. */
const ALLOWED_EVENTS: ReadonlySet<string> = new Set(["message:new", "message:status", "conversation:updated"]);

function fatal(message: string): never {
  console.error(`[socket] ${message}`);
  process.exit(1);
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  fatal("SOCKET_PORT must be a number between 1 and 65535.");
}
if (JWT_SECRET.length < 16) {
  fatal("JWT_SECRET is missing or too short (min 16 chars). It must be the same value the Next.js app uses.");
}
if (INTERNAL_SECRET.length < 16) {
  fatal("SOCKET_INTERNAL_SECRET is missing or too short (min 16 chars). Set it in .env.local.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Constant-time string comparison (hashing first gives equal-length buffers). */
function safeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

/**
 * Verifies the HS256 token issued by createSocketToken(): signature, expiry and audience.
 * Returns the agent id, or null for anything invalid.
 */
function verifySocketToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const [headerPart, payloadPart, signaturePart] = parts;

  let header: unknown;
  let payload: unknown;
  try {
    header = JSON.parse(Buffer.from(headerPart, "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isRecord(header) || header.alg !== "HS256" || !isRecord(payload)) {
    return null;
  }

  const expected = createHmac("sha256", JWT_SECRET).update(`${headerPart}.${payloadPart}`).digest();
  const provided = Buffer.from(signaturePart, "base64url");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    return null;
  }
  if (payload.aud !== SOCKET_AUDIENCE || typeof payload.sub !== "string") {
    return null;
  }
  return payload.sub;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function connectedAgents(): number {
  return io.sockets.adapter.rooms.get(AGENTS_ROOM)?.size ?? 0;
}

async function handleEmit(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const provided = req.headers["x-internal-secret"];
  if (typeof provided !== "string" || !safeEqual(provided, INTERNAL_SECRET)) {
    sendJson(res, 401, { ok: false, error: "Unauthorized" });
    return;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await readBody(req));
  } catch {
    sendJson(res, 400, { ok: false, error: "Body must be valid JSON under 256 KB" });
    return;
  }

  if (!isRecord(parsed) || typeof parsed.event !== "string" || !ALLOWED_EVENTS.has(parsed.event) || !isRecord(parsed.payload)) {
    sendJson(res, 400, { ok: false, error: "Expected { event, payload } with a known event name" });
    return;
  }

  io.to(AGENTS_ROOM).emit(parsed.event, parsed.payload);
  console.log(`[socket] relayed ${parsed.event} to ${connectedAgents()} client(s)`);
  sendJson(res, 200, { ok: true, clients: connectedAgents() });
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (req.method === "GET" && url.pathname === "/health") {
    sendJson(res, 200, { ok: true, clients: connectedAgents() });
    return;
  }
  if (req.method === "POST" && url.pathname === "/internal/emit") {
    await handleEmit(req, res);
    return;
  }
  sendJson(res, 404, { ok: false, error: "Not found" });
}

// Socket.IO handles /socket.io/ itself; every other request falls through to `route`.
const httpServer = createServer((req, res) => {
  route(req, res).catch((error: unknown) => {
    console.error("[socket] request failed", error);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: "Internal error" });
    }
  });
});

const io = new Server(httpServer, {
  cors: { origin: CORS_ORIGINS, methods: ["GET", "POST"] },
  pingInterval: 25_000,
  pingTimeout: 20_000,
  maxHttpBufferSize: 100_000,
});

// Only signed-in agents (valid short-lived token) may connect.
io.use((socket, next) => {
  const auth: unknown = socket.handshake.auth;
  const token = isRecord(auth) && typeof auth.token === "string" ? auth.token : "";
  const agentId = token ? verifySocketToken(token) : null;
  if (!agentId) {
    next(new Error("unauthorized"));
    return;
  }
  socket.data.agentId = agentId;
  next();
});

io.on("connection", (socket) => {
  void socket.join(AGENTS_ROOM);
  console.log(`[socket] agent ${String(socket.data.agentId)} connected (${connectedAgents()} online)`);
  socket.on("disconnect", () => {
    console.log(`[socket] agent ${String(socket.data.agentId)} disconnected (${connectedAgents()} online)`);
  });
});

httpServer.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    fatal(`Port ${PORT} is already in use. Is the socket server already running?`);
  }
  fatal(error.message);
});

httpServer.listen(PORT, () => {
  console.log(`[socket] listening on http://localhost:${PORT}`);
  console.log(`[socket] allowed browser origins: ${CORS_ORIGINS.join(", ")}`);
});

function shutdown(): void {
  console.log("\n[socket] shutting down");
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);