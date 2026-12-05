import { describe, expect, it } from "vitest";
import {
  base64UrlEncode,
  extractPublicKeysFromText,
  formatBioTag,
  isValidEd25519PublicKey,
  normalizePublicKeyInput,
  stripNoAuthTagFromBio,
  textContainsPublicKey,
  verifyEd25519Signature,
} from "../worker/lib/crypto";

const makeTestKeypair = async () => {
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

describe("Ed25519 & bio tag crypto helpers", () => {
  it("validates generated Ed25519 keys and normalizes prefixed forms", async () => {
    const { publicKey } = await makeTestKeypair();
    expect(publicKey).toHaveLength(43);
    expect(await isValidEd25519PublicKey(publicKey)).toBe(true);
    expect(normalizePublicKeyInput(`noauth:${publicKey}`)).toBe(publicKey);
    expect(normalizePublicKeyInput(`noauth:ed25519:${publicKey}`)).toBe(
      publicKey,
    );
    expect(
      normalizePublicKeyInput(`https://noauth.uriv.me/k/${publicKey}`),
    ).toBe(publicKey);
    expect(normalizePublicKeyInput("not-a-valid-key")).toBeNull();
  });

  it("extracts public keys from bios in all supported formats", async () => {
    const { publicKey } = await makeTestKeypair();
    const bio1 = `Building cool stuff · ${formatBioTag(publicKey)} · Tel Aviv`;
    expect(extractPublicKeysFromText(bio1)).toEqual([publicKey]);
    expect(textContainsPublicKey(bio1, publicKey)).toBe(true);

    const bio2 = `Founder\nNOAUTH:ed25519:${publicKey}`;
    expect(extractPublicKeysFromText(bio2)).toEqual([publicKey]);

    const bio3 = `Verify me: https://noauth.uriv.me#${publicKey}`;
    expect(extractPublicKeysFromText(bio3)).toEqual([publicKey]);
  });

  it("strips noauth tags cleanly from display bios", async () => {
    const { publicKey } = await makeTestKeypair();
    expect(
      stripNoAuthTagFromBio(`Builder in TLV · noauth:${publicKey}`),
    ).toBe("Builder in TLV");
    expect(stripNoAuthTagFromBio(`noauth:${publicKey}`)).toBeNull();
  });

  it("verifies valid Ed25519 signatures and rejects tampered messages/keys", async () => {
    const kp1 = await makeTestKeypair();
    const kp2 = await makeTestKeypair();
    const message = "Sign in to crush.uriv.me\nnonce: 123456";
    const signature = await kp1.sign(message);

    expect(
      await verifyEd25519Signature({
        publicKey: kp1.publicKey,
        message,
        signature,
      }),
    ).toBe(true);

    expect(
      await verifyEd25519Signature({
        publicKey: kp1.publicKey,
        message: message + "!",
        signature,
      }),
    ).toBe(false);

    expect(
      await verifyEd25519Signature({
        publicKey: kp2.publicKey,
        message,
        signature,
      }),
    ).toBe(false);
  });
});
