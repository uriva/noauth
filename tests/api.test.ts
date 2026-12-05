import { describe, expect, it } from "vitest";
import { createApp } from "../worker/index";
import { base64UrlEncode, formatBioTag } from "../worker/lib/crypto";
import type { ApiKeyRow, Env, IdentityRow } from "../worker/types";

/**
 * Lightweight in-memory D1 mock supporting the exact SQL statements used by NoAuth.
 */
function createMockD1(): D1Database {
  const identities = new Map<string, IdentityRow>();
  const apiKeys = new Map<string, ApiKeyRow>();

  const makeStatement = (sql: string, args: unknown[] = []) => {
    const stmt = {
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
            "SELECT avatar_data FROM identities WHERE platform = ? AND handle = ?",
          )
        ) {
          const [platform, handle] = args as [string, string];
          const row = identities.get(`${platform}:${handle}`);
          return (row ? { avatar_data: row.avatar_data } : null) as T;
        }
        if (
          normalized.startsWith(
            "SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL",
          )
        ) {
          const [hash] = args as [string];
          for (const row of apiKeys.values()) {
            if (row.key_hash === hash && row.revoked_at === null) {
              return row as T;
            }
          }
          return null as T;
        }
        throw new Error(`Unhandled first() SQL: ${normalized}`);
      },
      async all<T>() {
        const normalized = sql.replace(/\s+/g, " ").trim();
        if (
          normalized.startsWith(
            "SELECT * FROM identities WHERE public_key = ?",
          )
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
            source,
            sourceRef,
            displayName,
            bio,
            avatarUrl,
            avatarData,
            highlightsJson,
            verifiedAt,
            lastCheckedAt,
          ] = args as [
            IdentityRow["platform"],
            string,
            string,
            IdentityRow["source"],
            string | null,
            string | null,
            string | null,
            string | null,
            string | null,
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
            algorithm: "ed25519",
            source,
            source_ref: sourceRef ?? prev?.source_ref ?? null,
            display_name: displayName ?? prev?.display_name ?? null,
            bio: bio ?? prev?.bio ?? null,
            avatar_url: avatarUrl ?? prev?.avatar_url ?? null,
            avatar_data: avatarData ?? prev?.avatar_data ?? null,
            highlights_json: highlightsJson ?? prev?.highlights_json ?? null,
            verified_at:
              prev && prev.public_key === publicKey
                ? prev.verified_at
                : verifiedAt,
            last_checked_at: lastCheckedAt,
          });
          return { success: true, meta: { changes: 1 } };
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
        throw new Error(`Unhandled run() SQL: ${normalized}`);
      },
    };
    return stmt;
  };

  return {
    prepare(sql: string) {
      return makeStatement(sql);
    },
  } as unknown as D1Database;
}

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

describe("NoAuth Worker API", () => {
  it("requires developer email registration to use identity, key, and verify APIs", async () => {
    const db = createMockD1();
    const env: Env = { DB: db, PUBLIC_BASE_URL: "https://noauth.uriv.me" };
    const app = createApp({ fetcher: async () => new Response("", { status: 404 }) });

    // Unauthenticated call -> 401
    const unauthRes = await app.request(
      "https://noauth.uriv.me/api/identity/twitter/alice",
      {},
      env,
    );
    expect(unauthRes.status).toBe(401);

    // Invalid email -> 400
    const badReg = await app.request(
      "https://noauth.uriv.me/api/developers/register",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-email" }),
      },
      env,
    );
    expect(badReg.status).toBe(400);

    // Valid email -> 201 + na_live_ key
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
    const regData = (await goodReg.json()) as {
      ok: boolean;
      apiKey: string;
      email: string;
    };
    expect(regData.ok).toBe(true);
    expect(regData.apiKey.startsWith("na_live_")).toBe(true);
    expect(regData.email).toBe("dev@crush.uriv.me");
  });

  it("resolves live bios, links multiple platforms under one key, verifies signatures, and supports unlinking & revocation", async () => {
    const db = createMockD1();
    const env: Env = { DB: db, PUBLIC_BASE_URL: "https://noauth.uriv.me" };
    const kp = await makeTestKeypair();
    const bioTag = formatBioTag(kp.publicKey);
    let twitterBio = `Product engineer · ${bioTag}`;

    const mockFetcher: typeof fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.fxtwitter.com/alice")) {
        return new Response(
          JSON.stringify({
            user: {
              name: "Alice Cohen",
              description: twitterBio,
            },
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

    // Register developer key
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

    // 1. Live lookup on Twitter without prior user visit to NoAuth!
    const lookupRes = await app.request(
      "https://noauth.uriv.me/api/identity/twitter/alice",
      { headers: { "X-API-Key": apiKey } },
      env,
    );
    expect(lookupRes.status).toBe(200);
    const lookup = (await lookupRes.json()) as {
      ok: boolean;
      found: boolean;
      publicKey: string;
      profile: { displayName: string; bio: string };
    };
    expect(lookup.ok).toBe(true);
    expect(lookup.found).toBe(true);
    expect(lookup.publicKey).toBe(kp.publicKey);
    expect(lookup.profile.displayName).toBe("Alice Cohen");
    expect(lookup.profile.bio).toBe("Product engineer");

    // 2. Link Instagram via web verify-profile using the SAME public key
    const igVerifyRes = await app.request(
      "https://noauth.uriv.me/api/web/verify-profile",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "instagram",
          handle: "@alice.c",
          publicKey: kp.publicKey,
        }),
      },
      env,
    );
    expect(igVerifyRes.status).toBe(200);

    // 3. Query unified identity by public key -> returns BOTH Twitter + Instagram!
    const keyRes = await app.request(
      `https://noauth.uriv.me/api/key/${kp.publicKey}`,
      { headers: { Authorization: `Bearer ${apiKey}` } },
      env,
    );
    expect(keyRes.status).toBe(200);
    const unified = (await keyRes.json()) as {
      ok: boolean;
      found: boolean;
      profiles: Array<{ platform: string; handle: string }>;
    };
    expect(unified.found).toBe(true);
    expect(unified.profiles.map((p) => `${p.platform}:${p.handle}`)).toEqual([
      "twitter:alice",
      "instagram:alice.c",
    ]);

    // 4. Verify Ed25519 challenge signature via POST /api/verify
    const challenge = "Sign in to crush.uriv.me\nnonce: xyz999";
    const signature = await kp.sign(challenge);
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
      ok: boolean;
      verified: boolean;
      unified: { profiles: unknown[] };
    };
    expect(verifyData.verified).toBe(true);
    expect(verifyData.unified.profiles).toHaveLength(2);

    // 5. Tampered signature -> verified: false
    const badVerifyRes = await app.request(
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
          message: "wrong challenge",
          signature,
        }),
      },
      env,
    );
    const badVerify = (await badVerifyRes.json()) as { verified: boolean; reason: string };
    expect(badVerify.verified).toBe(false);
    expect(badVerify.reason).toBe("invalid_signature");

    // 6. Live revocation: user removes noauth tag from Twitter bio & app calls ?refresh=1
    twitterBio = "Product engineer";
    const refreshRes = await app.request(
      "https://noauth.uriv.me/api/identity/twitter/alice?refresh=1",
      { headers: { "X-API-Key": apiKey } },
      env,
    );
    const refreshed = (await refreshRes.json()) as { found: boolean; reason: string };
    expect(refreshed.found).toBe(false);
    expect(refreshed.reason).toBe("no_public_key_in_bio");

    // 7. Signed unlink of Instagram
    const ts = Date.now();
    const unlinkSig = await kp.sign(`noauth:unlink:instagram:alice.c:${ts}`);
    const unlinkRes = await app.request(
      "https://noauth.uriv.me/api/web/unlink",
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: "instagram",
          handle: "alice.c",
          publicKey: kp.publicKey,
          timestamp: ts,
          signature: unlinkSig,
        }),
      },
      env,
    );
    expect(unlinkRes.status).toBe(200);
    const unlinkData = (await unlinkRes.json()) as { ok: boolean; removed: boolean };
    expect(unlinkData.removed).toBe(true);
  });
});
