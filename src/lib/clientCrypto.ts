import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const STORAGE_KEY = "noauth-pq-keypair-v2";
const TRANSFER_HASH_PREFIX = "import=";
const ENCRYPTED_BACKUP_PREFIX = "noauth_pq_enc1:";
const TRANSFER_PBKDF2_ITERATIONS = 600_000;
const TRANSFER_SALT_BYTES = 16;
const TRANSFER_IV_BYTES = 12;
const TRANSFER_AAD = new TextEncoder().encode("noauth:transfer:v1");
// 32 unambiguous lowercase alphanumeric chars (omits 0, 1, l, o) -> 5 bits/char.
const PASSPHRASE_ALPHABET = "23456789abcdefghijkmnpqrstuvwxyz";
export const MIN_TRANSFER_PASSPHRASE_LENGTH = 8;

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

export const isEncryptedSecretBackup = (raw: string): boolean =>
  raw.trim().startsWith(ENCRYPTED_BACKUP_PREFIX);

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

// =============================================================================
// Local-Only Encrypted Device Transfer (PBKDF2-SHA-256 + AES-256-GCM)
// Private keys never touch the server — encrypted & decrypted strictly in-browser.
// =============================================================================

/**
 * Generates a 60-bit random transfer passphrase formatted as `xxxx-xxxx-xxxx`
 * using 32 unambiguous lowercase alphanumeric characters (no 0, 1, l, o).
 */
export const generateTransferPassphrase = (): string => {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let raw = "";
  for (let i = 0; i < bytes.length; i++) {
    raw += PASSPHRASE_ALPHABET[bytes[i] & 31];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
};

const deriveTransferAesKey = async (
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  usage: "encrypt" | "decrypt",
): Promise<CryptoKey> => {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: TRANSFER_PBKDF2_ITERATIONS,
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
};

export const encryptSecretBackup = async (
  kp: StoredPQKeypair,
  passphrase: string,
): Promise<string> => {
  const secret = passphrase.trim();
  if (secret.length < MIN_TRANSFER_PASSPHRASE_LENGTH) {
    throw new Error(
      `Passphrase must be at least ${MIN_TRANSFER_PASSPHRASE_LENGTH} characters.`,
    );
  }
  const salt = new Uint8Array(new ArrayBuffer(TRANSFER_SALT_BYTES));
  const iv = new Uint8Array(new ArrayBuffer(TRANSFER_IV_BYTES));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveTransferAesKey(secret, salt, "encrypt");
  const plaintext = new TextEncoder().encode(formatSecretBackup(kp));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: TRANSFER_AAD },
      key,
      plaintext,
    ),
  );

  return `${ENCRYPTED_BACKUP_PREFIX}${base64UrlEncode(salt)}.${base64UrlEncode(iv)}.${base64UrlEncode(ciphertext)}`;
};

export const decryptSecretBackup = async (
  raw: string,
  passphrase: string,
): Promise<StoredPQKeypair> => {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(ENCRYPTED_BACKUP_PREFIX)) {
    throw new Error("Invalid encrypted backup format.");
  }
  const secret = passphrase.trim();
  if (!secret) {
    throw new Error("Enter the transfer passphrase to unlock this key.");
  }

  const parts = trimmed.slice(ENCRYPTED_BACKUP_PREFIX.length).split(".");
  if (parts.length !== 3) {
    throw new Error("Corrupted encrypted transfer payload.");
  }

  let salt: Uint8Array<ArrayBuffer>;
  let iv: Uint8Array<ArrayBuffer>;
  let ciphertext: Uint8Array<ArrayBuffer>;
  try {
    salt = base64UrlDecode(parts[0]);
    iv = base64UrlDecode(parts[1]);
    ciphertext = base64UrlDecode(parts[2]);
  } catch {
    throw new Error("Corrupted encrypted transfer payload.");
  }

  if (
    salt.byteLength !== TRANSFER_SALT_BYTES ||
    iv.byteLength !== TRANSFER_IV_BYTES ||
    ciphertext.byteLength < 16
  ) {
    throw new Error("Corrupted encrypted transfer payload.");
  }

  try {
    const key = await deriveTransferAesKey(secret, salt, "decrypt");
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: TRANSFER_AAD },
      key,
      ciphertext,
    );
    const decoded = new TextDecoder().decode(plainBuf);
    return await parseSecretBackup(decoded);
  } catch {
    throw new Error("Wrong passphrase or corrupted encrypted key.");
  }
};

export const buildEncryptedTransferUrl = async (
  origin: string,
  kp: StoredPQKeypair,
  passphrase: string,
): Promise<string> => {
  const encrypted = await encryptSecretBackup(kp, passphrase);
  return `${origin.replace(/\/+$/, "")}/#${TRANSFER_HASH_PREFIX}${encodeURIComponent(
    encrypted,
  )}`;
};

export const extractImportPayloadFromHash = (hash: string): string | null => {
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
