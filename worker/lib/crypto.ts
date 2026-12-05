const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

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

export const base64UrlDecode = (input: string): Uint8Array<ArrayBuffer> | null => {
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

/**
 * Normalize a public key string whether passed raw ("AbC...") or with prefix ("noauth:AbC..." / "noauth:ed25519:AbC...").
 */
export const normalizePublicKeyInput = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const stripped = trimmed
    .replace(/^https?:\/\/(?:www\.)?noauth\.uriv\.me(?:\/k\/|#)/i, "")
    .replace(/^noauth:(?:ed25519:)?/i, "")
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

export const formatBioTag = (publicKey: string): string =>
  `noauth:${publicKey}`;

/**
 * Extracts all valid 32-byte Ed25519 NoAuth public keys from bio or post text.
 * Supports:
 *   - noauth:<43-char-base64url>
 *   - noauth:ed25519:<43-char-base64url>
 *   - noauth.uriv.me/k/<43-char-base64url>
 *   - noauth.uriv.me#<43-char-base64url>
 */
export const extractPublicKeysFromText = (
  text: string | null | undefined,
): string[] => {
  if (!text) return [];
  const results: string[] = [];
  const seen = new Set<string>();

  const patterns = [
    /(?:^|[^A-Za-z0-9_.-])noauth:(?:ed25519:)?([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
    /noauth\.uriv\.me(?:\/k\/|#)([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/gi,
  ];

  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null) {
      const candidate = match[1];
      if (seen.has(candidate)) continue;
      const bytes = base64UrlDecode(candidate);
      if (bytes && bytes.byteLength === 32) {
        seen.add(candidate);
        results.push(candidate);
      }
    }
  }

  return results;
};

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
      /(?:\s*[•·|—–\-/]*\s*)?(?:https?:\/\/)?(?:www\.)?noauth\.uriv\.me(?:\/k\/|#)[A-Za-z0-9_-]{43}(?:\s*[•·|—–\-/]*\s*)?/gi,
      " ",
    )
    .replace(
      /(?:\s*[•·|—–\-/]*\s*)?noauth:(?:ed25519:)?[A-Za-z0-9_-]{43}(?:\s*[•·|—–\-/]*\s*)?/gi,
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
  if (!keyBytes || keyBytes.byteLength !== 32) return false;
  if (!sigBytes || sigBytes.byteLength !== 64) return false;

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
