import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeSignature, verifySignature } from "@/server/verifySignature";

const SECRET = "test_app_secret";
const BODY = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [{ id: "123", changes: [] }],
});

function sign(body: string | Buffer, secret: string = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("computeSignature", () => {
  it("matches a known HMAC-SHA256 test vector", () => {
    const signature = computeSignature("The quick brown fox jumps over the lazy dog", "key");
    expect(signature).toBe(
      "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"
    );
  });

  it("produces the same value for string and Buffer bodies", () => {
    expect(computeSignature(BODY, SECRET)).toBe(computeSignature(Buffer.from(BODY), SECRET));
  });
});

describe("verifySignature", () => {
  it("accepts a correct signature", () => {
    expect(verifySignature(BODY, sign(BODY), SECRET)).toBe(true);
  });

  it("accepts a correct signature for a Buffer body", () => {
    const buffer = Buffer.from(BODY, "utf8");
    expect(verifySignature(buffer, sign(buffer), SECRET)).toBe(true);
  });

  it("accepts an uppercase hex digest", () => {
    const header = `sha256=${sign(BODY).slice("sha256=".length).toUpperCase()}`;
    expect(verifySignature(BODY, header, SECRET)).toBe(true);
  });

  it("handles multi-byte (unicode) bodies", () => {
    const body = JSON.stringify({ text: "नमस्ते 👋 café" });
    expect(verifySignature(body, sign(body), SECRET)).toBe(true);
  });

  it("rejects a signature computed with a different secret", () => {
    expect(verifySignature(BODY, sign(BODY, "other_secret"), SECRET)).toBe(false);
  });

  it("rejects when the body was tampered with", () => {
    const header = sign(BODY);
    expect(verifySignature(`${BODY} `, header, SECRET)).toBe(false);
  });

  it("rejects when the body is re-serialized (whitespace changed)", () => {
    const header = sign(BODY);
    const reserialized = JSON.stringify(JSON.parse(BODY), null, 2);
    expect(verifySignature(reserialized, header, SECRET)).toBe(false);
  });

  it("rejects a missing header", () => {
    expect(verifySignature(BODY, undefined, SECRET)).toBe(false);
    expect(verifySignature(BODY, null, SECRET)).toBe(false);
    expect(verifySignature(BODY, "", SECRET)).toBe(false);
  });

  it("rejects a header without the sha256= prefix", () => {
    const bareHex = sign(BODY).slice("sha256=".length);
    expect(verifySignature(BODY, bareHex, SECRET)).toBe(false);
    expect(verifySignature(BODY, `sha1=${bareHex}`, SECRET)).toBe(false);
  });

  it("rejects malformed digests (wrong length or non-hex) without throwing", () => {
    expect(verifySignature(BODY, "sha256=abc123", SECRET)).toBe(false);
    expect(verifySignature(BODY, `sha256=${"z".repeat(64)}`, SECRET)).toBe(false);
    expect(verifySignature(BODY, `sha256=${"a".repeat(128)}`, SECRET)).toBe(false);
    expect(verifySignature(BODY, "sha256=", SECRET)).toBe(false);
  });

  it("fails gracefully when the secret is missing or empty", () => {
    expect(verifySignature(BODY, sign(BODY), undefined)).toBe(false);
    expect(verifySignature(BODY, sign(BODY), "")).toBe(false);
  });

  it("falls back to META_APP_SECRET from the environment", () => {
    vi.stubEnv("META_APP_SECRET", SECRET);
    expect(verifySignature(BODY, sign(BODY))).toBe(true);
  });

  it("returns false when META_APP_SECRET is unset and no secret is passed", () => {
    vi.stubEnv("META_APP_SECRET", "");
    expect(verifySignature(BODY, sign(BODY))).toBe(false);
  });
});