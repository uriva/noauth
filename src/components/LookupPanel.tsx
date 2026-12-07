import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Copy,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import {
  ALL_PLATFORMS,
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type PublicLinkedProfile,
} from "./PlatformUI";

interface LookupResponse {
  ok: boolean;
  found?: boolean;
  authenticated?: boolean;
  platform?: Platform;
  handle?: string;
  display?: string;
  url?: string;
  publicKey?: string | null;
  algorithm?: "ml-dsa-65+ed25519" | "ed25519";
  postQuantum?: boolean;
  bioTag?: string;
  source?: "bio" | "post";
  verifiedAt?: number;
  cached?: boolean;
  reason?: string;
  error?: string;
  linkedProfiles?: PublicLinkedProfile[];
}

export function LookupPanel({
  onOpenChatVerify,
}: {
  onOpenChatVerify?: (platform?: Platform, handle?: string) => void;
}) {
  const [platform, setPlatform] = useState<Platform>("twitter");
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LookupResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const runLookup = async (refresh = false) => {
    const cleaned = handle.trim();
    if (!cleaned) return;
    setBusy(true);
    setError(null);
    try {
      const qs = refresh ? "?refresh=1" : "";
      const res = await fetch(
        `/api/web/lookup/${encodeURIComponent(platform)}/${encodeURIComponent(cleaned)}${qs}`,
      );
      const data = (await res.json()) as LookupResponse;
      if (!res.ok || !data.ok) {
        setError(data.error || "Lookup failed.");
        setResult(null);
        return;
      }
      setResult(data);
    } catch {
      setError("Network error while looking up identity.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(false);
  };

  const copyKey = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <section
      id="lookup"
      className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4"
    >
      {onOpenChatVerify && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-[#151515] p-3.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <MessageCircle className="w-4 h-4 text-neutral-700 dark:text-neutral-200 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                Talking to someone on WhatsApp or DMs?
              </div>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Send a one-time link to prove they actually own the profile they
                claim.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenChatVerify(
                handle.trim() ? platform : undefined,
                handle.trim() || undefined,
              )
            }
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium shrink-0 transition-colors cursor-pointer"
          >
            <span>Verify in chat</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
            Check someone&apos;s public identity
          </h2>
          <span className="font-mono-code text-[11px] text-neutral-400 dark:text-neutral-500">
            GET /api/identity/:platform/:handle
          </span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Works live even if they never visited NoAuth — as long as their bio
          has a <span className="font-mono-code">noauth:</span> public key.
        </p>
      </div>

      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
        {ALL_PLATFORMS.map((p) => {
          const active = platform === p;
          return (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPlatform(p);
                setResult(null);
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                active
                  ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                  : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              <PlatformIcon platform={p} className="w-3.5 h-3.5 shrink-0" />
              <span>{PLATFORM_META[p].shortLabel}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder={PLATFORM_META[platform].placeholder}
          required
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer shrink-0"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Search className="w-3.5 h-3.5" />
          )}
          <span>Lookup</span>
        </button>
      </form>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      )}

      {result && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-3.5 space-y-3 animate-fade-in">
          {result.found && result.publicKey ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-700 flex items-center justify-center shrink-0">
                    <PlatformIcon
                      platform={result.platform ?? platform}
                      className="w-4 h-4 text-neutral-800 dark:text-neutral-200"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                        {result.display}
                      </span>
                      <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 flex-wrap">
                      <span>Authenticated via {result.source}</span>
                      {result.postQuantum && (
                        <>
                          <span>·</span>
                          <span className="font-mono-code text-[11px]">
                            ML-DSA-65 + Ed25519
                          </span>
                        </>
                      )}
                      {result.cached && <span>(cached)</span>}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runLookup(true)}
                  title="Force live re-check"
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#0b0b0b] border border-neutral-200/80 dark:border-neutral-800 px-2.5 py-2">
                <code className="font-mono-code text-[11px] text-neutral-900 dark:text-neutral-100 truncate">
                  {result.bioTag || `noauth:${result.publicKey}`}
                </code>
                <button
                  type="button"
                  onClick={() => copyKey(result.publicKey!)}
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer shrink-0"
                >
                  {copiedKey ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedKey ? "Copied" : "Copy key"}</span>
                </button>
              </div>

              {result.linkedProfiles && result.linkedProfiles.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {result.linkedProfiles.map((lp) => (
                    <a
                      key={`${lp.platform}-${lp.handle}`}
                      href={lp.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-800 text-[11px] font-medium text-neutral-700 dark:text-neutral-200 hover:border-black dark:hover:border-white transition-colors"
                    >
                      <PlatformIcon platform={lp.platform} className="w-3 h-3" />
                      <span>{lp.display}</span>
                      <ArrowUpRight className="w-2.5 h-2.5 opacity-60" />
                    </a>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-1">
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                No NoAuth public key found for {result.display}
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                {result.reason === "profile_private_or_unreachable"
                  ? "This profile appears private or unreachable without logging in."
                  : "Their bio doesn't contain a noauth: key yet."}
              </p>
            </div>
          )}

          <div className="pt-1 border-t border-neutral-200/70 dark:border-neutral-800/80 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setShowJson((v) => !v)}
              className="text-[11px] font-mono-code text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
            >
              {showJson ? "Hide raw JSON" : "View raw JSON"}
            </button>
          </div>

          {showJson && (
            <pre className="rounded-lg bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 p-3 font-mono-code text-[11px] text-neutral-700 dark:text-neutral-300 overflow-x-auto max-h-64">
              {JSON.stringify(result, null, 2)}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
