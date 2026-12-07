import { createHash, timingSafeEqual } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import type { AgentDTO } from "@/types/api";
import { UnauthorizedError } from "@/server/errors";

export const SESSION_COOKIE_NAME = "threadly_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8; // 8 hours

/** Cookie options to pass to `response.cookies.set(...)` in the auth routes. */
export function getSessionCookieOptions(): {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: string;
  maxAge: number;
} {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

/**
 * DEMO credential store so Phase 1 works with zero extra setup.
 * Replace with a real user collection / identity provider before going live.
 */
interface AgentRecord extends AgentDTO {
  password: string;
}

const DEMO_AGENTS: readonly AgentRecord[] = [
  { id: "agent-1", name: "Support Agent", email: "agent@threadly.local", password: "threadly123" },
  { id: "agent-2", name: "Support Lead", email: "lead@threadly.local", password: "threadly123" },
];

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET is missing or too short (min 16 chars). Set it in .env.local.");
  }
  return new TextEncoder().encode(secret);
}

/** Constant-time string comparison (hashing first gives equal-length buffers). */
function safeEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

/** Validates credentials; returns the agent (without password) or null. */
export function authenticateAgent(email: string, password: string): AgentDTO | null {
  const normalizedEmail = email.trim().toLowerCase();
  let match: AgentRecord | null = null;

  // Compare against every record so timing does not reveal which emails exist.
  for (const agent of DEMO_AGENTS) {
    const emailMatches = safeEqual(agent.email, normalizedEmail);
    const passwordMatches = safeEqual(agent.password, password);
    if (emailMatches && passwordMatches) {
      match = agent;
    }
  }

  return match ? { id: match.id, name: match.name, email: match.email } : null;
}

export async function createSessionToken(agent: AgentDTO): Promise<string> {
  return new SignJWT({ name: agent.name, email: agent.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(agent.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecret());
}

/** Must match SOCKET_AUDIENCE in socket-server/index.ts. */
export const SOCKET_TOKEN_AUDIENCE = "threadly-socket";
export const SOCKET_TOKEN_TTL_SECONDS = 60;

/**
 * Short-lived token the browser presents once when it opens the Socket.IO connection.
 * It carries an audience claim, so it cannot be used as a session cookie, and session tokens cannot be used on the socket.
 */
export async function createSocketToken(agent: AgentDTO): Promise<string> {
  return new SignJWT({ name: agent.name, email: agent.email })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(agent.id)
    .setAudience(SOCKET_TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${SOCKET_TOKEN_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

/** Returns the agent encoded in a valid token, or null for any invalid/expired token. */
export async function verifySessionToken(token: string): Promise<AgentDTO | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ["HS256"] });
    if (
      payload.aud !== undefined ||
      typeof payload.sub !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.email !== "string"
    ) {
      return null;
    }
    return { id: payload.sub, name: payload.name, email: payload.email };
  } catch {
    return null;
  }
}

function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }
    if (part.slice(0, separatorIndex).trim() === name) {
      const value = part.slice(separatorIndex + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return null;
}

/** Resolves the logged-in agent from the request's session cookie, or null. Works with Request and NextRequest. */
export async function getAgentFromRequest(request: Request): Promise<AgentDTO | null> {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

/** Same as `getAgentFromRequest` but throws `UnauthorizedError` when there is no valid session. */
export async function requireAgent(request: Request): Promise<AgentDTO> {
  const agent = await getAgentFromRequest(request);
  if (!agent) {
    throw new UnauthorizedError();
  }
  return agent;
}