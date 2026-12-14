import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";

const STORAGE_KEY = "noauth-identity-v3";
const LEGACY_STORAGE_KEY = "noauth-pq-keypair-v2";
const TRANSFER_HASH_PREFIX = "import=";
const ENCRYPTED_BACKUP_PREFIX = "noauth_pq_enc1:";
const TRANSFER_PBKDF2_ITERATIONS = 600_000;
const TRANSFER_SALT_BYTES = 16;
const TRANSFER_IV_BYTES = 12;
const TRANSFER_AAD = new TextEncoder().encode("noauth:transfer:v1");
// 32 unambiguous lowercase alphanumeric chars (omits 0, 1, l, o) -> 5 bits/char.
const PASSPHRASE_ALPHABET = "23456789abcdefghijkmnpqrstuvwxyz";
export const MIN_TRANSFER_PASSPHRASE_LENGTH = 8;

// Domain-separated constants for stateless WebAuthn PRF -> Hybrid PQ key derivation
const PRF_SALT_LABEL = "noauth:pq1:prf-v1";
const PRF_HKDF_SALT = new TextEncoder().encode("noauth:pq1:hkdf-v1");
const PRF_HKDF_INFO = new TextEncoder().encode("noauth:pq1:hybrid-seeds-v1");
// RFC 8410 Ed25519 PKCS#8 private key ASN.1 prefix (16 bytes + 32-byte seed)
const ED25519_PKCS8_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04,
  0x22, 0x04, 0x20,
]);

/**
 * Stateless passkey-backed identity. Stores ONLY public metadata and the
 * WebAuthn credential ID — zero private key material is ever written to
 * browser storage. Private seeds are derived on demand in memory via WebAuthn
 * PRF during signing and immediately wiped.
 */
export interface PasskeyPQIdentity {
  mode: "passkey-prf";
  version: "pq1";
  algorithm: "ml-dsa-65+ed25519";
  /** 43-char base64url SHA-256 fingerprint of (ed25519_pk || mldsa65_pk) */
  publicKey: string;
  /** Full wire-encoded hybrid public key: pq1:<ed25519_pk>.<mldsa65_pk> */
  fullPublicKey: string;
  /** Base64url WebAuthn credential ID */
  credentialId: string;
  createdAt: number;
}

/**
 * Browser-local hybrid keypair (fallback for browsers/authenticators without
 * WebAuthn PRF support, or imported encrypted backups).
 */
export interface StoredPQKeypair {
  mode?: "local";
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

export type ActiveIdentity = PasskeyPQIdentity | StoredPQKeypair;

export const isPasskeyIdentity = (
  identity: ActiveIdentity | null | undefined,
): identity is PasskeyPQIdentity =>
  Boolean(identity && identity.mode === "passkey-prf");

export class PrfUnsupportedError extends Error {
  constructor(
    message = "Your browser or passkey manager does not support the WebAuthn PRF extension yet. You can use a browser-only key instead.",
  ) {
    super(message);
    this.name = "PrfUnsupportedError";
  }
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

const toUint8Array = (value: unknown): Uint8Array<ArrayBuffer> | null => {
  if (!value) return null;
  if (value instanceof ArrayBuffer) {
    const out = new Uint8Array(new ArrayBuffer(value.byteLength));
    out.set(new Uint8Array(value));
    return out;
  }
  if (ArrayBuffer.isView(value)) {
    const out = new Uint8Array(new ArrayBuffer(value.byteLength));
    out.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return out;
  }
  // Some 3rd-party password manager extensions return plain number arrays.
  if (
    Array.isArray(value) &&
    value.every((n) => typeof n === "number" && n >= 0 && n <= 255)
  ) {
    const out = new Uint8Array(new ArrayBuffer(value.length));
    out.set(value);
    return out;
  }
  return null;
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

/**
 * Deterministically derives a hybrid ML-DSA-65 + Ed25519 keypair from two
 * 32-byte seeds using native WebCrypto (PKCS#8 Ed25519 import) and FIPS 204
 * ML-DSA-65 keygen.
 */
const buildHybridKeypairFromSeeds = async (
  edSeed: Uint8Array,
  pqSeed: Uint8Array,
): Promise<StoredPQKeypair> => {
  if (edSeed.byteLength !== 32 || pqSeed.byteLength !== 32) {
    throw new Error("Expected 32-byte Ed25519 and ML-DSA-65 seeds.");
  }

  const pkcs8 = new Uint8Array(new ArrayBuffer(48));
  pkcs8.set(ED25519_PKCS8_PREFIX, 0);
  pkcs8.set(edSeed, ED25519_PKCS8_PREFIX.byteLength);

  try {
    const edPriv = await crypto.subtle.importKey(
      "pkcs8",
      pkcs8,
      { name: "Ed25519" },
      true,
      ["sign"],
    );
    const edJwk = await crypto.subtle.exportKey("jwk", edPriv);
    if (!edJwk.d || !edJwk.x) {
      throw new Error("Your browser failed to derive Ed25519 JWK parameters.");
    }
    const edPkBytes = base64UrlDecode(edJwk.x);
    const pqKeys = ml_dsa65.keygen(pqSeed);

    const mlDsa65PublicKey = base64UrlEncode(pqKeys.publicKey);
    const publicKey = await computeHybridKeyId(edPkBytes, pqKeys.publicKey);
    const fullPublicKey = `pq1:${edJwk.x}.${mlDsa65PublicKey}`;

    return {
      mode: "local",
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
  } finally {
    pkcs8.fill(0);
  }
};

/**
 * Deterministically derives the hybrid ML-DSA-65 + Ed25519 keypair from a
 * 32+ byte WebAuthn PRF output using HKDF-SHA-256.
 */
export const deriveKeypairFromPrfSecret = async (
  prfSecret: Uint8Array,
): Promise<StoredPQKeypair> => {
  if (prfSecret.byteLength < 32) {
    throw new Error("Invalid WebAuthn PRF output length.");
  }
  const secretCopy = new Uint8Array(new ArrayBuffer(prfSecret.byteLength));
  secretCopy.set(prfSecret);
  let derived: Uint8Array | null = null;
  let edSeed: Uint8Array | null = null;
  let pqSeed: Uint8Array | null = null;

  try {
    const ikm = await crypto.subtle.importKey(
      "raw",
      secretCopy,
      { name: "HKDF" },
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: PRF_HKDF_SALT,
        info: PRF_HKDF_INFO,
      },
      ikm,
      512,
    );
    derived = new Uint8Array(bits);
    edSeed = derived.slice(0, 32);
    pqSeed = derived.slice(32, 64);
    return await buildHybridKeypairFromSeeds(edSeed, pqSeed);
  } finally {
    secretCopy.fill(0);
    derived?.fill(0);
    edSeed?.fill(0);
    pqSeed?.fill(0);
  }
};

export const generatePQKeypair = async (): Promise<StoredPQKeypair> => {
  const edSeed = new Uint8Array(new ArrayBuffer(32));
  const pqSeed = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(edSeed);
  crypto.getRandomValues(pqSeed);
  try {
    return await buildHybridKeypairFromSeeds(edSeed, pqSeed);
  } finally {
    edSeed.fill(0);
    pqSeed.fill(0);
  }
};

// =============================================================================
// Stateless WebAuthn PRF Passkey Support
// =============================================================================

interface PrfExtensionResults {
  enabled?: boolean;
  results?: {
    first?: unknown;
    second?: unknown;
  };
}

export const isWebAuthnSupported = (): boolean =>
  typeof window !== "undefined" &&
  Boolean(window.isSecureContext) &&
  typeof window.PublicKeyCredential !== "undefined" &&
  typeof navigator !== "undefined" &&
  typeof navigator.credentials?.create === "function" &&
  typeof navigator.credentials?.get === "function";

/**
 * True only when the device has a built-in biometric/PIN platform passkey
 * authenticator (iPhone/Mac Touch ID, Android, Windows Hello). Prevents desktop
 * browsers without platform authenticators (e.g. Linux) from popping up a
 * cross-device hybrid QR dialog that drops the WebAuthn PRF extension.
 */
export const isPlatformPasskeyAvailable = async (): Promise<boolean> => {
  if (!isWebAuthnSupported()) return false;
  try {
    if (
      typeof window.PublicKeyCredential
        .isUserVerifyingPlatformAuthenticatorAvailable === "function"
    ) {
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    // ignore
  }
  return false;
};

const getPrfSalt = async (): Promise<Uint8Array<ArrayBuffer>> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(PRF_SALT_LABEL),
  );
  const out = new Uint8Array(new ArrayBuffer(digest.byteLength));
  out.set(new Uint8Array(digest));
  return out;
};

const readPrfExtensionResults = (
  cred: PublicKeyCredential,
): PrfExtensionResults | undefined => {
  const ext = cred.getClientExtensionResults?.() as
    | (AuthenticationExtensionsClientOutputs & { prf?: PrfExtensionResults })
    | undefined;
  return ext?.prf;
};

const normalizeWebAuthnError = (err: unknown): Error => {
  if (err instanceof PrfUnsupportedError) return err;
  if (err instanceof Error) {
    if (err.name === "NotAllowedError" || err.name === "AbortError") {
      return new Error("Passkey prompt was cancelled.");
    }
    if (err.name === "InvalidStateError") {
      return new Error("A matching passkey already exists on this device.");
    }
    return err;
  }
  return new Error("Passkey authentication failed.");
};

const evaluatePrfAssertion = async (
  credentialId?: string,
): Promise<{ credentialId: string; prfOutput: Uint8Array<ArrayBuffer> }> => {
  if (!isWebAuthnSupported()) {
    throw new PrfUnsupportedError(
      "Passkeys require a modern browser over HTTPS.",
    );
  }
  const salt = await getPrfSalt();
  const challenge = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);

  const publicKeyOptions: PublicKeyCredentialRequestOptions = {
    challenge,
    userVerification: "required",
    ...(credentialId
      ? {
          allowCredentials: [
            {
              type: "public-key",
              id: base64UrlDecode(credentialId),
            },
          ],
        }
      : {}),
    extensions: {
      prf: {
        eval: {
          first: salt,
        },
      },
    } as AuthenticationExtensionsClientInputs,
  };

  let rawCred: Credential | null;
  try {
    rawCred = await navigator.credentials.get({ publicKey: publicKeyOptions });
  } catch (err) {
    throw normalizeWebAuthnError(err);
  }

  if (!rawCred || rawCred.type !== "public-key") {
    throw new Error("No passkey credential returned.");
  }

  const pkCred = rawCred as PublicKeyCredential;
  const prf = readPrfExtensionResults(pkCred);
  const prfOutput = toUint8Array(prf?.results?.first);
  if (!prfOutput || prfOutput.byteLength < 32) {
    throw new PrfUnsupportedError();
  }

  return {
    credentialId: base64UrlEncode(new Uint8Array(pkCred.rawId)),
    prfOutput,
  };
};

/**
 * Creates a new discoverable WebAuthn passkey with PRF enabled, derives the
 * deterministic hybrid ML-DSA-65 + Ed25519 public identity, stores ONLY the
 * public metadata in localStorage, and discards all private key material.
 */
export const createPasskeyIdentity = async (): Promise<PasskeyPQIdentity> => {
  if (!isWebAuthnSupported()) {
    throw new PrfUnsupportedError(
      "Passkeys require a modern browser over HTTPS.",
    );
  }

  const salt = await getPrfSalt();
  const challenge = new Uint8Array(new ArrayBuffer(32));
  const userId = new Uint8Array(new ArrayBuffer(32));
  crypto.getRandomValues(challenge);
  crypto.getRandomValues(userId);
  const shortTag = base64UrlEncode(userId.subarray(0, 6));

  let rawCred: Credential | null;
  try {
    rawCred = await navigator.credentials.create({
      publicKey: {
        rp: {
          name: "NoAuth",
        },
        user: {
          id: userId,
          name: `noauth-${shortTag}`,
          displayName: "NoAuth Post-Quantum Identity",
        },
        challenge,
        pubKeyCredParams: [
          { type: "public-key", alg: -7 }, // ES256
          { type: "public-key", alg: -8 }, // EdDSA
          { type: "public-key", alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "required",
        },
        attestation: "none",
        extensions: {
          prf: {
            eval: {
              first: salt,
            },
          },
        } as AuthenticationExtensionsClientInputs,
      },
    });
  } catch (err) {
    throw normalizeWebAuthnError(err);
  }

  if (!rawCred || rawCred.type !== "public-key") {
    throw new Error("Could not create passkey credential.");
  }

  const pkCred = rawCred as PublicKeyCredential;
  const credentialId = base64UrlEncode(new Uint8Array(pkCred.rawId));
  const prf = readPrfExtensionResults(pkCred);
  let prfOutput = toUint8Array(prf?.results?.first);

  if (!prfOutput) {
    if (!prf?.enabled) {
      throw new PrfUnsupportedError();
    }
    // Some browsers report prf.enabled=true on create() and evaluate on get().
    const evalResult = await evaluatePrfAssertion(credentialId);
    prfOutput = evalResult.prfOutput;
  }

  try {
    const derived = await deriveKeypairFromPrfSecret(prfOutput);
    const identity: PasskeyPQIdentity = {
      mode: "passkey-prf",
      version: "pq1",
      algorithm: "ml-dsa-65+ed25519",
      publicKey: derived.publicKey,
      fullPublicKey: derived.fullPublicKey,
      credentialId,
      createdAt: Date.now(),
    };
    saveStoredIdentity(identity);
    return identity;
  } finally {
    prfOutput.fill(0);
  }
};

/**
 * Unlocks an existing discoverable WebAuthn passkey (e.g. on a second synced
 * device or after browser site data is cleared) and restores its public
 * metadata without storing any private seeds.
 */
export const unlockPasskeyIdentity = async (
  credentialId?: string,
): Promise<PasskeyPQIdentity> => {
  const { credentialId: resolvedCredId, prfOutput } =
    await evaluatePrfAssertion(credentialId);
  try {
    const derived = await deriveKeypairFromPrfSecret(prfOutput);
    const identity: PasskeyPQIdentity = {
      mode: "passkey-prf",
      version: "pq1",
      algorithm: "ml-dsa-65+ed25519",
      publicKey: derived.publicKey,
      fullPublicKey: derived.fullPublicKey,
      credentialId: resolvedCredId,
      createdAt: Date.now(),
    };
    saveStoredIdentity(identity);
    return identity;
  } finally {
    prfOutput.fill(0);
  }
};

/**
 * Resolves a temporary full signing keypair for the active identity.
 * For passkey identities, prompts biometric/hardware unlock and verifies that
 * the derived key matches the expected public key.
 */
export const resolveSigningKeypair = async (
  identity: ActiveIdentity,
): Promise<StoredPQKeypair> => {
  if (!isPasskeyIdentity(identity)) {
    return identity;
  }
  const { prfOutput } = await evaluatePrfAssertion(identity.credentialId);
  try {
    const derived = await deriveKeypairFromPrfSecret(prfOutput);
    if (derived.publicKey !== identity.publicKey) {
      throw new Error(
        "The selected passkey belongs to a different NoAuth identity.",
      );
    }
    return derived;
  } finally {
    prfOutput.fill(0);
  }
};

// =============================================================================
// Browser Storage (public-only for Passkey mode, local fallback for non-PRF)
// =============================================================================

export const loadStoredIdentity = (): ActiveIdentity | null => {
  try {
    // Purge legacy pre-PRF plaintext keys automatically on load.
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    if (
      parsed.mode === "passkey-prf" &&
      parsed.version === "pq1" &&
      typeof parsed.publicKey === "string" &&
      parsed.publicKey.length === 43 &&
      typeof parsed.fullPublicKey === "string" &&
      parsed.fullPublicKey.startsWith("pq1:") &&
      typeof parsed.credentialId === "string" &&
      parsed.credentialId.length > 0
    ) {
      return {
        mode: "passkey-prf",
        version: "pq1",
        algorithm: "ml-dsa-65+ed25519",
        publicKey: parsed.publicKey,
        fullPublicKey: parsed.fullPublicKey,
        credentialId: parsed.credentialId,
        createdAt:
          typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      };
    }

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
      return {
        mode: "local",
        version: "pq1",
        algorithm: "ml-dsa-65+ed25519",
        publicKey: parsed.publicKey,
        fullPublicKey: parsed.fullPublicKey,
        ed25519PublicKey: parsed.ed25519PublicKey,
        ed25519PrivateSeed: parsed.ed25519PrivateSeed,
        mlDsa65Seed: parsed.mlDsa65Seed,
        mlDsa65PublicKey: parsed.mlDsa65PublicKey,
        createdAt:
          typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
};

export const saveStoredIdentity = (identity: ActiveIdentity): void => {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    if (isPasskeyIdentity(identity)) {
      // Strictly persist public metadata only — never write private seeds.
      const publicOnly: PasskeyPQIdentity = {
        mode: "passkey-prf",
        version: "pq1",
        algorithm: "ml-dsa-65+ed25519",
        publicKey: identity.publicKey,
        fullPublicKey: identity.fullPublicKey,
        credentialId: identity.credentialId,
        createdAt: identity.createdAt,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(publicOnly));
    } else {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...identity, mode: "local" }),
      );
    }
  } catch {
    // ignore storage errors
  }
};

export const clearStoredIdentity = (): void => {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export const loadStoredKeypair = (): StoredPQKeypair | null => {
  const stored = loadStoredIdentity();
  return stored && !isPasskeyIdentity(stored) ? stored : null;
};

export const saveStoredKeypair = (kp: StoredPQKeypair): void => {
  saveStoredIdentity({ ...kp, mode: "local" });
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
    mode: "local",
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

// ML-DSA-65 key derivation cache — used ONLY for browser-local keypairs,
// never for ephemeral passkey-derived keys.
let cachedPqSeedB64 = "";
let cachedPqKeys: ReturnType<typeof ml_dsa65.keygen> | null = null;

const getLocalPqKeys = (
  seedB64: string,
): ReturnType<typeof ml_dsa65.keygen> => {
  if (cachedPqKeys && cachedPqSeedB64 === seedB64) return cachedPqKeys;
  cachedPqKeys = ml_dsa65.keygen(base64UrlDecode(seedB64));
  cachedPqSeedB64 = seedB64;
  return cachedPqKeys;
};

const signWithKeypairInternal = async (
  kp: StoredPQKeypair,
  message: string,
  allowCache: boolean,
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
  let pqSigBytes: Uint8Array;
  if (allowCache) {
    const pqKeys = getLocalPqKeys(kp.mlDsa65Seed);
    pqSigBytes = ml_dsa65.sign(msgBytes, pqKeys.secretKey);
  } else {
    const pqSeedBytes = base64UrlDecode(kp.mlDsa65Seed);
    const pqKeys = ml_dsa65.keygen(pqSeedBytes);
    try {
      pqSigBytes = ml_dsa65.sign(msgBytes, pqKeys.secretKey);
    } finally {
      pqSeedBytes.fill(0);
      pqKeys.secretKey.fill(0);
    }
  }
  const pqSigB64 = base64UrlEncode(pqSigBytes);

  return `pq1:${edSigB64}.${pqSigB64}`;
};

/**
 * Produces a Post-Quantum Hybrid signature (`pq1:<ed25519_sig>.<mldsa65_sig>`)
 * from a concrete keypair.
 */
export const signMessageWithKeypair = async (
  kp: StoredPQKeypair,
  message: string,
): Promise<string> => signWithKeypairInternal(kp, message, true);

/**
 * Produces a Post-Quantum Hybrid signature for the active identity.
 * For passkey-backed identities, triggers biometric/hardware PRF derivation
 * on demand and immediately zeroes all ephemeral secret key material.
 */
export const signMessageWithIdentity = async (
  identity: ActiveIdentity,
  message: string,
): Promise<string> => {
  if (!isPasskeyIdentity(identity)) {
    return signWithKeypairInternal(identity, message, true);
  }
  const ephemeral = await resolveSigningKeypair(identity);
  return signWithKeypairInternal(ephemeral, message, false);
};
