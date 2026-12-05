import { base64UrlDecode, base64UrlEncode } from "./crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_PERIOD_SEC = 30;
const TOTP_DIGITS = 6;
const TOTP_ALLOWED_DRIFT_STEPS = 1; // +/- 30 seconds

export const base32Encode = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
};

export const base32Decode = (raw: string): Uint8Array<ArrayBuffer> | null => {
  const cleaned = raw.toUpperCase().replace(/[\s=-]+/g, "");
  if (!cleaned || cleaned.length < 16) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const buf = new Uint8Array(new ArrayBuffer(out.length));
  buf.set(out);
  return buf;
};

export const computeTotpForStep = async (
  secretBytes: Uint8Array<ArrayBuffer>,
  step: number,
): Promise<string> => {
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  view.setUint32(0, high, false);
  view.setUint32(4, low, false);

  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counterBuf));
  const offset = mac[mac.length - 1] & 0x0f;
  const code =
    (((mac[offset] & 0x7f) << 24) |
      ((mac[offset + 1] & 0xff) << 16) |
      ((mac[offset + 2] & 0xff) << 8) |
      (mac[offset + 3] & 0xff)) %
    10 ** TOTP_DIGITS;
  return String(code).padStart(TOTP_DIGITS, "0");
};

export const verifyTotpCode = async (params: {
  secretBase32: string;
  code: string;
  nowMs?: number;
  lastUsedStep?: number | null;
}): Promise<{ valid: true; step: number } | { valid: false }> => {
  const cleanCode = params.code.replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(cleanCode)) return { valid: false };

  const secretBytes = base32Decode(params.secretBase32);
  if (!secretBytes || secretBytes.byteLength < 16) return { valid: false };

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const currentStep = Math.floor(nowSec / TOTP_PERIOD_SEC);

  for (
    let delta = -TOTP_ALLOWED_DRIFT_STEPS;
    delta <= TOTP_ALLOWED_DRIFT_STEPS;
    delta++
  ) {
    const candidateStep = currentStep + delta;
    if (
      typeof params.lastUsedStep === "number" &&
      candidateStep <= params.lastUsedStep
    ) {
      continue;
    }
    const expected = await computeTotpForStep(secretBytes, candidateStep);
    if (expected === cleanCode) {
      return { valid: true, step: candidateStep };
    }
  }
  return { valid: false };
};

// =============================================================================
// Post-Quantum Symmetric Encryption at Rest (AES-256-GCM + HKDF-SHA-256)
// =============================================================================

const deriveVaultAesKey = async (
  masterSecret: string,
  saltContext: string,
): Promise<CryptoKey> => {
  const rawMaterial = new TextEncoder().encode(masterSecret);
  const baseKey = await crypto.subtle.importKey(
    "raw",
    rawMaterial,
    { name: "HKDF" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode(`noauth:vault:v1:${saltContext}`),
      info: new TextEncoder().encode("aes-256-gcm"),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
};

export const encryptVaultSecret = async (
  plaintext: string,
  masterSecret: string,
  context: string,
): Promise<string> => {
  const key = await deriveVaultAesKey(masterSecret, context);
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(plaintext),
    ),
  );
  return `v1:${base64UrlEncode(iv)}.${base64UrlEncode(ciphertext)}`;
};

export const decryptVaultSecret = async (
  encoded: string,
  masterSecret: string,
  context: string,
): Promise<string | null> => {
  if (!encoded.startsWith("v1:")) return null;
  const parts = encoded.slice(3).split(".");
  if (parts.length !== 2) return null;
  const iv = base64UrlDecode(parts[0]);
  const ciphertext = base64UrlDecode(parts[1]);
  if (!iv || iv.byteLength !== 12 || !ciphertext || ciphertext.byteLength < 16) {
    return null;
  }
  try {
    const key = await deriveVaultAesKey(masterSecret, context);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
};
