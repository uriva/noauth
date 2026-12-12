import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { normalizePublicKeyInput } from "./lib/crypto";
import {
  authenticateApiKey,
  buildUnifiedKeyResponse,
  createChatProofLink,
  createChatVerificationRequest,
  enrollAuthenticatorVault,
  getChatVerificationById,
  getChatVerificationIdByShortCode,
  loadRowsByPublicKey,
  loadVaultByPublicKey,
  proveChatVerificationRequest,
  registerDeveloperApiKey,
  resolveIdentity,
  unlinkSignedIdentity,
  unlockWithAuthenticatorVault,
  verifyAndIndexProfile,
  verifyChallengeSignature,
} from "./lib/identityService";
import { getProxyFetcherFromEnv } from "./lib/proxyFetch";
import {
  applySocialMetaToHtml,
  buildAuthPageMeta,
  buildChatCheckMeta,
  buildDocsPageMeta,
  buildVerifyPageMeta,
  type SocialMeta,
} from "./lib/socialMeta";
import { parsePlatform } from "./lib/validators";
import type { Env } from "./types";

const getOrigin = (c: Context<{ Bindings: Env }>): string => {
  if (c.env.PUBLIC_BASE_URL) {
    return c.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  }
  const u = new URL(c.req.url);
  return u.origin;
};

const getVaultEncryptionKey = (c: Context<{ Bindings: Env }>): string | null =>
  c.env.VAULT_ENCRYPTION_KEY?.trim() || null;

const extractApiKeyFromRequest = (
  c: Context<{ Bindings: Env }>,
): string | null => {
  const headerKey = c.req.header("x-api-key");
  if (headerKey) return headerKey.trim();
  const auth = c.req.header("authorization");
  if (auth && /^bearer\s+/i.test(auth)) {
    return auth.replace(/^bearer\s+/i, "").trim();
  }
  return null;
};

const requireDeveloperApiKey = async (
  c: Context<{ Bindings: Env }>,
): Promise<Response | null> => {
  const rawKey = extractApiKeyFromRequest(c);
  if (!rawKey) {
    return c.json(
      {
        ok: false,
        error:
          "API key required. Register your email at https://noauth.uriv.me/docs (or POST /api/developers/register) to get an instant free API key — we only use your email to notify you if API URLs or formats change.",
      },
      401,
    );
  }
  const keyRow = await authenticateApiKey(c.env.DB, rawKey);
  if (!keyRow) {
    return c.json(
      {
        ok: false,
        error:
          "Invalid or revoked API key. Register a fresh key with your email at https://noauth.uriv.me/docs.",
      },
      401,
    );
  }
  return null;
};

const isSameOriginWebRequest = (c: Context<{ Bindings: Env }>): boolean => {
  const reqOrigin = new URL(c.req.url).origin;
  const originHeader = c.req.header("origin");
  const refererHeader = c.req.header("referer");
  const secFetchSite = c.req.header("sec-fetch-site");

  if (secFetchSite === "same-origin") return true;
  if (originHeader && originHeader === reqOrigin) return true;
  if (refererHeader && refererHeader.startsWith(`${reqOrigin}/`)) return true;
  if (
    reqOrigin.startsWith("http://localhost:") ||
    reqOrigin.startsWith("http://127.0.0.1:")
  ) {
    return true;
  }
  return false;
};

export const createApp = (options?: {
  fetcher?: typeof fetch;
  proxyFetcher?: typeof fetch;
}) => {
  const fetcher = options?.fetcher ?? fetch;
  const app = new Hono<{ Bindings: Env }>();

  const resolveProxyFetcher = (env: Env): typeof fetch | undefined =>
    options?.proxyFetcher ?? getProxyFetcherFromEnv(env);

  app.use("/api/*", cors());

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      service: "noauth",
      version: "2.0.0",
      algorithm: "ml-dsa-65+ed25519",
      postQuantum: true,
      docs: `${getOrigin(c)}/docs`,
    }),
  );

  // ===========================================================================
  // Developer API Key Registration (requires email)
  // ===========================================================================

  app.post("/api/developers/register", async (c) => {
    const body = await c.req
      .json<{ email?: string; appName?: string }>()
      .catch(() => null);
    if (!body?.email) {
      return c.json(
        {
          ok: false,
          error:
            "Please provide your email address so we can notify you if endpoints or formats change.",
        },
        400,
      );
    }

    const result = await registerDeveloperApiKey(c.env.DB, {
      email: body.email,
      appName: body.appName,
    });
    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, 400);
    }

    return c.json(
      {
        ok: true,
        apiKey: result.apiKey,
        prefix: result.prefix,
        email: result.email,
        appName: result.appName,
        header: "X-API-Key",
        message:
          "Save this API key — we only store your email so we can reach out if we ever change API URLs or formats.",
      },
      201,
    );
  });

  // ===========================================================================
  // Public Developer API (API key required)
  // ===========================================================================

  const handleIdentityLookup = async (c: Context<{ Bindings: Env }>) => {
    const authErr = await requireDeveloperApiKey(c);
    if (authErr) return authErr;

    const rawPlatform = c.req.param("platform") ?? c.req.query("platform") ?? "";
    const rawHandle = c.req.param("handle") ?? c.req.query("handle") ?? "";
    const platform = parsePlatform(rawPlatform);
    if (!platform) {
      return c.json(
        {
          ok: false,
          error:
            "Unsupported platform. Use instagram, twitter (x), facebook (fb), or linkedin (in).",
        },
        400,
      );
    }
    if (!rawHandle.trim()) {
      return c.json({ ok: false, error: "Handle is required." }, 400);
    }

    const refreshParam = c.req.query("refresh");
    const refresh = refreshParam === "1" || refreshParam === "true";

    const result = await resolveIdentity(c.env.DB, {
      platform,
      rawHandle,
      refresh,
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      proxyFetcher: resolveProxyFetcher(c.env),
      fetcher,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result);
  };

  app.get("/api/identity/:platform/:handle", handleIdentityLookup);
  app.get("/api/identity", handleIdentityLookup);
  app.get("/api/v1/identity/:platform/:handle", handleIdentityLookup);

  const handleKeyLookup = async (c: Context<{ Bindings: Env }>) => {
    const authErr = await requireDeveloperApiKey(c);
    if (authErr) return authErr;

    const rawKey = c.req.param("publicKey") ?? "";
    const normalized = normalizePublicKeyInput(rawKey);
    if (!normalized) {
      return c.json(
        {
          ok: false,
          error:
            "Invalid publicKey. Expected a 43-character base64url NoAuth key identifier.",
        },
        400,
      );
    }

    const [rows, vault] = await Promise.all([
      loadRowsByPublicKey(c.env.DB, normalized),
      loadVaultByPublicKey(c.env.DB, normalized),
    ]);
    return c.json(buildUnifiedKeyResponse(normalized, rows, getOrigin(c), vault));
  };

  app.get("/api/key/:publicKey", handleKeyLookup);
  app.get("/api/v1/key/:publicKey", handleKeyLookup);

  const handleVerifySignature = async (c: Context<{ Bindings: Env }>) => {
    const authErr = await requireDeveloperApiKey(c);
    if (authErr) return authErr;

    const body = await c.req
      .json<{
        message?: string;
        signature?: string;
        publicKey?: string;
        fullPublicKey?: string;
        platform?: string;
        handle?: string;
        refresh?: boolean;
      }>()
      .catch(() => null);

    if (!body?.message || !body?.signature) {
      return c.json(
        { ok: false, error: "Both message and signature are required." },
        400,
      );
    }

    let platform = undefined;
    if (body.platform) {
      const parsed = parsePlatform(body.platform);
      if (!parsed) {
        return c.json(
          {
            ok: false,
            error:
              "Unsupported platform. Use instagram, twitter, facebook, or linkedin.",
          },
          400,
        );
      }
      platform = parsed;
    }

    const result = await verifyChallengeSignature(c.env.DB, {
      message: body.message,
      signature: body.signature,
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      platform,
      handle: body.handle,
      refresh: Boolean(body.refresh),
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      proxyFetcher: resolveProxyFetcher(c.env),
      fetcher,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result);
  };

  app.post("/api/verify", handleVerifySignature);
  app.post("/api/v1/verify", handleVerifySignature);

  // ===========================================================================
  // First-Party Web UI Endpoints (user setup, /auth, Authenticator app, explorer)
  // ===========================================================================

  app.post("/api/web/verify-profile", async (c) => {
    const body = await c.req
      .json<{
        platform?: string;
        publicKey?: string;
        fullPublicKey?: string;
        handle?: string;
        postUrl?: string;
      }>()
      .catch(() => null);

    if (!body?.platform || !body?.publicKey) {
      return c.json(
        { ok: false, error: "platform and publicKey are required." },
        400,
      );
    }

    const platform = parsePlatform(body.platform);
    if (!platform) {
      return c.json(
        {
          ok: false,
          error:
            "Unsupported platform. Use instagram, twitter, facebook, or linkedin.",
        },
        400,
      );
    }

    const result = await verifyAndIndexProfile(c.env.DB, {
      platform,
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      handle: body.handle,
      postUrl: body.postUrl,
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      proxyFetcher: resolveProxyFetcher(c.env),
      fetcher,
    });

    if (!result.ok) {
      const status =
        result.reason === "invalid_key" ||
        result.reason === "invalid_handle" ||
        result.reason === "invalid_url"
          ? 400
          : 422;
      return c.json(result, status);
    }

    return c.json(result);
  });

  app.post("/api/web/totp/enroll", async (c) => {
    const vaultKey = getVaultEncryptionKey(c);
    if (!vaultKey) {
      return c.json(
        { ok: false, error: "Authenticator vault encryption is not configured." },
        503,
      );
    }

    const body = await c.req
      .json<{
        publicKey?: string;
        fullPublicKey?: string;
        secretBackup?: string;
        totpSecretBase32?: string;
        code?: string;
        timestamp?: number;
        signature?: string;
      }>()
      .catch(() => null);

    if (
      !body?.publicKey ||
      !body?.fullPublicKey ||
      !body?.secretBackup ||
      !body?.totpSecretBase32 ||
      !body?.code ||
      typeof body?.timestamp !== "number" ||
      !body?.signature
    ) {
      return c.json(
        {
          ok: false,
          error: "Missing required Authenticator enrollment parameters.",
        },
        400,
      );
    }

    const result = await enrollAuthenticatorVault(c.env.DB, {
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      secretBackup: body.secretBackup,
      totpSecretBase32: body.totpSecretBase32,
      code: body.code,
      timestamp: body.timestamp,
      signature: body.signature,
      vaultEncryptionKey: vaultKey,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result);
  });

  app.post("/api/web/totp/unlock", async (c) => {
    const vaultKey = getVaultEncryptionKey(c);
    if (!vaultKey) {
      return c.json(
        { ok: false, error: "Authenticator vault encryption is not configured." },
        503,
      );
    }

    const body = await c.req
      .json<{
        platform?: string;
        handle?: string;
        publicKey?: string;
        code?: string;
      }>()
      .catch(() => null);

    if (!body?.code) {
      return c.json(
        { ok: false, error: "Enter the 6-digit code from your Authenticator app." },
        400,
      );
    }

    let platform = undefined;
    if (body.platform) {
      const parsed = parsePlatform(body.platform);
      if (!parsed) {
        return c.json({ ok: false, error: "Unsupported platform." }, 400);
      }
      platform = parsed;
    }

    const result = await unlockWithAuthenticatorVault(c.env.DB, {
      platform,
      handle: body.handle,
      publicKey: body.publicKey,
      code: body.code,
      origin: getOrigin(c),
      vaultEncryptionKey: vaultKey,
    });

    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, result.status);
    }
    return c.json(result);
  });

  app.get("/api/web/key/:publicKey", async (c) => {
    if (!isSameOriginWebRequest(c)) {
      return c.json(
        {
          ok: false,
          error:
            "Use /api/key/:publicKey with your X-API-Key header for programmatic access.",
        },
        401,
      );
    }

    const normalized = normalizePublicKeyInput(c.req.param("publicKey") ?? "");
    if (!normalized) {
      return c.json({ ok: false, error: "Invalid publicKey." }, 400);
    }

    const [rows, vault] = await Promise.all([
      loadRowsByPublicKey(c.env.DB, normalized),
      loadVaultByPublicKey(c.env.DB, normalized),
    ]);
    return c.json(buildUnifiedKeyResponse(normalized, rows, getOrigin(c), vault));
  });

  app.get("/api/web/lookup/:platform/:handle", async (c) => {
    if (!isSameOriginWebRequest(c)) {
      return c.json(
        {
          ok: false,
          error:
            "Use /api/identity/:platform/:handle with your X-API-Key header for programmatic access.",
        },
        401,
      );
    }

    const platform = parsePlatform(c.req.param("platform") ?? "");
    const rawHandle = c.req.param("handle") ?? "";
    if (!platform) {
      return c.json({ ok: false, error: "Unsupported platform." }, 400);
    }

    const refreshParam = c.req.query("refresh");
    const refresh = refreshParam === "1" || refreshParam === "true";

    const result = await resolveIdentity(c.env.DB, {
      platform,
      rawHandle,
      refresh,
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      proxyFetcher: resolveProxyFetcher(c.env),
      fetcher,
    });
    if (!result.ok) return c.json(result, 400);
    return c.json(result);
  });

  app.delete("/api/web/unlink", async (c) => {
    const body = await c.req
      .json<{
        platform?: string;
        handle?: string;
        publicKey?: string;
        fullPublicKey?: string;
        timestamp?: number;
        signature?: string;
      }>()
      .catch(() => null);

    if (
      !body?.platform ||
      !body?.handle ||
      !body?.publicKey ||
      typeof body?.timestamp !== "number" ||
      !body?.signature
    ) {
      return c.json(
        {
          ok: false,
          error:
            "platform, handle, publicKey, timestamp, and signature are required.",
        },
        400,
      );
    }

    const platform = parsePlatform(body.platform);
    if (!platform) {
      return c.json({ ok: false, error: "Unsupported platform." }, 400);
    }

    const result = await unlinkSignedIdentity(c.env.DB, {
      platform,
      handle: body.handle,
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      timestamp: body.timestamp,
      signature: body.signature,
    });
    if (!result.ok) return c.json(result, 400);
    return c.json(result);
  });

  // ===========================================================================
  // Peer-to-Peer Chat Identity Verification (WhatsApp / DM Anti-Impersonation)
  // ===========================================================================

  app.post("/api/web/checks", async (c) => {
    const body = await c.req
      .json<{
        platform?: string;
        handle?: string;
        expectedPublicKey?: string;
        context?: string;
      }>()
      .catch(() => null);

    let platform = undefined;
    if (body?.platform && body.platform.trim()) {
      const parsed = parsePlatform(body.platform);
      if (!parsed) {
        return c.json(
          {
            ok: false,
            error:
              "Unsupported platform. Choose Instagram, X, Facebook, or LinkedIn.",
          },
          400,
        );
      }
      platform = parsed;
    }

    const result = await createChatVerificationRequest(c.env.DB, {
      platform,
      handle: body?.handle,
      expectedPublicKey: body?.expectedPublicKey,
      context: body?.context,
      origin: getOrigin(c),
    });

    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result, 201);
  });

  app.get("/api/web/checks/code/:code", async (c) => {
    const code = c.req.param("code") ?? "";
    const result = await getChatVerificationIdByShortCode(c.env.DB, { code });
    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, result.status);
    }
    return c.json(result);
  });

  app.post("/api/web/checks/proof", async (c) => {
    const body = await c.req
      .json<{
        publicKey?: string;
        fullPublicKey?: string;
        platform?: string;
        handle?: string;
        context?: string;
        timestamp?: number;
        signature?: string;
      }>()
      .catch(() => null);

    if (
      !body?.publicKey ||
      !body?.platform ||
      !body?.handle ||
      typeof body?.timestamp !== "number" ||
      !body?.signature
    ) {
      return c.json(
        {
          ok: false,
          error:
            "publicKey, platform, handle, timestamp, and signature are required.",
        },
        400,
      );
    }

    const platform = parsePlatform(body.platform);
    if (!platform) {
      return c.json({ ok: false, error: "Unsupported platform." }, 400);
    }

    const result = await createChatProofLink(c.env.DB, {
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      platform,
      handle: body.handle,
      context: body.context,
      timestamp: body.timestamp,
      signature: body.signature,
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      fetcher,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result, 201);
  });

  app.get("/api/web/checks/:id", async (c) => {
    const id = c.req.param("id") ?? "";
    const result = await getChatVerificationById(c.env.DB, {
      id,
      origin: getOrigin(c),
    });
    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, result.status);
    }
    return c.json(result);
  });

  app.post("/api/web/checks/:id/prove", async (c) => {
    const id = c.req.param("id") ?? "";
    const body = await c.req
      .json<{
        publicKey?: string;
        fullPublicKey?: string;
        platform?: string;
        handle?: string;
        signature?: string;
      }>()
      .catch(() => null);

    if (!body?.publicKey || !body?.signature) {
      return c.json(
        { ok: false, error: "publicKey and signature are required." },
        400,
      );
    }

    let platform = undefined;
    if (body.platform) {
      const parsed = parsePlatform(body.platform);
      if (!parsed) {
        return c.json({ ok: false, error: "Unsupported platform." }, 400);
      }
      platform = parsed;
    }

    const result = await proveChatVerificationRequest(c.env.DB, {
      id,
      publicKey: body.publicKey,
      fullPublicKey: body.fullPublicKey,
      platform,
      handle: body.handle,
      signature: body.signature,
      origin: getOrigin(c),
      scrapeCreatorsApiKey: c.env.SCRAPECREATORS_API_KEY,
      fetcher,
    });

    if (!result.ok) {
      return c.json({ ok: false, error: result.error }, result.status);
    }
    return c.json(result);
  });

  app.all("/api/*", (c) => c.json({ ok: false, error: "Not found" }, 404));

  const renderSpaWithMeta = async (
    c: Context<{ Bindings: Env }>,
    meta: SocialMeta,
    cacheControl: string,
  ): Promise<Response> => {
    if (!c.env.ASSETS) {
      return c.text("NoAuth worker running", 200);
    }
    const indexUrl = new URL("/", c.req.url);
    const assetRes = await c.env.ASSETS.fetch(
      new Request(indexUrl.toString(), {
        method: "GET",
        headers: { accept: "text/html" },
      }),
    );
    if (!assetRes.ok) {
      return assetRes;
    }
    const baseHtml = await assetRes.text();
    const html = applySocialMetaToHtml(baseHtml, meta);
    const headers = new Headers(assetRes.headers);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", cacheControl);
    headers.delete("content-length");
    headers.delete("etag");
    return new Response(c.req.method === "HEAD" ? null : html, {
      status: 200,
      headers,
    });
  };

  app.on(["GET", "HEAD"], "/docs", (c) =>
    renderSpaWithMeta(
      c,
      buildDocsPageMeta(getOrigin(c)),
      "public, max-age=0, must-revalidate",
    ),
  );

  app.on(["GET", "HEAD"], "/docs/*", (c) =>
    renderSpaWithMeta(
      c,
      buildDocsPageMeta(getOrigin(c)),
      "public, max-age=0, must-revalidate",
    ),
  );

  app.on(["GET", "HEAD"], "/verify", (c) =>
    renderSpaWithMeta(
      c,
      buildVerifyPageMeta(getOrigin(c)),
      "public, max-age=0, must-revalidate",
    ),
  );

  app.on(["GET", "HEAD"], "/verify/*", (c) =>
    renderSpaWithMeta(
      c,
      buildVerifyPageMeta(getOrigin(c)),
      "public, max-age=0, must-revalidate",
    ),
  );

  const handleChatCheckPage = async (c: Context<{ Bindings: Env }>) => {
    const id = c.req.param("id") ?? "";
    const origin = getOrigin(c);
    const result = await getChatVerificationById(c.env.DB, { id, origin }).catch(
      () => null,
    );
    const meta = buildChatCheckMeta(
      origin,
      id,
      result && result.ok ? result.check : null,
    );
    return renderSpaWithMeta(c, meta, "no-store");
  };

  app.on(["GET", "HEAD"], "/v/:id", handleChatCheckPage);
  app.on(["GET", "HEAD"], "/v/:id/", handleChatCheckPage);

  app.on(["GET", "HEAD"], "/auth", (c) =>
    renderSpaWithMeta(
      c,
      buildAuthPageMeta(getOrigin(c), c.req.query("app")),
      "no-store",
    ),
  );

  app.on(["GET", "HEAD"], "/auth/*", (c) =>
    renderSpaWithMeta(
      c,
      buildAuthPageMeta(getOrigin(c), c.req.query("app")),
      "no-store",
    ),
  );

  app.get("*", async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text("NoAuth worker running", 200);
  });

  return app;
};

const app = createApp();

export default app;
