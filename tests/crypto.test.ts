import { describe, expect, it } from "vitest";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import {
  base64UrlEncode,
  computeHybridKeyId,
  extractBioKeysFromText,
  extractPublicKeysFromText,
  formatBioTag,
  isValidEd25519PublicKey,
  normalizePublicKeyInput,
  stripNoAuthTagFromBio,
  textContainsPublicKey,
  verifyEd25519Signature,
  verifyHybridSignature,
} from "../worker/lib/crypto";
import {
  buildEncryptedTransferUrl,
  createPasskeyIdentity,
  decryptSecretBackup,
  deriveKeypairFromPrfSecret,
  encryptSecretBackup,
  extractImportPayloadFromHash,
  formatSecretBackup,
  generatePQKeypair,
  generateTransferPassphrase,
  isEncryptedSecretBackup,
  isPasskeyIdentity,
  loadStoredIdentity,
  parseSecretBackup,
  PrfUnsupportedError,
  resolveSigningKeypair,
  signMessageWithIdentity,
  unlockPasskeyIdentity,
} from "../src/lib/clientCrypto";

const makeHybridKeypair = async () => {
  const edKp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const edRawPub = new Uint8Array(
    await crypto.subtle.exportKey("raw", edKp.publicKey),
  );
  const edJwk = await crypto.subtle.exportKey("jwk", edKp.privateKey);
  const pqSeed = new Uint8Array(32);
  crypto.getRandomValues(pqSeed);
  const pqKeys = ml_dsa65.keygen(pqSeed);

  const keyId = await computeHybridKeyId(edRawPub, pqKeys.publicKey);
  const fullPublicKey = `pq1:${base64UrlEncode(edRawPub)}.${base64UrlEncode(pqKeys.publicKey)}`;
  const secretBackup = `noauth_pq_sk:${edJwk.d}.${edJwk.x}.${base64UrlEncode(pqSeed)}`;

  const sign = async (message: string) => {
    const msgBytes = new TextEncoder().encode(message);
    const edSig = new Uint8Array(
      await crypto.subtle.sign({ name: "Ed25519" }, edKp.privateKey, msgBytes),
    );
    const pqSig = ml_dsa65.sign(msgBytes, pqKeys.secretKey);
    return `pq1:${base64UrlEncode(edSig)}.${base64UrlEncode(pqSig)}`;
  };

  return { keyId, fullPublicKey, secretBackup, sign };
};

const makeLegacyEd25519Keypair = async () => {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const rawPub = new Uint8Array(
    await crypto.subtle.exportKey("raw", kp.publicKey),
  );
  const publicKey = base64UrlEncode(rawPub);
  const sign = async (message: string) => {
    const sig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "Ed25519" },
        kp.privateKey,
        new TextEncoder().encode(message),
      ),
    );
    return base64UrlEncode(sig);
  };
  return { publicKey, sign };
};

describe("Post-Quantum Hybrid (ML-DSA-65 + Ed25519) & Local Encrypted Transfer crypto", () => {
  it("extracts pq1 and legacy bio tags and strips them cleanly", async () => {
    const pq = await makeHybridKeypair();
    const bioTag = formatBioTag(pq.keyId, "ml-dsa-65+ed25519");
    expect(bioTag).toBe(`noauth:pq1:${pq.keyId}`);
    expect(bioTag.length).toBe(54);

    const bio = `Founder in Tel Aviv · ${bioTag}`;
    expect(extractBioKeysFromText(bio)).toEqual([
      { publicKey: pq.keyId, algorithm: "ml-dsa-65+ed25519" },
    ]);
    expect(extractPublicKeysFromText(bio)).toEqual([pq.keyId]);
    expect(textContainsPublicKey(bio, pq.keyId)).toBe(true);
    expect(normalizePublicKeyInput(bioTag)).toBe(pq.keyId);
    expect(stripNoAuthTagFromBio(bio)).toBe("Founder in Tel Aviv");
  });

  it("verifies hybrid ML-DSA-65 + Ed25519 signatures and rejects tampering in either component", async () => {
    const pq1 = await makeHybridKeypair();
    const pq2 = await makeHybridKeypair();
    const message = "Sign in to crush.uriv.me\nnonce: quantum-safe-1";
    const sig = await pq1.sign(message);

    expect(
      await verifyHybridSignature({
        publicKeyId: pq1.keyId,
        fullPublicKey: pq1.fullPublicKey,
        message,
        signature: sig,
      }),
    ).toBe(true);

    // Tampered message -> false
    expect(
      await verifyHybridSignature({
        publicKeyId: pq1.keyId,
        fullPublicKey: pq1.fullPublicKey,
        message: message + "!",
        signature: sig,
      }),
    ).toBe(false);

    // Tampered Ed25519 half only (keep valid ML-DSA-65 half) -> false
    const sig2 = await pq2.sign(message);
    const [, pq1Half] = sig.slice(4).split(".");
    const [ed2Half] = sig2.slice(4).split(".");
    expect(
      await verifyHybridSignature({
        publicKeyId: pq1.keyId,
        fullPublicKey: pq1.fullPublicKey,
        message,
        signature: `pq1:${ed2Half}.${pq1Half}`,
      }),
    ).toBe(false);

    // Wrong keyId -> false
    expect(
      await verifyHybridSignature({
        publicKeyId: pq2.keyId,
        fullPublicKey: pq1.fullPublicKey,
        message,
        signature: sig,
      }),
    ).toBe(false);
  });

  it("preserves legacy Ed25519 verification backwards compatibility", async () => {
    const kp = await makeLegacyEd25519Keypair();
    expect(await isValidEd25519PublicKey(kp.publicKey)).toBe(true);
    const sig = await kp.sign("hello");
    expect(
      await verifyEd25519Signature({
        publicKey: kp.publicKey,
        message: "hello",
        signature: sig,
      }),
    ).toBe(true);
  });

  it("encrypts and decrypts local QR device transfer URLs with PBKDF2-SHA-256 + AES-256-GCM", async () => {
    const kp = await generatePQKeypair();
    const passphrase = generateTransferPassphrase();
    expect(passphrase).toMatch(/^[2-9a-km-z]{4}-[2-9a-km-z]{4}-[2-9a-km-z]{4}$/);

    const url = await buildEncryptedTransferUrl(
      "https://noauth.uriv.me/",
      kp,
      passphrase,
    );
    const parsedUrl = new URL(url);
    expect(parsedUrl.origin).toBe("https://noauth.uriv.me");
    expect(parsedUrl.pathname).toBe("/");
    expect(parsedUrl.search).toBe("");
    expect(parsedUrl.hash.startsWith("#import=")).toBe(true);
    // Plaintext secret key never appears in the URL
    expect(url).not.toContain(kp.ed25519PrivateSeed);
    expect(url).not.toContain(kp.mlDsa65Seed);
    expect(url).not.toContain("noauth_pq_sk:");

    const extracted = extractImportPayloadFromHash(parsedUrl.hash);
    expect(extracted).not.toBeNull();
    expect(isEncryptedSecretBackup(extracted!)).toBe(true);

    // Wrong passphrase fails
    await expect(
      decryptSecretBackup(extracted!, "wrong-passphrase"),
    ).rejects.toThrow();

    // Tampered ciphertext fails
    const tampered =
      extracted!.slice(0, -2) + (extracted!.endsWith("A") ? "B" : "A");
    await expect(
      decryptSecretBackup(tampered, passphrase),
    ).rejects.toThrow();

    // Correct passphrase decrypts cleanly and preserves full PQ identity
    const restored = await decryptSecretBackup(extracted!, passphrase);
    expect(restored.publicKey).toBe(kp.publicKey);
    expect(restored.fullPublicKey).toBe(kp.fullPublicKey);
    expect(restored.ed25519PrivateSeed).toBe(kp.ed25519PrivateSeed);
    expect(restored.mlDsa65Seed).toBe(kp.mlDsa65Seed);

    // Reject short passphrases
    await expect(encryptSecretBackup(kp, "short")).rejects.toThrow();

    // Raw manual backup still parses cleanly
    const rawRestored = await parseSecretBackup(formatSecretBackup(kp));
    expect(rawRestored.publicKey).toBe(kp.publicKey);

    expect(extractImportPayloadFromHash("#developers")).toBeNull();
    expect(extractImportPayloadFromHash("")).toBeNull();
  });

  it("deterministically derives ML-DSA-65 + Ed25519 keypairs from WebAuthn PRF secrets and verifies signatures", async () => {
    const prfSecretA = new Uint8Array(32).fill(0x42);
    const prfSecretB = new Uint8Array(32).fill(0x43);

    const kp1 = await deriveKeypairFromPrfSecret(prfSecretA);
    const kp2 = await deriveKeypairFromPrfSecret(prfSecretA);
    const kpOther = await deriveKeypairFromPrfSecret(prfSecretB);

    expect(kp1.publicKey).toBe(kp2.publicKey);
    expect(kp1.fullPublicKey).toBe(kp2.fullPublicKey);
    expect(kp1.ed25519PublicKey).toBe(kp2.ed25519PublicKey);
    expect(kp1.ed25519PrivateSeed).toBe(kp2.ed25519PrivateSeed);
    expect(kp1.mlDsa65Seed).toBe(kp2.mlDsa65Seed);
    expect(kp1.publicKey).not.toBe(kpOther.publicKey);

    const message = "Verify PRF-derived hybrid PQ signature";
    const sig = await signMessageWithIdentity(kp1, message);
    expect(
      await verifyHybridSignature({
        publicKeyId: kp1.publicKey,
        fullPublicKey: kp1.fullPublicKey,
        message,
        signature: sig,
      }),
    ).toBe(true);
  });

  it("stores zero private seeds in localStorage for WebAuthn PRF passkeys and handles create/get/unlock/errors", async () => {
    const origWindow = globalThis.window;
    const origNavigator = globalThis.navigator;

    const storageMap = new Map<string, string>();
    const mockLocalStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    };

    const credRawId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    let activePrfSecret = new Uint8Array(32).fill(0x99);
    let createMode: "eval" | "enabled-only" | "unsupported" = "eval";

    const mockCredentials = {
      create: async () => ({
        type: "public-key",
        rawId: credRawId,
        getClientExtensionResults: () => {
          if (createMode === "eval") {
            return {
              prf: {
                enabled: true,
                results: { first: activePrfSecret.slice().buffer },
              },
            };
          }
          if (createMode === "enabled-only") {
            return { prf: { enabled: true } };
          }
          return { prf: { enabled: false } };
        },
      }),
      get: async () => ({
        type: "public-key",
        rawId: credRawId,
        getClientExtensionResults: () => ({
          prf: {
            results: { first: activePrfSecret.slice().buffer },
          },
        }),
      }),
    };

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        isSecureContext: true,
        PublicKeyCredential: function PublicKeyCredential() {},
        localStorage: mockLocalStorage,
      },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        credentials: mockCredentials,
      },
    });

    try {
      // 0. Legacy pre-PRF plaintext key is automatically purged on load
      storageMap.set("noauth-pq-keypair-v2", '{"legacy":"secret"}');
      expect(loadStoredIdentity()).toBeNull();
      expect(storageMap.has("noauth-pq-keypair-v2")).toBe(false);

      // 1. Direct create() with prf.results.first stores public-only metadata
      createMode = "eval";
      const created = await createPasskeyIdentity();
      expect(isPasskeyIdentity(created)).toBe(true);

      const rawStored = storageMap.get("noauth-identity-v3");
      expect(rawStored).toBeDefined();
      expect(rawStored).not.toContain("ed25519PrivateSeed");
      expect(rawStored).not.toContain("mlDsa65Seed");

      const loaded = loadStoredIdentity();
      expect(loaded).not.toBeNull();
      expect(isPasskeyIdentity(loaded)).toBe(true);
      expect(loaded?.publicKey).toBe(created.publicKey);

      // 2. Signing via passkey verifies against worker hybrid verifier
      const challenge = "Sign in to crush.uriv.me\nnonce: prf-test";
      const sig = await signMessageWithIdentity(created, challenge);
      expect(
        await verifyHybridSignature({
          publicKeyId: created.publicKey,
          fullPublicKey: created.fullPublicKey,
          message: challenge,
          signature: sig,
        }),
      ).toBe(true);

      // 3. Clearing localStorage (e.g. Safari 7-day eviction) and unlocking recovers exact same publicKey
      storageMap.clear();
      expect(loadStoredIdentity()).toBeNull();
      const unlocked = await unlockPasskeyIdentity();
      expect(unlocked.publicKey).toBe(created.publicKey);
      expect(unlocked.fullPublicKey).toBe(created.fullPublicKey);

      // 4. Two-step create() where prf.enabled=true requires follow-up get()
      createMode = "enabled-only";
      const createdTwoStep = await createPasskeyIdentity();
      expect(createdTwoStep.publicKey).toBe(created.publicKey);

      // 5. Unsupported PRF throws PrfUnsupportedError
      createMode = "unsupported";
      await expect(createPasskeyIdentity()).rejects.toBeInstanceOf(
        PrfUnsupportedError,
      );

      // 6. Mismatched passkey during signing/unlock is rejected
      activePrfSecret = new Uint8Array(32).fill(0xaa);
      await expect(resolveSigningKeypair(created)).rejects.toThrow(
        /different NoAuth identity/i,
      );
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: origWindow,
      });
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: origNavigator,
      });
    }
  });
});
