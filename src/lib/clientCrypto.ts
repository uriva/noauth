const STORAGE_KEY = "noauth-keypair-v1";

export interface StoredKeypair {
  /** 43-char base64url raw Ed25519 public key (JWK `x`) */
  publicKey: string;
  /** 43-char base64url Ed25519 private seed (JWK `d`) */
  privateSeed: string;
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

export const formatBioTag = (publicKey: string): string =>
  `noauth:${publicKey}`;

export const formatSecretBackup = (kp: StoredKeypair): string =>
  `noauth_sk:${kp.privateSeed}.${kp.publicKey}`;

export const generateEd25519Keypair = async (): Promise<StoredKeypair> => {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;

  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (!jwk.d || !jwk.x) {
    throw new Error("Your browser failed to export Ed25519 JWK parameters.");
  }

  return {
    publicKey: jwk.x,
    privateSeed: jwk.d,
    createdAt: Date.now(),
  };
};

export const loadStoredKeypair = (): StoredKeypair | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredKeypair>;
    if (
      typeof parsed.publicKey === "string" &&
      parsed.publicKey.length === 43 &&
      typeof parsed.privateSeed === "string" &&
      parsed.privateSeed.length === 43
    ) {
      return {
        publicKey: parsed.publicKey,
        privateSeed: parsed.privateSeed,
        createdAt:
          typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
};

export const saveStoredKeypair = (kp: StoredKeypair): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(kp));
  } catch {
    // ignore storage errors
  }
};

export const loadOrCreateKeypair = async (): Promise<StoredKeypair> => {
  const existing = loadStoredKeypair();
  if (existing) return existing;
  const fresh = await generateEd25519Keypair();
  saveStoredKeypair(fresh);
  return fresh;
};

export const importSecretBackup = async (
  raw: string,
): Promise<StoredKeypair> => {
  const cleaned = raw.trim().replace(/^noauth_sk:/i, "");
  const parts = cleaned.split(".");
  if (parts.length !== 2 || parts[0].length !== 43 || parts[1].length !== 43) {
    throw new Error(
      "Invalid secret backup format. Expected noauth_sk:<seed>.<publicKey>.",
    );
  }
  const [privateSeed, publicKey] = parts;

  // Validate by importing into Web Crypto and running a test sign
  const privKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      d: privateSeed,
      x: publicKey,
      ext: true,
    },
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  await crypto.subtle.sign(
    { name: "Ed25519" },
    privKey,
    new TextEncoder().encode("noauth:self-test"),
  );

  const kp: StoredKeypair = {
    publicKey,
    privateSeed,
    createdAt: Date.now(),
  };
  saveStoredKeypair(kp);
  return kp;
};

export const signMessageWithKeypair = async (
  kp: StoredKeypair,
  message: string,
): Promise<string> => {
  const privKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      d: kp.privateSeed,
      x: kp.publicKey,
    },
    { name: "Ed25519" },
    false,
    ["sign"],
  );

  const sigBuf = await crypto.subtle.sign(
    { name: "Ed25519" },
    privKey,
    new TextEncoder().encode(message),
  );
  return base64UrlEncode(new Uint8Array(sigBuf));
};
