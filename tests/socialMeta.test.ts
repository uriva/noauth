import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../worker/index";
import {
  applySocialMetaToHtml,
  buildAuthPageMeta,
  buildChatCheckMeta,
  buildDocsPageMeta,
  buildVerifyPageMeta,
} from "../worker/lib/socialMeta";
import type { ChatVerificationRow, Env } from "../worker/types";

const ROOT = resolve(import.meta.dirname, "..");
const INDEX_HTML = readFileSync(resolve(ROOT, "index.html"), "utf8");

function createChatMockD1(rows: ChatVerificationRow[] = []): D1Database {
  const map = new Map(rows.map((r) => [r.id, r]));
  const makeStmt = (sql: string, args: unknown[] = []) => ({
    bind(...nextArgs: unknown[]) {
      return makeStmt(sql, nextArgs);
    },
    async first<T>() {
      const normalized = sql.replace(/\s+/g, " ").trim();
      if (normalized.startsWith("SELECT * FROM chat_verifications WHERE id = ?")) {
        return (map.get(args[0] as string) ?? null) as T;
      }
      if (
        normalized.startsWith(
          "SELECT public_key FROM identities WHERE platform = ? AND handle = ?",
        )
      ) {
        return null as T;
      }
      return null as T;
    },
    async all<T>() {
      return { results: [] as T[], success: true, meta: {} };
    },
    async run() {
      return { success: true, meta: { changes: 0 } };
    },
  });

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
  } as unknown as D1Database;
}

function createMockEnv(rows: ChatVerificationRow[] = []): Env {
  return {
    DB: createChatMockD1(rows),
    ASSETS: {
      fetch: async () =>
        new Response(INDEX_HTML, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    } as unknown as Fetcher,
  };
}

describe("Static social preview assets & index.html", () => {
  it("has complete Open Graph and Twitter large-image card tags", () => {
    expect(INDEX_HTML).toContain('<link rel="canonical" href="https://noauth.uriv.me/" />');
    expect(INDEX_HTML).toContain('<meta property="og:image" content="https://noauth.uriv.me/og-image.png" />');
    expect(INDEX_HTML).toContain('<meta property="og:image:width" content="1200" />');
    expect(INDEX_HTML).toContain('<meta property="og:image:height" content="630" />');
    expect(INDEX_HTML).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(INDEX_HTML).toContain('<meta name="twitter:image" content="https://noauth.uriv.me/og-image.png" />');
    expect(INDEX_HTML).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />');
  });

  it("ships real robots.txt, sitemap.xml, and llms.txt (not the SPA fallback)", () => {
    const robots = readFileSync(resolve(ROOT, "public/robots.txt"), "utf8");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Sitemap: https://noauth.uriv.me/sitemap.xml");

    const sitemap = readFileSync(resolve(ROOT, "public/sitemap.xml"), "utf8");
    expect(sitemap).toContain("<loc>https://noauth.uriv.me/</loc>");
    expect(sitemap).toContain("<loc>https://noauth.uriv.me/verify</loc>");
    expect(sitemap).toContain("<loc>https://noauth.uriv.me/docs</loc>");
    expect(sitemap).not.toContain("<loc>https://noauth.uriv.me/auth</loc>");

    const llms = readFileSync(resolve(ROOT, "public/llms.txt"), "utf8");
    expect(llms).toContain("# NoAuth");
    expect(llms).toContain("https://noauth.uriv.me/api/verify");
    expect(llms.toLowerCase()).toContain("free");
    expect(llms).not.toContain("<!doctype html>");
  });

  it("ships valid PNG preview assets under WhatsApp's 300KB limit", () => {
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const file of [
      "og-image.png",
      "og-verify.png",
      "apple-touch-icon.png",
      "icon-192.png",
    ]) {
      const fullPath = resolve(ROOT, "public", file);
      const stat = statSync(fullPath);
      expect(stat.size).toBeGreaterThan(500);
      expect(stat.size).toBeLessThan(300 * 1024);
      const bytes = readFileSync(fullPath);
      expect(bytes.subarray(0, 8).equals(pngMagic)).toBe(true);
    }
  });
});

describe("Dynamic route social previews", () => {
  it("rewrites /docs HTML with developer docs meta", async () => {
    const app = createApp();
    const env = createMockEnv();

    const res = await app.fetch(
      new Request("https://noauth.uriv.me/docs"),
      env,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Developer docs — NoAuth</title>");
    expect(html).toContain('<meta property="og:url" content="https://noauth.uriv.me/docs" />');
    expect(html).toContain('<link rel="canonical" href="https://noauth.uriv.me/docs" />');

    const meta = buildDocsPageMeta("http://noauth.uriv.me");
    expect(meta.url).toBe("https://noauth.uriv.me/docs");
  });

  it("rewrites /verify HTML with chat verification OG tags and og-verify.png", async () => {
    const app = createApp();
    const env = createMockEnv();

    const res = await app.fetch(
      new Request("https://noauth.uriv.me/verify"),
      env,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Verify who you&#39;re talking to — NoAuth</title>");
    expect(html).toContain('<meta property="og:url" content="https://noauth.uriv.me/verify" />');
    expect(html).toContain('<meta property="og:image" content="https://noauth.uriv.me/og-verify.png" />');
    expect(html).toContain('<meta name="twitter:image" content="https://noauth.uriv.me/og-verify.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');

    const headRes = await app.fetch(
      new Request("https://noauth.uriv.me/verify", { method: "HEAD" }),
      env,
    );
    expect(headRes.status).toBe(200);
    expect(await headRes.text()).toBe("");
  });

  it("rewrites /v/:id with pending check details and escapes HTML safely", async () => {
    const now = Date.now();
    const row: ChatVerificationRow = {
      id: "chk_12345678",
      mode: "request",
      status: "pending",
      expected_platform: "instagram",
      expected_handle: "alice",
      context: 'Bob "><script>alert(1)</script>',
      challenge: "test-challenge",
      verified_public_key: null,
      verified_algorithm: null,
      verified_platform: null,
      verified_handle: null,
      verified_profiles_json: null,
      signature: null,
      created_at: now,
      expires_at: now + 30 * 60_000,
      verified_at: null,
    };

    const app = createApp();
    const res = await app.fetch(
      new Request("https://noauth.uriv.me/v/chk_12345678"),
      createMockEnv([row]),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const html = await res.text();
    expect(html).toContain("<title>Confirm you own @alice — NoAuth</title>");
    expect(html).toContain('<meta property="og:title" content="Confirm you own @alice — NoAuth" />');
    expect(html).toContain('<meta property="og:image" content="https://noauth.uriv.me/og-verify.png" />');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("rewrites /v/:id for verified proof links and expired/missing links", async () => {
    const now = Date.now();
    const verifiedRow: ChatVerificationRow = {
      id: "prf_87654321",
      mode: "proof",
      status: "verified",
      expected_platform: "twitter",
      expected_handle: "uriv",
      context: "Hey, it's really Uri on WhatsApp",
      challenge: "test-challenge",
      verified_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      verified_algorithm: "ml-dsa-65+ed25519",
      verified_platform: "twitter",
      verified_handle: "uriv",
      verified_profiles_json: "[]",
      signature: "pq1:sig",
      created_at: now - 10_000,
      expires_at: now + 86_400_000,
      verified_at: now - 10_000,
    };

    const app = createApp();
    const env = createMockEnv([verifiedRow]);

    const verifiedRes = await app.fetch(
      new Request("https://noauth.uriv.me/v/prf_87654321"),
      env,
    );
    const verifiedHtml = await verifiedRes.text();
    expect(verifiedHtml).toContain("<title>Verified: @uriv — NoAuth</title>");
    expect(verifiedHtml).toContain("Verified owner of @uriv on X.");

    const missingRes = await app.fetch(
      new Request("https://noauth.uriv.me/v/doesnotexist"),
      env,
    );
    const missingHtml = await missingRes.text();
    expect(missingHtml).toContain("<title>Verification link expired — NoAuth</title>");
  });

  it("rewrites /v/:id cleanly for direct key-only checks (pending and verified)", async () => {
    const now = Date.now();
    const keyPendingRow: ChatVerificationRow = {
      id: "key_pend1234",
      mode: "request",
      status: "pending",
      short_code: "482917",
      expected_platform: null,
      expected_handle: null,
      expected_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      context: null,
      challenge: "test-challenge",
      verified_public_key: null,
      verified_algorithm: null,
      verified_platform: null,
      verified_handle: null,
      verified_profiles_json: null,
      signature: null,
      created_at: now,
      expires_at: now + 30 * 60_000,
      verified_at: null,
    };
    const keyVerifiedRow: ChatVerificationRow = {
      ...keyPendingRow,
      id: "key_done1234",
      status: "verified",
      short_code: null,
      verified_public_key: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      verified_algorithm: "ml-dsa-65+ed25519",
      verified_profiles_json: "[]",
      signature: "pq1:sig",
      verified_at: now,
    };

    const app = createApp();
    const env = createMockEnv([keyPendingRow, keyVerifiedRow]);

    const pendingRes = await app.fetch(
      new Request("https://noauth.uriv.me/v/key_pend1234"),
      env,
    );
    const pendingHtml = await pendingRes.text();
    expect(pendingHtml).toContain(
      "<title>Confirm it&#39;s really you — NoAuth</title>",
    );

    const verifiedRes = await app.fetch(
      new Request("https://noauth.uriv.me/v/key_done1234"),
      env,
    );
    const verifiedHtml = await verifiedRes.text();
    expect(verifiedHtml).toContain("<title>Verified identity — NoAuth</title>");
  });

  it("rewrites /auth with optional app name and safe escaping", async () => {
    const app = createApp();
    const env = createMockEnv();

    const res = await app.fetch(
      new Request("https://noauth.uriv.me/auth?app=Crush"),
      env,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Sign in to Crush — NoAuth</title>");
    expect(html).toContain('<meta property="og:image" content="https://noauth.uriv.me/og-image.png" />');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');

    const xssMeta = buildAuthPageMeta("https://noauth.uriv.me", '"><img onerror=1>');
    const xssHtml = applySocialMetaToHtml(INDEX_HTML, xssMeta);
    expect(xssHtml).not.toContain("<img onerror=1>");
  });

  it("builds valid fallback meta helpers and enforces https on public origins", () => {
    const verifyMeta = buildVerifyPageMeta("http://noauth.uriv.me");
    expect(verifyMeta.url).toBe("https://noauth.uriv.me/verify");
    expect(verifyMeta.image).toBe("https://noauth.uriv.me/og-verify.png");
    const expiredMeta = buildChatCheckMeta("https://noauth.uriv.me", "abc123", null);
    expect(expiredMeta.robots).toBe("noindex, nofollow");
  });
});
