import { Client, normalisingConnect } from "tunnelfetch";

export interface ProxyConfig {
  login: string;
  password: string;
  domain?: string;
}

const DEFAULT_PROXY_DOMAIN = "gw.dataimpulse.com:823";
const MAX_PROXY_BODY_BYTES = 4 * 1024 * 1024; // 4 MB

export const buildProxyUrl = (config: ProxyConfig): string => {
  const rawDomain = (config.domain?.trim() || DEFAULT_PROXY_DOMAIN).replace(
    /^https?:\/\//i,
    "",
  );
  const [host, portStr] = rawDomain.split(":");
  const port = portStr ? parseInt(portStr, 10) : 823;
  const safeHost = host || "gw.dataimpulse.com";
  const safePort = Number.isFinite(port) && port > 0 ? port : 823;
  return `http://${encodeURIComponent(config.login)}:${encodeURIComponent(config.password)}@${safeHost}:${safePort}`;
};

export const createResidentialProxyFetcher = (
  config: ProxyConfig,
): typeof fetch => {
  const proxyUrl = buildProxyUrl(config);

  return (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    let client: Client | null = null;
    try {
      const socketsMod = (await import("cloudflare:sockets")) as {
        connect: Parameters<typeof normalisingConnect>[0];
      };
      const connect = normalisingConnect(socketsMod.connect);

      client = new Client({
        connect,
        proxy: proxyUrl,
        keepAlive: false,
        maxBodyBytes: MAX_PROXY_BODY_BYTES,
        timeouts: {
          connectMs: 6_000,
          handshakeMs: 6_000,
          headersMs: 10_000,
          idleMs: 8_000,
          totalMs: 15_000,
        },
      });

      const res = await client.fetch(input, init);
      const status = res.status;
      const headers = new Headers(res.headers);
      headers.delete("content-encoding");
      headers.delete("content-length");
      if (status === 204 || status === 304 || (status >= 300 && status < 400)) {
        await res.body?.cancel().catch(() => {});
        return new Response(null, { status, headers });
      }
      const bytes = await res.arrayBuffer();
      return new Response(bytes, { status, headers });
    } catch (err) {
      console.warn(
        `[proxyFetch] failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw err;
    } finally {
      await client?.close().catch(() => {});
    }
  }) as typeof fetch;
};

export const getProxyFetcherFromEnv = (env: {
  DATAIMPULSE_LOGIN?: string;
  DATAIMPULSE_PASSWORD?: string;
  DATAIMPULSE_DOMAIN?: string;
}): typeof fetch | undefined => {
  const login = env.DATAIMPULSE_LOGIN?.trim();
  const password = env.DATAIMPULSE_PASSWORD?.trim();
  if (!login || !password) return undefined;
  return createResidentialProxyFetcher({
    login,
    password,
    domain: env.DATAIMPULSE_DOMAIN,
  });
};
