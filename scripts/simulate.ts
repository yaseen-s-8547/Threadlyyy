/**
 *   SIMULATOR_AGENT_EMAIL      default agent@threadly.local
 *   SIMULATOR_AGENT_PASSWORD   default threadly123
 *
 * 1. Posts signed, Meta-shaped inbound customer messages to the local webhook.
 * 2. Then watches for agent replies (sent through the dashboard in mock mode) and
 *    feeds back sent -> delivered -> read delivery receipts after short delays.
 *
 * Usage:
 *   npx ts-node --compiler-options '{"module":"commonjs","moduleResolution":"node"}' scripts/simulate.ts
 *   npx tsx scripts/simulate.ts                (zero-config alternative)
 *
 * Flags:
 *   --once              only send the inbound messages, then exit
 *   --watch             only watch for agent replies and send receipts (skip inbound messages)
 *   --fail-rate=0.2     fraction (0-1) of replies that fail with Meta error 131031 instead of delivering
 *
 * Environment (read from .env.local, overridable from the shell):
 *   META_APP_SECRET            required, must match the secret used by the running Next.js server
 *   SIMULATOR_BASE_URL         default http://localhost:3000
 *   SIMULATOR_AGENT_EMAIL      default agent@pulsedesk.local
 *   SIMULATOR_AGENT_PASSWORD   default pulsedesk123
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ApiResponse, ConversationDTO, MessageDTO, PaginatedResult } from "../src/types/api";
import type { WhatsAppError, WhatsAppStatus, WhatsAppWebhookPayload } from "../src/types/whatsapp";

function loadEnvFile(fileName: string): void {
  const filePath = resolve(process.cwd(), fileName);
  if (!existsSync(filePath)) {
    return;
  }
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }
    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) {
      continue;
    }
    const key = trimmed.slice(0, separatorIndex).trim();
    const value = trimmed.slice(separatorIndex + 1).trim().replace(/^(['"])(.*)\1$/, "$2");
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(".env.local");

const BASE_URL = (process.env.SIMULATOR_BASE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const WEBHOOK_URL = `${BASE_URL}/api/webhook/whatsapp`;
const APP_SECRET = process.env.META_APP_SECRET ?? "";
const AGENT_EMAIL = process.env.SIMULATOR_AGENT_EMAIL ?? "agent@threadly.local";
const AGENT_PASSWORD = process.env.SIMULATOR_AGENT_PASSWORD ?? "threadly123";
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID ?? "000000000000000";
const DISPLAY_PHONE_NUMBER = "15550001111";
const WABA_ID = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? "000000000000000";
const POLL_INTERVAL_MS = 2000;

interface SimulatedCustomer {
  waId: string;
  name: string;
}

interface ScriptedMessage {
  customer: SimulatedCustomer;
  text: string;
  delayMs: number;
}

const ASHA: SimulatedCustomer = { waId: "919876500001", name: "Asha Human" };
const RAHUL: SimulatedCustomer = { waId: "919876500002", name: "Rahul Human" };
const FATIMA: SimulatedCustomer = { waId: "919876500003", name: "Fatima Human " };

const SCRIPT: readonly ScriptedMessage[] = [
  { customer: ASHA, text: "Hi, I placed an order two days ago and it still shows as processing.", delayMs: 0 },
  { customer: RAHUL, text: "Hello! Do you deliver to Kozhikode on Sundays?", delayMs: 1500 },
  { customer: ASHA, text: "Order number is #48213, can you check please?", delayMs: 2000 },
  { customer: FATIMA, text: "I received the wrong size. How do I exchange it?", delayMs: 2500 },
  { customer: RAHUL, text: "Also, is cash on delivery available?", delayMs: 2000 },
];

interface CliOptions {
  once: boolean;
  watchOnly: boolean;
  failRate: number;
}

function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { once: false, watchOnly: false, failRate: 0 };
  for (const arg of argv) {
    if (arg === "--once") {
      options.once = true;
    } else if (arg === "--watch") {
      options.watchOnly = true;
    } else if (arg.startsWith("--fail-rate=")) {
      const value = Number(arg.slice("--fail-rate=".length));
      if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new Error("--fail-rate must be a number between 0 and 1");
      }
      options.failRate = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (options.once && options.watchOnly) {
    throw new Error("--once and --watch cannot be combined");
  }
  return options;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

function log(message: string): void {
  console.log(`[simulate ${new Date().toLocaleTimeString()}] ${message}`);
}

function buildInboundPayload(customer: SimulatedCustomer, waMessageId: string, text: string): WhatsAppWebhookPayload {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: WABA_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: DISPLAY_PHONE_NUMBER, phone_number_id: PHONE_NUMBER_ID },
              contacts: [{ wa_id: customer.waId, profile: { name: customer.name } }],
              messages: [
                {
                  from: customer.waId,
                  id: waMessageId,
                  timestamp: nowSeconds(),
                  type: "text",
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function buildStatusPayload(
  waMessageId: string,
  recipientId: string,
  status: WhatsAppStatus,
  errors?: WhatsAppError[]
): WhatsAppWebhookPayload {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: WABA_ID,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: DISPLAY_PHONE_NUMBER, phone_number_id: PHONE_NUMBER_ID },
              statuses: [
                {
                  id: waMessageId,
                  status,
                  timestamp: nowSeconds(),
                  recipient_id: recipientId,
                  ...(errors ? { errors } : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

/** Signs the exact bytes we send, exactly like Meta (HMAC-SHA256 of the raw body with the app secret). */
async function postToWebhook(payload: WhatsAppWebhookPayload): Promise<void> {
  const rawBody = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", APP_SECRET).update(rawBody).digest("hex")}`;

  const response = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
    body: rawBody,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Webhook responded ${response.status}: ${detail}`);
  }
}

async function sendScenario(): Promise<void> {
  log(`Sending ${SCRIPT.length} simulated customer messages to ${WEBHOOK_URL}`);
  let counter = 0;
  for (const item of SCRIPT) {
    await sleep(item.delayMs);
    counter += 1;
    const waMessageId = `wamid.SIM_${Date.now()}_${counter}`;
    await postToWebhook(buildInboundPayload(item.customer, waMessageId, item.text));
    log(`inbound  ${item.customer.name}: ${item.text}`);
  }
}

/** Minimal authenticated API client so the simulator can discover agent replies. */
class AgentSession {
  private cookie: string | null = null;

  private async login(): Promise<void> {
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: AGENT_EMAIL, password: AGENT_PASSWORD }),
    });
    if (!response.ok) {
      throw new Error(`Simulator login failed (${response.status}). Check SIMULATOR_AGENT_EMAIL / SIMULATOR_AGENT_PASSWORD.`);
    }
    const setCookie = response.headers.get("set-cookie");
    if (!setCookie) {
      throw new Error("Login succeeded but no session cookie was returned");
    }
    this.cookie = setCookie.split(";")[0];
  }

  async get<T>(path: string, retry: boolean = true): Promise<T> {
    if (!this.cookie) {
      await this.login();
    }
    const response = await fetch(`${BASE_URL}${path}`, { headers: { Cookie: this.cookie ?? "" } });

    if (response.status === 401 && retry) {
      this.cookie = null;
      return this.get<T>(path, false);
    }

    const body = (await response.json()) as ApiResponse<T>;
    if (!body.ok) {
      throw new Error(`GET ${path} failed: ${body.error.message}`);
    }
    return body.data;
  }
}

/** sent -> delivered -> read, or a Meta 131031 failure, with short delays between ticks. */
async function playReceipts(message: MessageDTO, recipientId: string, failRate: number): Promise<void> {
  try {
    await sleep(1000);
    await postToWebhook(buildStatusPayload(message.waMessageId, recipientId, "sent"));
    log(`receipt  ${message.waMessageId} -> sent`);

    await sleep(2000);
    if (Math.random() < failRate) {
      await postToWebhook(
        buildStatusPayload(message.waMessageId, recipientId, "failed", [
          {
            code: 131031,
            title: "Account has been locked",
            message: "Account has been locked",
            error_data: { details: "Business verification is required to send messages." },
          },
        ])
      );
      log(`receipt  ${message.waMessageId} -> failed (131031)`);
      return;
    }

    await postToWebhook(buildStatusPayload(message.waMessageId, recipientId, "delivered"));
    log(`receipt  ${message.waMessageId} -> delivered`);

    await sleep(3000);
    await postToWebhook(buildStatusPayload(message.waMessageId, recipientId, "read"));
    log(`receipt  ${message.waMessageId} -> read`);
  } catch (error) {
    log(`receipt error for ${message.waMessageId}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function watchForReplies(failRate: number): Promise<void> {
  const session = new AgentSession();
  const tracked = new Set<string>();
  log(`Watching for agent replies (poll every ${POLL_INTERVAL_MS / 1000}s). Press Ctrl+C to stop.`);

  for (;;) {
    try {
      const conversations = await session.get<ConversationDTO[]>("/api/conversations?status=all&limit=100");
      for (const conversation of conversations) {
        const page = await session.get<PaginatedResult<MessageDTO>>(
          `/api/conversations/${conversation.id}/messages?limit=20`
        );
        for (const message of page.items) {
          const isMockOutbound = message.direction === "outbound" && message.waMessageId.startsWith("wamid.mock_");
          const awaitingReceipts = message.status === "sent" || message.status === "pending";
          if (isMockOutbound && awaitingReceipts && !tracked.has(message.waMessageId)) {
            tracked.add(message.waMessageId);
            log(`outbound ${conversation.customerName}: ${message.body}`);
            void playReceipts(message, conversation.waId, failRate);
          }
        }
      }
    } catch (error) {
      log(`poll error: ${error instanceof Error ? error.message : String(error)}`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (!APP_SECRET) {
    throw new Error("META_APP_SECRET is not set. Add it to .env.local (must match the running server).");
  }

  if (!options.watchOnly) {
    await sendScenario();
    log("Inbound messages delivered.");
  }

  if (!options.once) {
    await watchForReplies(options.failRate);
  }
}

process.on("SIGINT", () => {
  console.log("\n[simulate] stopped");
  process.exit(0);
});

main().catch((error: unknown) => {
  console.error(`[simulate] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});