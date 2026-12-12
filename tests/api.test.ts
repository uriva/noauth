import { describe, expect, it } from "vitest";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { createApp } from "../worker/index";
import {
  base64UrlEncode,
  computeHybridKeyId,
  formatBioTag,
} from "../worker/lib/crypto";
import { buildProxyUrl } from "../worker/lib/proxyFetch";
import { base32Encode, computeTotpForStep } from "../worker/lib/totp";
import { validateFacebook, validateLinkedIn } from "../worker/lib/validators";
import type {
  ApiKeyRow,
  AuthenticatorVaultRow,
  ChatVerificationRow,
  Env,
  IdentityRow,
} from "../worker/types";

function createMockD1(): D1Database {
  const identities = new Map<string, IdentityRow>();
  const apiKeys = new Map<string, ApiKeyRow>();
  const vaults = new Map<string, AuthenticatorVaultRow>();
  const chatChecks = new Map<string, ChatVerificationRow>();

  const makeStatement = (sql: string, args: unknown[] = []) => ({
    bind(...nextArgs: unknown[]) {
      return makeStatement(sql, nextArgs);
    },
    async first<T>() {
      const normalized = sql.replace(/\s+/g, " ").trim();
      if (
        normalized.startsWith(
          "SELECT * FROM identities WHERE platform = ? AND handle = ?",
        )
      ) {
        const [platform, handle] = args as [string, string];
        return (identities.get(`${platform}:${handle}`) ?? null) as T;
      }
      if (
        normalized.startsWith(
          "SELECT public_key FROM identities WHERE platform = ? AND handle = ?",
        )
      ) {
        const [platform, handle] = args as [string, string];
        const row = identities.get(`${platform}:${handle}`);
        return (row ? { public_key: row.public_key } : null) as T;
      }
      if (
        normalized.startsWith(
          "SELECT * FROM authenticator_vaults WHERE public_key = ?",
        )
      ) {
        const [pk] = args as [string];
        return (vaults.get(pk) ?? null) as T;
      }
      if (
        normalized.startsWith(
          "SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL",
        )
      ) {
        const [hash] = args as [string];
        for (const row of apiKeys.values()) {
          if (row.key_hash === hash && row.revoked_at === null) return row as T;
        }
        return null as T;
      }
      if (
        normalized.startsWith("SELECT * FROM chat_verifications WHERE id = ?")
      ) {
        const [id] = args as [string];
        return (chatChecks.get(id) ?? null) as T;
      }
      if (
        normalized.startsWith(
          "SELECT id FROM chat_verifications WHERE short_code = ?",
        )
      ) {
        const [code, now] = args as [string, number];
        for (const row of chatChecks.values()) {
          if (
            row.short_code === code &&
            row.mode === "request" &&
            row.status === "pending" &&
            row.expires_at > now
          ) {
            return { id: row.id } as T;
          }
        }
        return null as T;
      }
      if (
        normalized.startsWith(
          "SELECT id, expires_at FROM chat_verifications WHERE short_code = ?",
        )
      ) {
        const [code] = args as [string];
        const matches = Array.from(chatChecks.values())
          .filter(
            (r) =>
              r.short_code === code &&
              r.mode === "request" &&
              r.status === "pending",
          )
          .sort((a, b) => b.created_at - a.created_at);
        const top = matches[0];
        return (top ? { id: top.id, expires_at: top.expires_at } : null) as T;
      }
      throw new Error(`Unhandled first() SQL: ${normalized}`);
    },
    async all<T>() {
      const normalized = sql.replace(/\s+/g, " ").trim();
      if (
        normalized.startsWith("SELECT * FROM identities WHERE public_key = ?")
      ) {
        const [pk] = args as [string];
        const results = Array.from(identities.values())
          .filter((r) => r.public_key === pk)
          .sort((a, b) => a.verified_at - b.verified_at);
        return { results: results as T[], success: true, meta: {} };
      }
      throw new Error(`Unhandled all() SQL: ${normalized}`);
    },
    async run() {
      const normalized = sql.replace(/\s+/g, " ").trim();
      if (normalized.startsWith("INSERT INTO api_keys")) {
        const [id, email, appName, prefix, keyHash, createdAt] = args as [
          string,
          string,
          string | null,
          string,
          string,
          number,
        ];
        apiKeys.set(id, {
          id,
          email,
          app_name: appName,
          key_prefix: prefix,
          key_hash: keyHash,
          created_at: createdAt,
          last_used_at: null,
          request_count: 0,
          revoked_at: null,
        });
        return { success: true, meta: { changes: 1 } };
      }
      if (normalized.startsWith("UPDATE api_keys SET last_used_at = ?")) {
        const [now, id] = args as [number, string];
        const row = apiKeys.get(id);
        if (row) {
          row.last_used_at = now;
          row.request_count += 1;
        }
        return { success: true, meta: { changes: row ? 1 : 0 } };
      }
      if (normalized.startsWith("INSERT INTO identities")) {
        const [
          platform,
          handle,
          publicKey,
          algorithm,
          fullPublicKey,
          source,
          sourceRef,
          verifiedAt,
          lastCheckedAt,
        ] = args as [
          IdentityRow["platform"],
          string,
          string,
          IdentityRow["algorithm"],
          string | null,
          IdentityRow["source"],
          string | null,
          number,
          number,
        ];
        const key = `${platform}:${handle}`;
        const prev = identities.get(key);
        identities.set(key, {
          platform,
          handle,
          public_key: publicKey,
          algorithm,
          full_public_key: fullPublicKey ?? prev?.full_public_key ?? null,
          source,
          source_ref: sourceRef ?? prev?.source_ref ?? null,
          verified_at:
            prev && prev.public_key === publicKey ? prev.verified_at : verifiedAt,
          last_checked_at: lastCheckedAt,
        });
        return { success: true, meta: { changes: 1 } };
      }
      if (normalized.startsWith("INSERT INTO authenticator_vaults")) {
        const [
          publicKey,
          fullPublicKey,
          totpSecretEnc,
          secretBackupEnc,
          lastUsedStep,
          createdAt,
          updatedAt,
        ] = args as [string, string, string, string, number, number, number];
        vaults.set(publicKey, {
          public_key: publicKey,
          algorithm: "ml-dsa-65+ed25519",
          full_public_key: fullPublicKey,
          totp_secret_enc: totpSecretEnc,
          secret_backup_enc: secretBackupEnc,
          last_used_step: lastUsedStep,
          failed_attempts: 0,
          locked_until: null,
          created_at: createdAt,
          updated_at: updatedAt,
        });
        return { success: true, meta: { changes: 1 } };
      }
      if (
        normalized.startsWith(
          "UPDATE authenticator_vaults SET failed_attempts = ?",
        )
      ) {
        const [failed, lockedUntil, updatedAt, pk] = args as [
          number,
          number | null,
          number,
          string,
        ];
        const v = vaults.get(pk);
        if (v) {
          v.failed_attempts = failed;
          v.locked_until = lockedUntil;
          v.updated_at = updatedAt;
        }
        return { success: true, meta: { changes: v ? 1 : 0 } };
      }
      if (
        normalized.startsWith(
          "UPDATE authenticator_vaults SET last_used_step = ?",
        )
      ) {
        const [step, updatedAt, pk] = args as [number, number, string];
        const v = vaults.get(pk);
        if (v) {
          v.last_used_step = step;
          v.failed_attempts = 0;
          v.locked_until = null;
          v.updated_at = updatedAt;
        }
        return { success: true, meta: { changes: v ? 1 : 0 } };
      }
      if (
        normalized.startsWith(
          "DELETE FROM identities WHERE platform = ? AND handle = ? AND public_key = ?",
        )
      ) {
        const [platform, handle, pk] = args as [string, string, string];
        const key = `${platform}:${handle}`;
        const prev = identities.get(key);
        if (prev && prev.public_key === pk) {
          identities.delete(key);
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }
      if (
        normalized.startsWith(
          "DELETE FROM identities WHERE platform = ? AND handle = ?",
        )
      ) {
        const [platform, handle] = args as [string, string];
        const existed = identities.delete(`${platform}:${handle}`);
        return { success: true, meta: { changes: existed ? 1 : 0 } };
      }
      if (normalized.startsWith("INSERT INTO chat_verifications")) {
        if (normalized.includes("'request', 'pending'")) {
          const [
            id,
            shortCode,
            expectedPlatform,
            expectedHandle,
            expectedPublicKey,
            context,
            challenge,
            createdAt,
            expiresAt,
          ] = args as [
            string,
            string | null,
            ChatVerificationRow["expected_platform"],
            string | null,
            string | null,
            string | null,
            string,
            number,
            number,
          ];
          chatChecks.set(id, {
            id,
            mode: "request",
            status: "pending",
            short_code: shortCode,
            expected_platform: expectedPlatform,
            expected_handle: expectedHandle,
            expected_public_key: expectedPublicKey,
            context,
            challenge,
            verified_public_key: null,
            verified_algorithm: null,
            verified_platform: null,
            verified_handle: null,
            verified_profiles_json: null,
            signature: null,
            created_at: createdAt,
            expires_at: expiresAt,
            verified_at: null,
          });
          return { success: true, meta: { changes: 1 } };
        }
        const [
          id,
          expectedPlatform,
          expectedHandle,
          context,
          challenge,
          verifiedPublicKey,
          verifiedAlgorithm,
          verifiedPlatform,
          verifiedHandle,
          verifiedProfilesJson,
          signature,
          createdAt,
          expiresAt,
          verifiedAt,
        ] = args as [
          string,
          ChatVerificationRow["expected_platform"],
          string,
          string | null,
          string,
          string,
          ChatVerificationRow["verified_algorithm"],
          ChatVerificationRow["verified_platform"],
          string,
          string,
          string,
          number,
          number,
          number,
        ];
        chatChecks.set(id, {
          id,
          mode: "proof",
          status: "verified",
          expected_platform: expectedPlatform,
          expected_handle: expectedHandle,
          context,
          challenge,
          verified_public_key: verifiedPublicKey,
          verified_algorithm: verifiedAlgorithm,
          verified_platform: verifiedPlatform,
          verified_handle: verifiedHandle,
          verified_profiles_json: verifiedProfilesJson,
          signature,
          created_at: createdAt,
          expires_at: expiresAt,
          verified_at: verifiedAt,
        });
        return { success: true, meta: { changes: 1 } };
      }
      if (normalized.startsWith("UPDATE chat_verifications SET status = 'verified'")) {
        const [
          verifiedPublicKey,
          verifiedAlgorithm,
          verifiedPlatform,
          verifiedHandle,
          verifiedProfilesJson,
          signature,
          verifiedAt,
          id,
        ] = args as [
          string,
          ChatVerificationRow["verified_algorithm"],
          ChatVerificationRow["verified_platform"],
          string,
          string,
          string,
          number,
          string,
        ];
        const row = chatChecks.get(id);
        if (row && row.status === "pending") {
          row.status = "verified";
          row.short_code = null;
          row.verified_public_key = verifiedPublicKey;
          row.verified_algorithm = verifiedAlgorithm;
          row.verified_platform = verifiedPlatform;
          row.verified_handle = verifiedHandle;
          row.verified_profiles_json = verifiedProfilesJson;
          row.signature = signature;
          row.verified_at = verifiedAt;
          return { success: true, meta: { changes: 1 } };
        }
        return { success: true, meta: { changes: 0 } };
      }
      throw new Error(`Unhandled run() SQL: ${normalized}`);
    },
  });

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
  } as unknown as D1Database;
}

const makePQKeypair = async () => {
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

describe("NoAuth Post-Quantum Worker API & Authenticator Vault", () => {
  it("requires developer email registration to use identity, key, and verify APIs", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
      VAULT_ENCRYPTION_KEY: "test-vault-master-secret",
    };
    const app = createApp({
      fetcher: async () => new Response("", { status: 404 }),
    });

    const unauthRes = await app.request(
      "https://noauth.uriv.me/api/identity/twitter/alice",
      {},
      env,
    );
    expect(unauthRes.status).toBe(401);

    const goodReg = await app.request(
      "https://noauth.uriv.me/api/developers/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "dev@crush.uriv.me", appName: "Crush" }),
      },
      env,
    );
    expect(goodReg.status).toBe(201);
    const regData = (await goodReg.json()) as { ok: boolean; apiKey: string };
    expect(regData.ok).toBe(true);
    expect(regData.apiKey.startsWith("na_live_")).toBe(true);
  });

  it("verifies post-quantum ML-DSA-65 + Ed25519 bios, signs challenges, enrolls Authenticator app, and unlocks on a new device", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
      VAULT_ENCRYPTION_KEY: "test-vault-master-secret",
    };
    const pq = await makePQKeypair();
    const bioTag = formatBioTag(pq.keyId, "ml-dsa-65+ed25519");
    let twitterBio = `Quantum engineer · ${bioTag}`;

    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.fxtwitter.com/alice")) {
        return new Response(
          JSON.stringify({
            user: { name: "Alice Cohen", description: twitterBio },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("instagram.com/alice.c/")) {
        return new Response(
          `<html><head>
            <meta property="og:title" content="Alice Cohen (@alice.c) • Instagram photos and videos" />
            <meta name="description" content='1K Followers - Alice Cohen (@alice.c) on Instagram: "Designer ${bioTag}"' />
          </head></html>`,
          { status: 200, headers: { "Content-Type": "text/html" } },
        );
      }
      return new Response("", { status: 404 });
    };

    const app = createApp({ fetcher: mockFetcher });

    const regRes = await app.request(
      "https://noauth.uriv.me/api/developers/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "uri@uriv.me", appName: "Crush" }),
      },
      env,
    );
    const { apiKey } = (await regRes.json()) as { apiKey: string };

    // 1. Verify Twitter & Instagram profiles with post-quantum hybrid key
    const twVerify = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "twitter",
          handle: "@alice",
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
        }),
      },
      env,
    );
    expect(twVerify.status).toBe(200);
    const twData = (await twVerify.json()) as {
      ok: boolean;
      identity: Record<string, unknown>;
      unified: Record<string, unknown>;
    };
    expect(twData.identity.authenticated).toBe(true);
    expect(twData.identity.postQuantum).toBe(true);
    expect(twData.identity.algorithm).toBe("ml-dsa-65+ed25519");
    // Strictly auth only — zero profile data exposed
    expect("profile" in twData.identity).toBe(false);
    expect("displayName" in twData.identity).toBe(false);
    expect("bio" in twData.identity).toBe(false);
    expect("avatarUrl" in twData.identity).toBe(false);
    expect("displayName" in twData.unified).toBe(false);
    expect("bio" in twData.unified).toBe(false);
    expect("avatarUrl" in twData.unified).toBe(false);
    expect("highlights" in twData.unified).toBe(false);

    const igVerify = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "instagram",
          handle: "@alice.c",
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
        }),
      },
      env,
    );
    expect(igVerify.status).toBe(200);

    // 2. Verify post-quantum challenge signature via POST /api/verify
    const challenge = "Sign in to crush.uriv.me\nnonce: pq-nonce";
    const signature = await pq.sign(challenge);
    const verifyRes = await app.request(
      "https://noauth.uriv.me/api/verify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-Key": apiKey,
        },
        body: JSON.stringify({
          platform: "twitter",
          handle: "alice",
          message: challenge,
          signature,
        }),
      },
      env,
    );
    expect(verifyRes.status).toBe(200);
    const verifyData = (await verifyRes.json()) as {
      verified: boolean;
      postQuantum: boolean;
      algorithm: string;
      unified: { profiles: unknown[] };
    };
    expect(verifyData.verified).toBe(true);
    expect(verifyData.postQuantum).toBe(true);
    expect(verifyData.algorithm).toBe("ml-dsa-65+ed25519");
    expect(verifyData.unified.profiles).toHaveLength(2);

    // 3. Pair Authenticator App (TOTP QR) with PQ signature
    const totpRaw = new Uint8Array(new ArrayBuffer(20));
    crypto.getRandomValues(totpRaw);
    const totpSecretBase32 = base32Encode(totpRaw);
    const now = Date.now();
    const currentStep = Math.floor(now / 1000 / 30);
    const enrollCode = await computeTotpForStep(totpRaw, currentStep - 1);
    const enrollSig = await pq.sign(`noauth:totp:enroll:${pq.keyId}:${now}`);

    const enrollRes = await app.request(
      "https://noauth.uriv.me/api/web/totp/enroll",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
          secretBackup: pq.secretBackup,
          totpSecretBase32,
          code: enrollCode,
          timestamp: now,
          signature: enrollSig,
        }),
      },
      env,
    );
    expect(enrollRes.status).toBe(200);

    // 4. Replay of same TOTP step fails
    const replayUnlock = await app.request(
      "https://noauth.uriv.me/api/web/totp/unlock",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "twitter",
          handle: "@alice",
          code: enrollCode,
        }),
      },
      env,
    );
    expect(replayUnlock.status).toBe(401);

    // 5. Next TOTP step unlocks the encrypted PQ key backup cleanly!
    const nextCode = await computeTotpForStep(totpRaw, currentStep);
    const unlockRes = await app.request(
      "https://noauth.uriv.me/api/web/totp/unlock",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "twitter",
          handle: "@alice",
          code: nextCode,
        }),
      },
      env,
    );
    expect(unlockRes.status).toBe(200);
    const unlocked = (await unlockRes.json()) as {
      ok: boolean;
      secretBackup: string;
      unified: { hasAuthenticator: boolean; postQuantum: boolean };
    };
    expect(unlocked.ok).toBe(true);
    expect(unlocked.secretBackup).toBe(pq.secretBackup);
    expect(unlocked.unified.hasAuthenticator).toBe(true);
    expect(unlocked.unified.postQuantum).toBe(true);

    // 6. Live bio revocation when tag removed
    twitterBio = "Quantum engineer";
    const refreshRes = await app.request(
      "https://noauth.uriv.me/api/identity/twitter/alice?refresh=1",
      { headers: { "X-API-Key": apiKey } },
      env,
    );
    const refreshed = (await refreshRes.json()) as {
      found: boolean;
      authenticated: boolean;
    };
    expect(refreshed.found).toBe(false);
    expect(refreshed.authenticated).toBe(false);
  });

  it("supports peer-to-peer chat verification links, blocks impersonators, and supports self-issued proof links", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
      VAULT_ENCRYPTION_KEY: "test-vault-master-secret",
    };

    const realOwner = await makePQKeypair();
    const impostor = await makePQKeypair();
    const bioTag = formatBioTag(realOwner.keyId, "ml-dsa-65+ed25519");

    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.fxtwitter.com/barakravid")) {
        return new Response(
          JSON.stringify({
            user: { name: "Barak Ravid", description: `Journalist · ${bioTag}` },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("", { status: 404 });
    };

    const app = createApp({ fetcher: mockFetcher });

    // Real owner verifies their X profile first
    const verifyProfileRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "twitter",
          handle: "@BarakRavid",
          publicKey: realOwner.keyId,
          fullPublicKey: realOwner.fullPublicKey,
        }),
      },
      env,
    );
    expect(verifyProfileRes.status).toBe(200);

    // 1. Non-techy user creates a chat verification link for @BarakRavid
    const createRes = await app.request(
      "https://noauth.uriv.me/api/web/checks",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "twitter",
          handle: "@BarakRavid",
          context: "Abir on WhatsApp",
        }),
      },
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      ok: boolean;
      check: {
        id: string;
        status: string;
        shareUrl: string;
        challenge: string;
        expectedDisplay: string;
        profileAlreadyOnNoAuth: boolean;
      };
    };
    expect(created.ok).toBe(true);
    expect(created.check.status).toBe("pending");
    expect(created.check.shareUrl).toBe(
      `https://noauth.uriv.me/v/${created.check.id}`,
    );
    expect(created.check.expectedDisplay).toBe("@barakravid");
    expect(created.check.profileAlreadyOnNoAuth).toBe(true);

    // 2. Impostor signs the challenge with a different key -> rejected!
    const impostorSig = await impostor.sign(created.check.challenge);
    const impostorRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: impostor.keyId,
          fullPublicKey: impostor.fullPublicKey,
          signature: impostorSig,
        }),
      },
      env,
    );
    expect(impostorRes.status).toBe(400);

    // 3. Real owner signs the challenge -> succeeds and flips status to verified!
    const ownerSig = await realOwner.sign(created.check.challenge);
    const proveRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: realOwner.keyId,
          fullPublicKey: realOwner.fullPublicKey,
          signature: ownerSig,
        }),
      },
      env,
    );
    expect(proveRes.status).toBe(200);
    const proved = (await proveRes.json()) as {
      ok: boolean;
      check: {
        status: string;
        verifiedDisplay: string;
        verifiedPublicKey: string;
        postQuantum: boolean;
      };
    };
    expect(proved.check.status).toBe("verified");
    expect(proved.check.verifiedDisplay).toBe("@barakravid");
    expect(proved.check.verifiedPublicKey).toBe(realOwner.keyId);
    expect(proved.check.postQuantum).toBe(true);

    // 4. Polling GET /api/web/checks/:id shows verified to the checker
    const pollRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}`,
      {},
      env,
    );
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as {
      ok: boolean;
      check: { status: string; verifiedDisplay: string };
    };
    expect(polled.check.status).toBe("verified");
    expect(polled.check.verifiedDisplay).toBe("@barakravid");

    // 5. Re-proving an already completed check returns 409
    const replayProveRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: realOwner.keyId,
          fullPublicKey: realOwner.fullPublicKey,
          signature: ownerSig,
        }),
      },
      env,
    );
    expect(replayProveRes.status).toBe(409);

    // 6. Self-issued "Prove it's me" link works and can be opened by non-techy recipient
    const ts = Date.now();
    const note = "Hey Abir, this is really me on WhatsApp";
    const proofChallenge = [
      "NoAuth identity proof",
      "profile: twitter:barakravid",
      `note: ${note}`,
      `timestamp: ${ts}`,
    ].join("\n");
    const proofSig = await realOwner.sign(proofChallenge);

    const proofRes = await app.request(
      "https://noauth.uriv.me/api/web/checks/proof",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: realOwner.keyId,
          fullPublicKey: realOwner.fullPublicKey,
          platform: "twitter",
          handle: "barakravid",
          context: note,
          timestamp: ts,
          signature: proofSig,
        }),
      },
      env,
    );
    expect(proofRes.status).toBe(201);
    const proofData = (await proofRes.json()) as {
      ok: boolean;
      check: { id: string; mode: string; status: string; context: string };
    };
    expect(proofData.check.mode).toBe("proof");
    expect(proofData.check.status).toBe("verified");
    expect(proofData.check.context).toBe(note);

    const openProofRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${proofData.check.id}`,
      {},
      env,
    );
    expect(openProofRes.status).toBe(200);
  });

  it("lets sender create a check without picking a profile and lets prover choose which linked profile to share", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
    };

    const owner = await makePQKeypair();
    const bioTag = formatBioTag(owner.keyId, "ml-dsa-65+ed25519");

    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.fxtwitter.com/urivalev")) {
        return new Response(
          JSON.stringify({
            user: { name: "Uri", description: `Builder · ${bioTag}` },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("instagram.com/urigami/")) {
        return new Response(
          `<html><head>
            <meta property="og:title" content="Uri IG (@urigami) • Instagram photos and videos" />
            <meta name="description" content='1K Followers - Uri IG (@urigami) on Instagram: "Photos ${bioTag}"' />
          </head></html>`,
          { status: 200, headers: { "Content-Type": "text/html" } },
        );
      }
      return new Response("", { status: 404 });
    };

    const app = createApp({ fetcher: mockFetcher });

    // Owner links two profiles (X + Instagram)
    for (const item of [
      { platform: "twitter", handle: "urivalev" },
      { platform: "instagram", handle: "urigami" },
    ]) {
      const res = await app.request(
        "https://noauth.uriv.me/api/web/verify-profile",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...item,
            publicKey: owner.keyId,
            fullPublicKey: owner.fullPublicKey,
          }),
        },
        env,
      );
      expect(res.status).toBe(200);
    }

    // Sender creates a check without picking platform or handle
    const createRes = await app.request(
      "https://noauth.uriv.me/api/web/checks",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: "Maya on WhatsApp" }),
      },
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      ok: boolean;
      check: {
        id: string;
        expectedPlatform: string | null;
        expectedHandle: string | null;
        challenge: string;
      };
    };
    expect(created.check.expectedPlatform).toBeNull();
    expect(created.check.expectedHandle).toBeNull();

    // Prover chooses to confirm their Instagram profile only
    const sig = await owner.sign(created.check.challenge);
    const proveRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: owner.keyId,
          fullPublicKey: owner.fullPublicKey,
          platform: "instagram",
          handle: "urigami",
          signature: sig,
        }),
      },
      env,
    );
    expect(proveRes.status).toBe(200);
    const proved = (await proveRes.json()) as {
      ok: boolean;
      check: {
        status: string;
        verifiedPlatform: string;
        verifiedHandle: string;
        verifiedProfiles: Array<{ platform: string; handle: string }>;
      };
    };
    expect(proved.check.status).toBe("verified");
    expect(proved.check.verifiedPlatform).toBe("instagram");
    expect(proved.check.verifiedHandle).toBe("urigami");
    expect(proved.check.verifiedProfiles).toHaveLength(1);
    expect(proved.check.verifiedProfiles[0]).toMatchObject({
      platform: "instagram",
      handle: "urigami",
    });
  });

  it("accepts bare usernames and @usernames on LinkedIn and Facebook, including short handles", () => {
    expect(validateLinkedIn("jane-doe")).toMatchObject({
      valid: true,
      value: "jane-doe",
      display: "in/jane-doe",
    });
    expect(validateLinkedIn("@jane-doe")).toMatchObject({
      valid: true,
      value: "jane-doe",
    });
    expect(validateLinkedIn("in/jane-doe/")).toMatchObject({
      valid: true,
      value: "jane-doe",
    });
    expect(validateLinkedIn("https://il.linkedin.com/in/jane-doe/")).toMatchObject({
      valid: true,
      value: "jane-doe",
    });

    // Short 4-char handles and @usernames work on Facebook too
    expect(validateFacebook("zuck")).toMatchObject({
      valid: true,
      value: "zuck",
      display: "fb.com/zuck",
    });
    expect(validateFacebook("@jane.doe")).toMatchObject({
      valid: true,
      value: "jane.doe",
    });
    expect(validateFacebook("fb/jane.doe/")).toMatchObject({
      valid: true,
      value: "jane.doe",
    });
    expect(validateFacebook("id:4")).toMatchObject({
      valid: true,
      value: "id:4",
    });
  });

  it("falls back to proxyFetcher for LinkedIn profiles and verifies only author-owned posts/bio", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
      SCRAPECREATORS_API_KEY: "test-sc-key",
    };
    const pq = await makePQKeypair();
    const otherPq = await makePQKeypair();
    const bioTag = formatBioTag(pq.keyId, "ml-dsa-65+ed25519");
    const otherTag = formatBioTag(otherPq.keyId, "ml-dsa-65+ed25519");

    // Direct fetcher: ScrapeCreators returns 404, LinkedIn direct returns 999
    const directFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.scrapecreators.com/v1/linkedin/profile")) {
        return new Response(JSON.stringify({ error: "not_found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("", { status: 999 });
    };

    // Proxy fetcher gets LinkedIn HTML with an author-owned post + a repost by someone else
    const proxyFetcher: typeof fetch = async () =>
      new Response(
        `<html><head>
          <meta property="og:title" content="Jane Doe | LinkedIn" />
          <meta property="og:description" content="Builder." />
          <script type="application/ld+json">
            {
              "@context": "http://schema.org",
              "@graph": [
                {
                  "@type": "Person",
                  "name": "Jane Doe",
                  "description": "Builder."
                },
                {
                  "@type": "DiscussionForumPosting",
                  "author": { "@type": "Person", "url": "https://www.linkedin.com/in/someone-else" },
                  "mainEntityOfPage": "https://www.linkedin.com/posts/someone-else_spoof-activity-123",
                  "text": "Reposted tag ${otherTag}"
                },
                {
                  "@type": "DiscussionForumPosting",
                  "author": { "@type": "Person", "url": "https://il.linkedin.com/in/janed" },
                  "mainEntityOfPage": "https://www.linkedin.com/posts/janed_hello-activity-456",
                  "text": "My real post ${bioTag}"
                }
              ]
            }
          </script>
        </head></html>`,
        { status: 200, headers: { "Content-Type": "text/html" } },
      );

    const app = createApp({ fetcher: directFetcher, proxyFetcher });

    // Third-party repost tag must NOT verify janed
    const spoofRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "linkedin",
          handle: "janed",
          publicKey: otherPq.keyId,
          fullPublicKey: otherPq.fullPublicKey,
        }),
      },
      env,
    );
    expect(spoofRes.status).toBe(422);

    // Bare username typed into postUrl auto-routes to profile verification and succeeds via proxyFetcher
    const okRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "linkedin",
          postUrl: "@janed",
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
        }),
      },
      env,
    );
    expect(okRes.status).toBe(200);
    const data = (await okRes.json()) as {
      ok: boolean;
      identity: { handle: string; display: string };
    };
    expect(data.ok).toBe(true);
    expect(data.identity.handle).toBe("janed");
    expect(data.identity.display).toBe("in/janed");
  });

  it("handles Facebook share/p/ redirects, short handles, and hidden personal profile bios accurately", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
      SCRAPECREATORS_API_KEY: "test-sc-key",
    };
    const pq = await makePQKeypair();
    const bioTag = formatBioTag(pq.keyId, "ml-dsa-65+ed25519");

    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      // Facebook profile is private on ScrapeCreators and only shows boilerplate stub HTML to crawlers
      if (url.includes("api.scrapecreators.com/v1/facebook/profile")) {
        return new Response(
          JSON.stringify({ isPrivate: true, account_status: "private" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://www.facebook.com/jane.doe") {
        return new Response(
          `<html><head>
            <meta property="og:title" content="Jane Doe" />
            <meta property="og:description" content="Jane Doe is on Facebook. Join Facebook to connect with Jane Doe and others you may know. Facebook gives people the power to share." />
          </head></html>`,
          { status: 200, headers: { "Content-Type": "text/html" } },
        );
      }
      // Facebook /share/p/ bounces through /login/?next=...
      if (url === "https://www.facebook.com/share/p/1ABCdef/") {
        return new Response(null, {
          status: 302,
          headers: {
            location:
              "https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Fzuck%2Fposts%2Fpfbid0123",
          },
        });
      }
      if (url.includes("api.scrapecreators.com/v1/facebook/post")) {
        expect(decodeURIComponent(url)).toContain(
          "https://www.facebook.com/zuck/posts/pfbid0123",
        );
        return new Response(
          JSON.stringify({
            success: true,
            post_id: "999888777",
            description: `Verifying my key ${bioTag}`,
            url: "https://www.facebook.com/zuck/posts/pfbid0123",
            author: { id: "4", name: "Mark", handle: null, url: null },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("", { status: 404 });
    };

    const app = createApp({ fetcher: mockFetcher });

    // 1. Personal Facebook profile with boilerplate stub returns private_or_unavailable (not false key_not_found)
    const bioRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "facebook",
          handle: "jane.doe",
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
        }),
      },
      env,
    );
    expect(bioRes.status).toBe(422);
    const bioData = (await bioRes.json()) as { ok: boolean; reason: string };
    expect(bioData.reason).toBe("private_or_unavailable");

    // 2. Facebook /share/p/ link pasted even in handle field auto-routes, unwraps redirect, and verifies 4-char handle
    const postRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "facebook",
          handle: "https://www.facebook.com/share/p/1ABCdef/",
          publicKey: pq.keyId,
          fullPublicKey: pq.fullPublicKey,
        }),
      },
      env,
    );
    expect(postRes.status).toBe(200);
    const postData = (await postRes.json()) as {
      ok: boolean;
      identity: { handle: string; source: string };
    };
    expect(postData.ok).toBe(true);
    expect(postData.identity.handle).toBe("zuck");
    expect(postData.identity.source).toBe("post");
  });

  it("supports spoken 6-digit codes on voice calls and direct key-only checks without social profiles", async () => {
    const db = createMockD1();
    const env: Env = {
      DB: db,
      PUBLIC_BASE_URL: "https://noauth.uriv.me",
    };

    // Neither person has linked any social profile on the server
    const realPerson = await makePQKeypair();
    const voiceCloneScammer = await makePQKeypair();
    const app = createApp({
      fetcher: async () => new Response("", { status: 404 }),
    });

    // 1. Verifier creates a direct key check using the person's noauth:pq1:... tag
    const createRes = await app.request(
      "https://noauth.uriv.me/api/web/checks",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedPublicKey: formatBioTag(realPerson.keyId, "ml-dsa-65+ed25519"),
        }),
      },
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      ok: boolean;
      check: {
        id: string;
        status: string;
        shortCode: string | null;
        expectedPublicKey: string | null;
        challenge: string;
      };
    };
    expect(created.ok).toBe(true);
    expect(created.check.status).toBe("pending");
    expect(created.check.expectedPublicKey).toBe(realPerson.keyId);
    expect(created.check.shortCode).toMatch(/^\d{6}$/);

    // 2. Spoken 6-digit code resolves to the pending check id (even with spaces/dashes)
    const spoken = created.check.shortCode!;
    const spaced = `${spoken.slice(0, 3)}-${spoken.slice(3)}`;
    const lookupRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/code/${encodeURIComponent(spaced)}`,
      {},
      env,
    );
    expect(lookupRes.status).toBe(200);
    const lookupData = (await lookupRes.json()) as { ok: boolean; id: string };
    expect(lookupData).toEqual({ ok: true, id: created.check.id });

    // Invalid code format returns 400; unknown code returns 404
    const badFormat = await app.request(
      "https://noauth.uriv.me/api/web/checks/code/123",
      {},
      env,
    );
    expect(badFormat.status).toBe(400);

    // 3. Impostor with a different key is rejected
    const scammerSig = await voiceCloneScammer.sign(created.check.challenge);
    const scammerRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: voiceCloneScammer.keyId,
          fullPublicKey: voiceCloneScammer.fullPublicKey,
          signature: scammerSig,
        }),
      },
      env,
    );
    expect(scammerRes.status).toBe(400);

    // 4. Real key holder confirms without any linked social profile!
    const realSig = await realPerson.sign(created.check.challenge);
    const proveRes = await app.request(
      `https://noauth.uriv.me/api/web/checks/${created.check.id}/prove`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: realPerson.keyId,
          fullPublicKey: realPerson.fullPublicKey,
          signature: realSig,
        }),
      },
      env,
    );
    expect(proveRes.status).toBe(200);
    const proved = (await proveRes.json()) as {
      ok: boolean;
      check: {
        status: string;
        shortCode: string | null;
        verifiedPublicKey: string;
        verifiedPlatform: string | null;
        verifiedHandle: string | null;
        postQuantum: boolean;
      };
    };
    expect(proved.check.status).toBe("verified");
    expect(proved.check.shortCode).toBeNull();
    expect(proved.check.verifiedPublicKey).toBe(realPerson.keyId);
    expect(proved.check.verifiedPlatform).toBeNull();
    expect(proved.check.verifiedHandle).toBeNull();
    expect(proved.check.postQuantum).toBe(true);

    // 5. Short code no longer resolves once verified (privacy)
    const afterVerifyLookup = await app.request(
      `https://noauth.uriv.me/api/web/checks/code/${spoken}`,
      {},
      env,
    );
    expect(afterVerifyLookup.status).toBe(404);
  });

  it("builds residential proxy URLs cleanly with defaults and custom domains", () => {
    expect(
      buildProxyUrl({ login: "user+1", password: "p@ss:word" }),
    ).toBe("http://user%2B1:p%40ss%3Aword@gw.dataimpulse.com:823");
    expect(
      buildProxyUrl({
        login: "user",
        password: "secret",
        domain: "https://proxy.example.com:8443",
      }),
    ).toBe("http://user:secret@proxy.example.com:8443");
  });
});
