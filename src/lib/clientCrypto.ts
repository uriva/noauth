import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const STORAGE_KEY = "noauth-pq-keypair-v2";
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export interface StoredPQKeypair {
  version: "pq1";
  algorithm: "ml-dsa-65+ed25519";
  /** 43-char base64url SHA-256 fingerprint of (ed25519_pk || mldsa65_pk) */
  publicKey: string;
  /** Full wire-encoded hybrid public key: pq1:<ed25519_pk>.<mldsa65_pk> */
  fullPublicKey: string;
  /** Ed25519 JWK public x (43 chars) */
  ed25519PublicKey: string;
  /** Ed25519 JWK private d (43 chars) */
  ed25519PrivateSeed: string;
  /** 32-byte deterministic seed for ml_dsa65.keygen (43 chars) */
  mlDsa65Seed: string;
  /** Full 1952-byte ML-DSA-65 public key (base64url) */
  mlDsa65PublicKey: string;
  createdAt: number;
}

const base64UrlEncode = (bytes: Uint8Array): string => {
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

const base64UrlDecode = (input: string): Uint8Array<ArrayBuffer> => {
  const normalized = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const binary = atob(normalized + "=".repeat(padLen));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const computeHybridKeyId = async (
  edPk: Uint8Array,
  pqPk: Uint8Array,
): Promise<string> => {
  const prefix = new TextEncoder().encode("noauth:pq1:");
  const combined = new Uint8Array(
    new ArrayBuffer(prefix.byteLength + edPk.byteLength + pqPk.byteLength),
  );
  combined.set(prefix, 0);
  combined.set(edPk, prefix.byteLength);
  combined.set(pqPk, prefix.byteLength + edPk.byteLength);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", combined));
  return base64UrlEncode(digest);
};

export const formatBioTag = (publicKey: string): string =>
  `noauth:pq1:${publicKey}`;

export const formatSecretBackup = (kp: StoredPQKeypair): string =>
  `noauth_pq_sk:${kp.ed25519PrivateSeed}.${kp.ed25519PublicKey}.${kp.mlDsa65Seed}`;

export const generatePQKeypair = async (): Promise<StoredPQKeypair> => {
  const edPair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const edJwk = await crypto.subtle.exportKey("jwk", edPair.privateKey);
  if (!edJwk.d || !edJwk.x) {
    throw new Error("Your browser failed to export Ed25519 JWK parameters.");
  }
  const edPkBytes = base64UrlDecode(edJwk.x);

  const pqSeed = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(pqSeed);
  const pqKeys = ml_dsa65.keygen(pqSeed);

  const mlDsa65PublicKey = base64UrlEncode(pqKeys.publicKey);
  const publicKey = await computeHybridKeyId(edPkBytes, pqKeys.publicKey);
  const fullPublicKey = `pq1:${edJwk.x}.${mlDsa65PublicKey}`;

  return {
    version: "pq1",
    algorithm: "ml-dsa-65+ed25519",
    publicKey,
    fullPublicKey,
    ed25519PublicKey: edJwk.x,
    ed25519PrivateSeed: edJwk.d,
    mlDsa65Seed: base64UrlEncode(pqSeed),
    mlDsa65PublicKey,
    createdAt: Date.now(),
  };
};

export const loadStoredKeypair = (): StoredPQKeypair | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPQKeypair>;
    if (
      parsed.version === "pq1" &&
      typeof parsed.publicKey === "string" &&
      parsed.publicKey.length === 43 &&
      typeof parsed.fullPublicKey === "string" &&
      parsed.fullPublicKey.startsWith("pq1:") &&
      typeof parsed.ed25519PublicKey === "string" &&
      parsed.ed25519PublicKey.length === 43 &&
      typeof parsed.ed25519PrivateSeed === "string" &&
      parsed.ed25519PrivateSeed.length === 43 &&
      typeof parsed.mlDsa65Seed === "string" &&
      parsed.mlDsa65Seed.length === 43 &&
      typeof parsed.mlDsa65PublicKey === "string"
    ) {
      return parsed as StoredPQKeypair;
    }
  } catch {
    // ignore storage errors
  }
  return null;
};

export const saveStoredKeypair = (kp: StoredPQKeypair): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(kp));
  } catch {
    // ignore storage errors
  }
};

export const loadOrCreateKeypair = async (): Promise<StoredPQKeypair> => {
  const existing = loadStoredKeypair();
  if (existing) return existing;
  const fresh = await generatePQKeypair();
  saveStoredKeypair(fresh);
  return fresh;
};

export const parseSecretBackup = async (
  raw: string,
): Promise<StoredPQKeypair> => {
  const cleaned = raw.trim().replace(/^noauth_pq_sk:/i, "");
  const parts = cleaned.split(".");
  if (
    parts.length !== 3 ||
    parts[0].length !== 43 ||
    parts[1].length !== 43 ||
    parts[2].length !== 43
  ) {
    throw new Error(
      "Invalid post-quantum secret backup. Expected noauth_pq_sk:<edSeed>.<edPub>.<pqSeed>.",
    );
  }

  const [ed25519PrivateSeed, ed25519PublicKey, mlDsa65Seed] = parts;

  // Validate Ed25519 portion
  const edPriv = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      d: ed25519PrivateSeed,
      x: ed25519PublicKey,
      ext: true,
    },
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  await crypto.subtle.sign(
    { name: "Ed25519" },
    edPriv,
    new TextEncoder().encode("noauth:self-test"),
  );

  // Deterministically derive ML-DSA-65 public key from 32-byte seed
  const pqSeedBytes = base64UrlDecode(mlDsa65Seed);
  if (pqSeedBytes.byteLength !== 32) {
    throw new Error("Invalid ML-DSA-65 seed length.");
  }
  const pqKeys = ml_dsa65.keygen(pqSeedBytes);
  const edPkBytes = base64UrlDecode(ed25519PublicKey);
  const mlDsa65PublicKey = base64UrlEncode(pqKeys.publicKey);
  const publicKey = await computeHybridKeyId(edPkBytes, pqKeys.publicKey);
  const fullPublicKey = `pq1:${ed25519PublicKey}.${mlDsa65PublicKey}`;

  return {
    version: "pq1",
    algorithm: "ml-dsa-65+ed25519",
    publicKey,
    fullPublicKey,
    ed25519PublicKey,
    ed25519PrivateSeed,
    mlDsa65Seed,
    mlDsa65PublicKey,
    createdAt: Date.now(),
  };
};

export const importSecretBackup = async (
  raw: string,
): Promise<StoredPQKeypair> => {
  const kp = await parseSecretBackup(raw);
  saveStoredKeypair(kp);
  return kp;
};

const TRANSFER_HASH_PREFIX = "import=";

export const buildTransferUrl = (
  origin: string,
  kp: StoredPQKeypair,
): string =>
  `${origin.replace(/\/+$/, "")}/#${TRANSFER_HASH_PREFIX}${encodeURIComponent(
    formatSecretBackup(kp),
  )}`;

export const extractImportSecretFromHash = (hash: string): string | null => {
  const cleaned = hash.replace(/^#/, "").trim();
  if (!cleaned.startsWith(TRANSFER_HASH_PREFIX)) return null;
  const rawValue = cleaned.slice(TRANSFER_HASH_PREFIX.length);
  if (!rawValue) return null;
  try {
    const decoded = decodeURIComponent(rawValue).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return rawValue.trim() || null;
  }
};

// ML-DSA-65 key derivation from the 32-byte seed is deterministic, so cache
// the derived keypair per seed instead of re-running keygen on every signature.
let cachedPqSeedB64 = "";
let cachedPqKeys: ReturnType<typeof ml_dsa65.keygen> | null = null;

const getPqKeys = (seedB64: string): ReturnType<typeof ml_dsa65.keygen> => {
  if (cachedPqKeys && cachedPqSeedB64 === seedB64) return cachedPqKeys;
  cachedPqKeys = ml_dsa65.keygen(base64UrlDecode(seedB64));
  cachedPqSeedB64 = seedB64;
  return cachedPqKeys;
};

/**
 * Produces a Post-Quantum Hybrid signature (`pq1:<ed25519_sig>.<mldsa65_sig>`).
 */
export const signMessageWithKeypair = async (
  kp: StoredPQKeypair,
  message: string,
): Promise<string> => {
  const msgBytes = new TextEncoder().encode(message);

  // 1. Classical Ed25519 signature
  const edPriv = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      d: kp.ed25519PrivateSeed,
      x: kp.ed25519PublicKey,
    },
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const edSigBuf = await crypto.subtle.sign(
    { name: "Ed25519" },
    edPriv,
    msgBytes,
  );
  const edSigB64 = base64UrlEncode(new Uint8Array(edSigBuf));

  // 2. Post-Quantum NIST FIPS 204 ML-DSA-65 signature
  const pqKeys = getPqKeys(kp.mlDsa65Seed);
  const pqSigBytes = ml_dsa65.sign(msgBytes, pqKeys.secretKey);
  const pqSigB64 = base64UrlEncode(pqSigBytes);

  return `pq1:${edSigB64}.${pqSigB64}`;
};

/**
 * Generates a fresh 160-bit Base32 TOTP secret compatible with Google Authenticator,
 * Apple Passwords, 1Password, Microsoft Authenticator, Authy, and Bitwarden.
 */
export const generateTotpSecretBase32 = (): string => {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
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

export const buildOtpAuthUri = (
  secretBase32: string,
  accountLabel: string,
): string => {
  const safeLabel = accountLabel.replace(/[:\s]+/g, "").slice(0, 32) || "identity";
  return `otpauth://totp/NoAuth:${encodeURIComponent(safeLabel)}?secret=${encodeURIComponent(secretBase32)}&issuer=NoAuth&algorithm=SHA1&digits=6&period=30`;
};
