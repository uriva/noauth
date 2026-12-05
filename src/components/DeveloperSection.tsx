import { useEffect, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  Terminal,
} from "lucide-react";

const DEV_KEY_STORAGE = "noauth-dev-apikey-v1";

function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d0d0d] overflow-hidden">
      <div className="px-3 py-1.5 border-b border-neutral-200/70 dark:border-neutral-800/80 flex items-center justify-between text-[11px] text-neutral-400 dark:text-neutral-500">
        <span className="font-mono-code">{label || "snippet"}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 font-mono-code text-[11px] leading-relaxed text-neutral-800 dark:text-neutral-200 overflow-x-auto">
        {code}
      </pre>
    </div>
  );
}

export function DeveloperSection() {
  const [email, setEmail] = useState("");
  const [appName, setAppName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(DEV_KEY_STORAGE);
    } catch {
      return null;
    }
  });
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [activeTab, setActiveTab] = useState<"lookup" | "auth" | "verify">(
    "lookup",
  );
  const [demoCallback, setDemoCallback] = useState<Record<
    string,
    unknown
  > | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://noauth.uriv.me";
  const displayKey = apiKey || "na_live_YOUR_API_KEY";

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data && event.data.type === "noauth:auth") {
        setDemoCallback(event.data as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/developers/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          appName: appName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        apiKey?: string;
        email?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.apiKey) {
        setError(data.error || "Could not issue API key.");
        return;
      }
      setApiKey(data.apiKey);
      setRegisteredEmail(data.email || email.trim());
      try {
        window.localStorage.setItem(DEV_KEY_STORAGE, data.apiKey);
      } catch {
        // ignore
      }
      setEmail("");
      setAppName("");
    } catch {
      setError("Network error while registering API key.");
    } finally {
      setBusy(false);
    }
  };

  const copyApiKey = async () => {
    if (!apiKey) return;
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      // ignore
    }
  };

  const launchAuthDemo = () => {
    setDemoCallback(null);
    const nonce = Math.random().toString(36).slice(2, 12);
    const challenge = `Sign in to Demo App\nnonce: ${nonce}\nissuedAt: ${new Date().toISOString()}`;
    const url = `${origin}/auth?app=Demo+App&challenge=${encodeURIComponent(challenge)}&mode=popup`;
    window.open(url, "noauth-popup", "width=460,height=720");
  };

  const lookupSnippet = `# 1. Resolve someone's public key + profile from IG / X / FB / LinkedIn
curl "${origin}/api/identity/twitter/uriv" \\
  -H "X-API-Key: ${displayKey}"

# 2. Fetch ALL linked social profiles sharing the same public key
curl "${origin}/api/key/<43-char-publicKey>" \\
  -H "X-API-Key: ${displayKey}"`;

  const authSnippet = `// Drop-in "Sign in with NoAuth" (replaces custom social verification in Crush!)
const challenge = \`Sign in to crush.uriv.me\\nnonce: \${crypto.randomUUID()}\`;
const authUrl = new URL("${origin}/auth");
authUrl.searchParams.set("app", "Crush");
authUrl.searchParams.set("challenge", challenge);
authUrl.searchParams.set("redirect", "https://crush.uriv.me/api/auth/callback");

// Redirect user (or open with mode=popup and listen for window "message")
window.location.href = authUrl.toString();

// Callback receives:
// ?publicKey=...&signature=...&challenge=...&platform=twitter&handle=uriv`;

  const verifySnippet = `// Option A: Verify signature + profile ownership via NoAuth API
const res = await fetch("${origin}/api/verify", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "${displayKey}",
  },
  body: JSON.stringify({
    platform: "twitter",
    handle: "uriv",
    message: challenge,
    signature,
  }),
});
const { verified, publicKey, unified } = await res.json();
// unified.profiles -> every verified IG / X / FB / LinkedIn for this user!

// Option B: Verify Ed25519 locally in Web Crypto (zero runtime trust!)
const key = await crypto.subtle.importKey("raw", b64urlDecode(publicKey), { name: "Ed25519" }, false, ["verify"]);
const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, b64urlDecode(signature), new TextEncoder().encode(challenge));`;

  return (
    <section id="developers" className="space-y-5">
      <div className="space-y-1.5">
        <p className="text-xs font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
          For app developers
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
          Drop OAuth and custom scrapers — verify real identities in 1 API call.
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Register your email for an instant free API key. We only use it to
          email you if endpoints or response formats ever change.
        </p>
      </div>

      {/* API Key Registration Card */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
            <Mail className="w-4 h-4" />
            <span>Get your API key</span>
          </div>
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Free · Instant · Email only for breaking-change alerts
          </span>
        </div>

        {apiKey ? (
          <div className="space-y-3 animate-fade-in">
            <div className="rounded-xl bg-neutral-50 dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-neutral-400 dark:text-neutral-500 mb-0.5">
                  Your X-API-Key {registeredEmail ? `(${registeredEmail})` : ""}
                </div>
                <code className="font-mono-code text-xs text-black dark:text-white break-all">
                  {apiKey}
                </code>
              </div>
              <button
                type="button"
                onClick={copyApiKey}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium shrink-0 cursor-pointer"
              >
                {copiedKey ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <span>
                Your key is now pre-filled in all code snippets below.
              </span>
              <button
                type="button"
                onClick={() => {
                  setApiKey(null);
                  setRegisteredEmail(null);
                  try {
                    window.localStorage.removeItem(DEV_KEY_STORAGE);
                  } catch {
                    // ignore
                  }
                }}
                className="text-neutral-400 hover:text-black dark:hover:text-white underline underline-offset-2 cursor-pointer shrink-0 ml-2"
              >
                Issue another
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRegister} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@yourapp.com"
                required
                className="sm:col-span-3 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
              />
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="App name (optional)"
                className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>Get instant API key</span>
            </button>
          </form>
        )}
      </div>

      {/* API Reference & Integration Tabs */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
          {(
            [
              { id: "lookup", label: "1. Lookup API", icon: Terminal },
              { id: "auth", label: "2. /auth Sign-in", icon: ExternalLink },
              { id: "verify", label: "3. Verify Sig", icon: Code2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                    : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === "lookup" && (
          <div className="space-y-3">
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Query any Instagram, X/Twitter, Facebook, or LinkedIn handle to
              get their verified Ed25519 public key, profile photo, clean bio,
              highlights, and every other social profile linked to the same key.
              Add <span className="font-mono-code">?refresh=1</span> to force a
              live bio re-check.
            </p>
            <CodeBlock label="bash · curl" code={lookupSnippet} />
          </div>
        )}

        {activeTab === "auth" && (
          <div className="space-y-3">
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Send users to <span className="font-mono-code">/auth</span> with a
              random challenge. If they already set up NoAuth, sign-in is 1
              click. If not, NoAuth walks them through pasting their key in
              their bio, signs your challenge locally with Ed25519, and returns
              them to your app.
            </p>
            <CodeBlock label="typescript · sign-in flow" code={authSnippet} />
            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={launchAuthDemo}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Try /auth popup right now</span>
              </button>
              <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                Signs a live challenge with your local key
              </span>
            </div>
            {demoCallback && (
              <div className="space-y-1.5 animate-fade-in">
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  Signed callback received from /auth popup:
                </div>
                <pre className="rounded-xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 p-3 font-mono-code text-[11px] text-neutral-700 dark:text-neutral-300 overflow-x-auto">
                  {JSON.stringify(demoCallback, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {activeTab === "verify" && (
          <div className="space-y-3">
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Verify the signed challenge either via{" "}
              <span className="font-mono-code">POST /api/verify</span> (which
              checks both the Ed25519 signature and the live social profile
              binding) or directly in your own backend with native Web Crypto.
            </p>
            <CodeBlock label="typescript · backend verification" code={verifySnippet} />
          </div>
        )}

        {/* Endpoint cheat sheet */}
        <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 grid grid-cols-1 gap-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2 font-mono-code">
            <span className="text-neutral-800 dark:text-neutral-200">
              POST /api/developers/register
            </span>
            <span className="text-neutral-400 dark:text-neutral-500">
              email → API key
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono-code">
            <span className="text-neutral-800 dark:text-neutral-200">
              GET /api/identity/:platform/:handle
            </span>
            <span className="text-neutral-400 dark:text-neutral-500">
              handle → public key + profile
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono-code">
            <span className="text-neutral-800 dark:text-neutral-200">
              GET /api/key/:publicKey
            </span>
            <span className="text-neutral-400 dark:text-neutral-500">
              key → all linked profiles
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 font-mono-code">
            <span className="text-neutral-800 dark:text-neutral-200">
              POST /api/verify
            </span>
            <span className="text-neutral-400 dark:text-neutral-500">
              verify Ed25519 signature
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
