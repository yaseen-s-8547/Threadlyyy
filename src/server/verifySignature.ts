import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PREFIX = "sha256=";
const SHA256_HEX_LENGTH = 64;
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

/** Computes the `sha256=<hex>` value Meta would send for this raw body. Also used by scripts/simulate.ts. */
export function computeSignature(rawBody: string | Buffer, appSecret: string): string {
  const digest = createHmac("sha256", appSecret).update(rawBody).digest("hex");
  return `${SIGNATURE_PREFIX}${digest}`;
}

/**
 * Verifies Meta's `X-Hub-Signature-256` header against the RAW request body
 * (the exact bytes received, before any JSON parsing) using HMAC-SHA256.
 *
 * Never throws: returns false if the secret is missing, the header is
 * absent/malformed, or the signature does not match.
 */
export function verifySignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined,
  appSecret: string | undefined = process.env.META_APP_SECRET
): boolean {
  if (!appSecret) {
    return false;
  }
  if (typeof signatureHeader !== "string" || !signatureHeader.startsWith(SIGNATURE_PREFIX)) {
    return false;
  }

  const providedHex = signatureHeader.slice(SIGNATURE_PREFIX.length).trim();
  if (providedHex.length !== SHA256_HEX_LENGTH || !HEX_PATTERN.test(providedHex)) {
    return false;
  }

  try {
    const expected = createHmac("sha256", appSecret).update(rawBody).digest();
    const provided = Buffer.from(providedHex, "hex");
    if (expected.length !== provided.length) {
      return false;
    }
    return timingSafeEqual(expected, provided);
  } catch {
    return false;
  }
}