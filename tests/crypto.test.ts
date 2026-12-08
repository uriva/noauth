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
  base32Decode,
  base32Encode,
  computeTotpForStep,
  decryptVaultSecret,
  encryptVaultSecret,
  verifyTotpCode,
} from "../worker/lib/totp";
import {
  buildTransferUrl,
  extractImportSecretFromHash,
  formatSecretBackup,
  generatePQKeypair,
  parseSecretBackup,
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

describe("Post-Quantum Hybrid (ML-DSA-65 + Ed25519) & TOTP crypto", () => {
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

  it("verifies RFC 6238 TOTP codes with replay protection and AES-256-GCM vault roundtrip", async () => {
    const rawSecret = new Uint8Array(new ArrayBuffer(20));
    crypto.getRandomValues(rawSecret);
    const secretBase32 = base32Encode(rawSecret);
    expect(base32Decode(secretBase32)?.byteLength).toBe(20);

    const nowMs = 1_765_000_000_000;
    const step = Math.floor(nowMs / 1000 / 30);
    const code = await computeTotpForStep(rawSecret, step);
    expect(code).toMatch(/^\d{6}$/);

    const ok = await verifyTotpCode({ secretBase32, code, nowMs });
    expect(ok).toEqual({ valid: true, step });

    // Replay of same step is rejected
    const replay = await verifyTotpCode({
      secretBase32,
      code,
      nowMs,
      lastUsedStep: step,
    });
    expect(replay).toEqual({ valid: false });

    // AES-256-GCM encrypt/decrypt roundtrip
    const encrypted = await encryptVaultSecret(
      "noauth_pq_sk:secret",
      "master-vault-key-256bit",
      "backup:abc",
    );
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(
      await decryptVaultSecret(encrypted, "master-vault-key-256bit", "backup:abc"),
    ).toBe("noauth_pq_sk:secret");
    expect(
      await decryptVaultSecret(encrypted, "wrong-key", "backup:abc"),
    ).toBeNull();
  });

  it("roundtrips QR device transfer URLs through URL fragment without losing key identity", async () => {
    const kp = await generatePQKeypair();
    const url = buildTransferUrl("https://noauth.uriv.me/", kp);
    const parsedUrl = new URL(url);
    expect(parsedUrl.origin).toBe("https://noauth.uriv.me");
    expect(parsedUrl.pathname).toBe("/");
    expect(parsedUrl.search).toBe("");
    expect(parsedUrl.hash.startsWith("#import=")).toBe(true);

    const extracted = extractImportSecretFromHash(parsedUrl.hash);
    expect(extracted).toBe(formatSecretBackup(kp));

    const restored = await parseSecretBackup(extracted!);
    expect(restored.publicKey).toBe(kp.publicKey);
    expect(restored.fullPublicKey).toBe(kp.fullPublicKey);
    expect(restored.ed25519PrivateSeed).toBe(kp.ed25519PrivateSeed);
    expect(restored.mlDsa65Seed).toBe(kp.mlDsa65Seed);

    expect(extractImportSecretFromHash("#developers")).toBeNull();
    expect(extractImportSecretFromHash("")).toBeNull();
  });
});
