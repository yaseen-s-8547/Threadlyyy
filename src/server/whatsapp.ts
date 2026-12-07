import { AppError, MetaApiError, ValidationError } from "@/server/errors";

const REQUEST_TIMEOUT_MS = 15_000;
/** WhatsApp Cloud API limit for a text message body. */
const MAX_TEXT_LENGTH = 4096;
const DEFAULT_GRAPH_VERSION = "v25.0";

export interface SendWhatsAppResult {
  /** WhatsApp message ID (wamid.…) - `wamid.mock_<timestamp>` in mock mode. */
  waMessageId: string;
  /** True when no request was sent to Meta. */
  mock: boolean;
}

interface GraphSendResponse {
  messaging_product?: string;
  contacts?: Array<{ input?: string; wa_id?: string }>;
  messages?: Array<{ id?: string }>;
}

interface GraphErrorResponse {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
    error_data?: { details?: string };
  };
}

/** Mock mode is on only when WHATSAPP_MOCK is exactly "true". */
export function isMockMode(): boolean {
  return process.env.WHATSAPP_MOCK === "true";
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new AppError(`${name} is not configured. Set it in .env.local or enable WHATSAPP_MOCK=true.`, 500, "CONFIG_ERROR");
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Sends a free-form text message to a customer.
 *
 * - WHATSAPP_MOCK=true  -> logs the payload and returns `wamid.mock_<Date.now()>` immediately.
 * - WHATSAPP_MOCK=false -> POST https://graph.facebook.com/{version}/{phone-number-id}/messages (Bearer auth).
 *
 * The 24h window check is the caller's responsibility (see POST /api/messages/send).
 */
export async function sendWhatsAppMessage(to: string, text: string): Promise<SendWhatsAppResult> {
  const recipient = to.replace(/\D/g, "");
  if (!recipient) {
    throw new ValidationError("Recipient phone number is required");
  }
  if (typeof text !== "string" || text.trim() === "") {
    throw new ValidationError("Message text is required");
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new ValidationError(`Message text must be at most ${MAX_TEXT_LENGTH} characters`);
  }

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: recipient,
    type: "text",
    text: { preview_url: false, body: text },
  };

  return dispatchToGraph(payload);
}

/** One body variable of a template message. */
export interface TemplateBodyParam {
  /** Value substituted into the placeholder. */
  text: string;
  /**
   * Placeholder name for templates created with named parameters (e.g. "name" for `{{name}}`).
   * Omit for positional templates (`{{1}}`, `{{2}}`). Do not mix named and positional in one template.
   */
  name?: string;
}

export interface SendWhatsAppTemplateParams {
  to: string;
  templateName: string;
  languageCode: string;
  /** Body variables in placeholder order. Leave empty/omit for templates without variables. */
  bodyParams?: TemplateBodyParam[];
}

const TEMPLATE_NAME_PATTERN = /^[a-z0-9_]+$/;
const PARAM_NAME_PATTERN = /^[a-z0-9_]+$/;
const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(_[A-Za-z]{2,4})?$/;

/** Collapses newlines, tabs and runs of spaces: template parameter values must be single-line text. */
function normalizeParamText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Sends an approved template message (the only message type allowed outside the 24h window).
 * Same mock/live behaviour as `sendWhatsAppMessage`. `components` is omitted when there are no body params.
 * Named params are sent as `{ type: "text", parameter_name, text }`, positional ones as `{ type: "text", text }`.
 */
export async function sendWhatsAppTemplateMessage(params: SendWhatsAppTemplateParams): Promise<SendWhatsAppResult> {
  const recipient = params.to.replace(/\D/g, "");
  if (!recipient) {
    throw new ValidationError("Recipient phone number is required");
  }
  if (!TEMPLATE_NAME_PATTERN.test(params.templateName)) {
    throw new ValidationError("Invalid template name");
  }
  if (!LANGUAGE_CODE_PATTERN.test(params.languageCode)) {
    throw new ValidationError("Invalid template language code");
  }

  const bodyParams = params.bodyParams ?? [];

  const namedCount = bodyParams.filter((param) => param.name !== undefined).length;
  if (namedCount !== 0 && namedCount !== bodyParams.length) {
    throw new ValidationError("Template parameters must be all named or all positional");
  }

  const parameters = bodyParams.map((param) => {
    const text = normalizeParamText(param.text);
    if (text === "") {
      throw new ValidationError("Template parameter values must not be empty");
    }
    if (param.name !== undefined && !PARAM_NAME_PATTERN.test(param.name)) {
      throw new ValidationError("Invalid template parameter name");
    }
    return param.name !== undefined
      ? { type: "text", parameter_name: param.name, text }
      : { type: "text", text };
  });

  const payload = {
    messaging_product: "whatsapp",
    to: recipient,
    type: "template",
    template: {
      name: params.templateName,
      language: { code: params.languageCode },
      ...(parameters.length > 0 ? { components: [{ type: "body", parameters }] } : {}),
    },
  };

  return dispatchToGraph(payload);
}

/** Shared by text and template sends: mock short-circuit, then the Graph API POST with error normalisation. */
async function dispatchToGraph(payload: Record<string, unknown>): Promise<SendWhatsAppResult> {
  if (isMockMode()) {
    console.info("[whatsapp:mock] outbound message", JSON.stringify(payload));
    return { waMessageId: `wamid.mock_${Date.now()}`, mock: true };
  }

  const phoneNumberId = requireEnv("WHATSAPP_PHONE_NUMBER_ID");
  const accessToken = requireEnv("WHATSAPP_ACCESS_TOKEN");
  const graphVersion = process.env.WHATSAPP_GRAPH_VERSION || DEFAULT_GRAPH_VERSION;
  const url = `https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    throw new MetaApiError(`Could not reach the WhatsApp Cloud API: ${reason}`);
  }

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const graphError = isRecord(body) ? (body as GraphErrorResponse).error : undefined;
    throw new MetaApiError(
      graphError?.message ?? graphError?.error_data?.details ?? `WhatsApp Cloud API returned HTTP ${response.status}`,
      {
        httpStatus: response.status,
        metaCode: graphError?.code,
        metaSubcode: graphError?.error_subcode,
        fbtraceId: graphError?.fbtrace_id,
      }
    );
  }

  const waMessageId = isRecord(body) ? (body as GraphSendResponse).messages?.[0]?.id : undefined;
  if (!waMessageId) {
    throw new MetaApiError("WhatsApp Cloud API response did not include a message ID", {
      httpStatus: response.status,
    });
  }

  return { waMessageId, mock: false };
}