import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import type { KeyAlgorithm } from "../types";

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const ED25519_PK_BYTES = 32;
const ED25519_SIG_BYTES = 64;
const MLDSA65_PK_BYTES = 1952;
const MLDSA65_SIG_BYTES = 3309;

export const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
};

export const base64UrlDecode = (
  input: string,
): Uint8Array<ArrayBuffer> | null => {
  const trimmed = input.trim();
  if (!trimmed || !BASE64URL_RE.test(trimmed)) return null;
  const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
};

export interface ParsedHybridPublicKey {
  ed25519PublicKey: Uint8Array<ArrayBuffer>;
  mlDsa65PublicKey: Uint8Array<ArrayBuffer>;
  encoded: string;
}

export const parseHybridPublicKey = (
  raw: string | null | undefined,
): ParsedHybridPublicKey | null => {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("pq1:")) return null;
  const parts = trimmed.slice(4).split(".");
  if (parts.length !== 2) return null;

  const edBytes = base64UrlDecode(parts[0]);
  const pqBytes = base64UrlDecode(parts[1]);
  if (
    !edBytes ||
    edBytes.byteLength !== ED25519_PK_BYTES ||
    !pqBytes ||
    pqBytes.byteLength !== MLDSA65_PK_BYTES
  ) {
    return null;
  }

  return {
    ed25519PublicKey: edBytes,
    mlDsa65PublicKey: pqBytes,
    encoded: `pq1:${parts[0]}.${parts[1]}`,
  };
};

/**
 * Computes the deterministic 32-byte (43-char base64url) SHA-256 fingerprint
 * committing to BOTH the Ed25519 and ML-DSA-65 public keys.
 */
export const computeHybridKeyId = async (
  ed25519PublicKey: Uint8Array,
  mlDsa65PublicKey: Uint8Array,
): Promise<string> => {
  const prefix = new TextEncoder().encode("noauth:pq1:");
  const combined = new Uint8Array(
    new ArrayBuffer(
      prefix.byteLength +
        ed25519PublicKey.byteLength +
        mlDsa65PublicKey.byteLength,
    ),
  );
  combined.set(prefix, 0);
  combined.set(ed25519PublicKey, prefix.byteLength);
  combined.set(mlDsa65PublicKey, prefix.byteLength + ed25519PublicKey.byteLength);

  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", combined));
  return base64UrlEncode(digest);
};

export const verifyFullPublicKeyMatchesKeyId = async (
  publicKeyId: string,
  fullPublicKey: string,
): Promise<ParsedHybridPublicKey | null> => {
  const parsed = parseHybridPublicKey(fullPublicKey);
  if (!parsed) return null;
  try {
    await crypto.subtle.importKey(
      "raw",
      parsed.ed25519PublicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
  } catch {
    return null;
  }
  const computed = await computeHybridKeyId(
    parsed.ed25519PublicKey,
    parsed.mlDsa65PublicKey,
  );
  if (computed !== publicKeyId) return null;
  return parsed;
};

/**
 * Normalize a 43-char key identifier whether passed raw or prefixed
 * (`noauth:pq1:...`, `noauth:...`, `noauth:ed25519:...`, `https://noauth.uriv.me/k/...`).
 */
export const normalizePublicKeyInput = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const stripped = trimmed
    .replace(/^https?:\/\/(?:www\.)?noauth\.uriv\.me(?:\/(?:k|pq1)\/|#)/i, "")
    .replace(/^noauth:(?:pq1:|ed25519:)?/i, "")
    .trim();

  if (stripped.length !== 43 || !BASE64URL_RE.test(stripped)) {
    return null;
  }
  const bytes = base64UrlDecode(stripped);
  if (!bytes || bytes.byteLength !== 32) {
    return null;
  }
  return stripped;
};

export const isValidEd25519PublicKey = async (
  raw: string,
): Promise<boolean> => {
  const key = normalizePublicKeyInput(raw);
  if (!key) return false;
  const bytes = base64UrlDecode(key);
  if (!bytes || bytes.byteLength !== 32) return false;
  try {
    await crypto.subtle.importKey("raw", bytes, { name: "Ed25519" }, true, [
      "verify",
    ]);
    return true;
  } catch {
    return false;
  }
};

export const formatBioTag = (
  publicKey: string,
  algorithm: KeyAlgorithm = "ml-dsa-65+ed25519",
): string =>
  algorithm === "ml-dsa-65+ed25519"
    ? `noauth:pq1:${publicKey}`
    : `noauth:${publicKey}`;

export interface ExtractedBioKey {
  publicKey: string;
  algorithm: KeyAlgorithm;
}

/**
 * Extracts all NoAuth public key tags from bio or post text.
 * Supports:
 *   - noauth:pq1:<43-char-base64url>     (Post-Quantum Hybrid ML-DSA-65 + Ed25519, preferred)
 *   - noauth.uriv.me/pq1/<43-char>
 *   - noauth:<43-char-base64url>         (Legacy Ed25519)
 *   - noauth:ed25519:<43-char-base64url> (Legacy Ed25519)
 *   - noauth.uriv.me/k/<43-char>         (Legacy Ed25519)
 *   - noauth.uriv.me#<43-char>           (Legacy Ed25519)
 */
export const extractBioKeysFromText = (
  text: string | null | undefined,
): ExtractedBioKey[] => {
  if (!text) return [];
  const results: ExtractedBioKey[] = [];
  const seen = new Set<string>();

  const pqPatterns = [
    /(?:^|[^A-Za-z0-9_.-])noauth:pq1:([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
    /noauth\.uriv\.me\/pq1\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
  ];
  for (const re of pqPatterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const candidate = match[1];
      const dedupeKey = `pq1:${candidate}`;
      if (seen.has(dedupeKey)) continue;
      const bytes = base64UrlDecode(candidate);
      if (bytes && bytes.byteLength === 32) {
        seen.add(dedupeKey);
        results.push({ publicKey: candidate, algorithm: "ml-dsa-65+ed25519" });
      }
    }
  }

  const legacyPatterns = [
    /(?:^|[^A-Za-z0-9_.-])noauth:(?:ed25519:)?([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
    /noauth\.uriv\.me(?:\/k\/|#)([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
  ];
  for (const re of legacyPatterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const candidate = match[1];
      if (seen.has(`pq1:${candidate}`) || seen.has(`ed:${candidate}`)) continue;
      const bytes = base64UrlDecode(candidate);
      if (bytes && bytes.byteLength === 32) {
        seen.add(`ed:${candidate}`);
        results.push({ publicKey: candidate, algorithm: "ed25519" });
      }
    }
  }

  return results;
};

export const extractPublicKeysFromText = (
  text: string | null | undefined,
): string[] => extractBioKeysFromText(text).map((k) => k.publicKey);

export const textContainsPublicKey = (
  text: string | null | undefined,
  expectedPublicKey: string,
): boolean => {
  const normalized = normalizePublicKeyInput(expectedPublicKey);
  if (!normalized || !text) return false;
  return extractPublicKeysFromText(text).includes(normalized);
};

export const stripNoAuthTagFromBio = (
  bio: string | null | undefined,
): string | null => {
  if (!bio) return null;
  const cleaned = bio
    .replace(
      /(?:\s*[•·|—–\-/]*\s*)?(?:https?:\/\/)?(?:www\.)?noauth\.uriv\.me(?:\/(?:k|pq1)\/|#)[A-Za-z0-9_-]{43}(?:\s*[•·|—–\-/]*\s*)?/gi,
      " ",
    )
    .replace(
      /(?:\s*[•·|—–\-/]*\s*)?noauth:(?:pq1:|ed25519:)?[A-Za-z0-9_-]{43}(?:\s*[•·|—–\-/]*\s*)?/gi,
      " ",
    )
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s•·|—–\-/]+|[\s•·|—–\-/]+$/g, "")
    .trim();
  return cleaned || null;
};

export const verifyEd25519Signature = async (params: {
  publicKey: string;
  message: string;
  signature: string;
}): Promise<boolean> => {
  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) return false;

  const keyBytes = base64UrlDecode(normalizedKey);
  const sigBytes = base64UrlDecode(params.signature);
  if (!keyBytes || keyBytes.byteLength !== ED25519_PK_BYTES) return false;
  if (!sigBytes || sigBytes.byteLength !== ED25519_SIG_BYTES) return false;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const msgBytes = new TextEncoder().encode(params.message);
    return await crypto.subtle.verify(
      { name: "Ed25519" },
      cryptoKey,
      sigBytes,
      msgBytes,
    );
  } catch {
    return false;
  }
};

/**
 * Verifies a Post-Quantum Hybrid (ML-DSA-65 + Ed25519) signature.
 * BOTH the classical Ed25519 signature AND the NIST FIPS 204 ML-DSA-65 signature
 * must verify cleanly, AND SHA-256(fullPublicKey) must equal publicKeyId!
 */
export const verifyHybridSignature = async (params: {
  publicKeyId: string;
  fullPublicKey: string;
  message: string;
  signature: string;
}): Promise<boolean> => {
  const parsedKey = await verifyFullPublicKeyMatchesKeyId(
    params.publicKeyId,
    params.fullPublicKey,
  );
  if (!parsedKey) return false;

  const rawSig = params.signature.trim();
  if (!rawSig.startsWith("pq1:")) return false;
  const sigParts = rawSig.slice(4).split(".");
  if (sigParts.length !== 2) return false;

  const edSig = base64UrlDecode(sigParts[0]);
  const pqSig = base64UrlDecode(sigParts[1]);
  if (
    !edSig ||
    edSig.byteLength !== ED25519_SIG_BYTES ||
    !pqSig ||
    pqSig.byteLength !== MLDSA65_SIG_BYTES
  ) {
    return false;
  }

  const msgBytes = new TextEncoder().encode(params.message);

  // 1. Verify Ed25519 classical signature
  let edOk = false;
  try {
    const edCryptoKey = await crypto.subtle.importKey(
      "raw",
      parsedKey.ed25519PublicKey,
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    edOk = await crypto.subtle.verify(
      { name: "Ed25519" },
      edCryptoKey,
      edSig,
      msgBytes,
    );
  } catch {
    return false;
  }
  if (!edOk) return false;

  // 2. Verify NIST FIPS 204 ML-DSA-65 post-quantum signature
  try {
    return ml_dsa65.verify(pqSig, msgBytes, parsedKey.mlDsa65PublicKey);
  } catch {
    return false;
  }
};

export const verifyNoAuthSignature = async (params: {
  publicKey: string;
  algorithm: KeyAlgorithm;
  fullPublicKey?: string | null;
  message: string;
  signature: string;
}): Promise<boolean> => {
  if (params.algorithm === "ml-dsa-65+ed25519") {
    if (!params.fullPublicKey) return false;
    return verifyHybridSignature({
      publicKeyId: params.publicKey,
      fullPublicKey: params.fullPublicKey,
      message: params.message,
      signature: params.signature,
    });
  }
  return verifyEd25519Signature({
    publicKey: params.publicKey,
    message: params.message,
    signature: params.signature,
  });
};

export const sha256Hex = async (input: string): Promise<string> => {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
};

export const generateApiKey = (): {
  apiKey: string;
  prefix: string;
  id: string;
} => {
  const keyBytes = new Uint8Array(24);
  crypto.getRandomValues(keyBytes);
  const token = base64UrlEncode(keyBytes);
  const apiKey = `na_live_${token}`;
  const prefix = apiKey.slice(0, 16);

  const idBytes = new Uint8Array(12);
  crypto.getRandomValues(idBytes);
  const id = Array.from(idBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  return { apiKey, prefix, id };
};
