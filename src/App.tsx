import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronDown,
  Code2,
  Github,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Play,
  Plus,
  ShieldCheck,
  Sun,
  UserCheck,
} from "lucide-react";
import {
  decryptSecretBackup,
  extractImportPayloadFromHash,
  isEncryptedSecretBackup,
  loadStoredIdentity,
  saveStoredKeypair,
  signMessageWithIdentity,
  type ActiveIdentity,
  type StoredPQKeypair,
} from "./lib/clientCrypto";
import { getAuthEntryIntent } from "./lib/intent";
import { KeyImportForm } from "./components/DeviceTransferPanel";
import { ChatCheckCard, ChatVerifyPage } from "./components/ChatVerifyPage";
import { DocsPage } from "./components/DocsPage";
import { ExplainerVideoCard } from "./components/ExplainerVideoCard";
import { IdentityUnlockCard } from "./components/IdentityUnlockCard";
import {
  PlatformIcon,
  type UnifiedIdentity,
} from "./components/PlatformUI";
import { VerifyFlow } from "./components/VerifyFlow";

type Theme = "light" | "dark";

const THEME_STORAGE_KEY = "noauth-theme";

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore
  }
  if (document.documentElement.classList.contains("dark")) return "dark";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

const isAllowedRedirectUrl = (raw: string | null): URL | null => {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === "https:") return u;
    if (
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1")
    ) {
      return u;
    }
    return null;
  } catch {
    return null;
  }
};

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/",
  );
  const [openInfo, setOpenInfo] = useState<"video" | "how" | "use-cases" | null>(
    null,
  );
  const [homeView, setHomeView] = useState<"choose" | "prove" | "check">(() => {
    if (typeof window === "undefined") return "choose";
    const params = new URLSearchParams(window.location.search);
    if (params.get("setup") === "1") return "prove";
    if (params.get("c")) return "check";
    return "choose";
  });
  const [keypair, setKeypair] = useState<ActiveIdentity | null>(() =>
    typeof window !== "undefined" ? loadStoredIdentity() : null,
  );
  const [unified, setUnified] = useState<UnifiedIdentity | null>(null);
  const [loadingUnified, setLoadingUnified] = useState<boolean>(() =>
    Boolean(typeof window !== "undefined" && loadStoredIdentity()),
  );
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [pendingEncryptedPayload, setPendingEncryptedPayload] = useState<
    string | null
  >(null);
  const [transferPassphrase, setTransferPassphrase] = useState("");
  const [decryptingTransfer, setDecryptingTransfer] = useState(false);
  const [pendingTransferKeypair, setPendingTransferKeypair] =
    useState<StoredPQKeypair | null>(null);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  const navigate = (to: string) => {
    const target = new URL(to, window.location.origin);
    const current = window.location.pathname + window.location.search;
    const nextFull = target.pathname + target.search;
    if (current === nextFull) return;
    window.history.pushState({}, "", nextFull);
    setPathname(target.pathname);
    window.scrollTo({ top: 0 });
  };

  // Legacy landing hashes (#developers, #api) now live on /docs.
  useEffect(() => {
    if (pathname !== "/") return;
    const hash = window.location.hash.replace(/^#/, "").toLowerCase();
    if (hash === "developers" || hash === "api") navigate("/docs");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    if (pathname === "/docs" || pathname.startsWith("/docs/")) {
      document.title = "Developer docs — NoAuth";
    } else if (pathname === "/verify" || pathname.startsWith("/verify/")) {
      document.title = "Verify who you're talking to — NoAuth";
    } else if (pathname === "/auth" || pathname.startsWith("/auth/")) {
      const appName = new URLSearchParams(window.location.search)
        .get("app")
        ?.trim();
      document.title = appName
        ? `Sign in to ${appName} — NoAuth`
        : "Sign in with NoAuth";
    } else if (!/^\/v\/[A-Za-z0-9_-]{6,32}\/?$/.test(pathname)) {
      document.title = "NoAuth — Prove it's really you";
    }
  }, [pathname]);

  const applyIncomingKeypair = useCallback(
    async (incoming: StoredPQKeypair) => {
      const existingKp = loadStoredIdentity();
      if (existingKp && existingKp.publicKey === incoming.publicKey) {
        setTransferError(null);
        setTransferNotice("This account is already active on this device.");
        return;
      }
      // Only ask for confirmation if the device already holds a verified account.
      if (existingKp) {
        try {
          const checkRes = await fetch(
            `/api/web/key/${encodeURIComponent(existingKp.publicKey)}`,
          );
          if (checkRes.ok) {
            const existingUnified = (await checkRes.json()) as UnifiedIdentity;
            if (existingUnified.profiles.length > 0) {
              setTransferError(null);
              setPendingTransferKeypair(incoming);
              return;
            }
          }
        } catch {
          // If network check fails on a fresh device, proceed with import
        }
      }
      saveStoredKeypair(incoming);
      setKeypair(incoming);
      setUnified(null);
      setHomeView("prove");
      setTransferError(null);
      setTransferNotice("Account copied to this device.");
    },
    [],
  );

  const handleDecryptTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingEncryptedPayload) return;
    setTransferError(null);
    setDecryptingTransfer(true);
    try {
      const incoming = await decryptSecretBackup(
        pendingEncryptedPayload,
        transferPassphrase,
      );
      setPendingEncryptedPayload(null);
      setTransferPassphrase("");
      await applyIncomingKeypair(incoming);
    } catch (err) {
      setTransferError(
        err instanceof Error
          ? err.message
          : "Wrong passphrase or corrupted transfer QR.",
      );
    } finally {
      setDecryptingTransfer(false);
    }
  };

  useEffect(() => {
    const captureIncomingHashImport = () => {
      if (typeof window === "undefined") return;
      const payload = extractImportPayloadFromHash(window.location.hash);
      if (!payload) return;

      // Immediately strip the transfer fragment from the URL & browser history.
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );

      if (!isEncryptedSecretBackup(payload)) {
        setTransferError(
          "Unencrypted transfer links are not accepted. Generate a fresh encrypted QR on your other device.",
        );
        return;
      }

      setTransferError(null);
      setTransferNotice(null);
      setTransferPassphrase("");
      setPendingEncryptedPayload(payload);
    };

    captureIncomingHashImport();
    window.addEventListener("hashchange", captureIncomingHashImport);
    return () => {
      window.removeEventListener("hashchange", captureIncomingHashImport);
    };
  }, []);

  const loadUnifiedForKey = useCallback(async (publicKey: string) => {
    setLoadingUnified(true);
    try {
      const res = await fetch(
        `/api/web/key/${encodeURIComponent(publicKey)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as UnifiedIdentity;
        setUnified(data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingUnified(false);
    }
  }, []);

  useEffect(() => {
    if (keypair) {
      void loadUnifiedForKey(keypair.publicKey);
    } else {
      setLoadingUnified(false);
    }
  }, [keypair, loadUnifiedForKey]);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  const themeLabel =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  const isDocsRoute = pathname === "/docs" || pathname.startsWith("/docs/");
  const isAuthRoute = pathname === "/auth" || pathname.startsWith("/auth/");

  const chatCheckMatch = pathname.match(/^\/v\/([A-Za-z0-9_-]{6,32})\/?$/);
  if (chatCheckMatch) {
    return (
      <ChatVerifyPage
        theme={theme}
        onToggleTheme={toggleTheme}
        checkIdFromRoute={chatCheckMatch[1]}
        keypair={keypair}
        unified={unified}
        onKeypairChange={(kp) => {
          setKeypair(kp);
          setUnified(null);
        }}
        onUnifiedChange={setUnified}
        onRefreshUnified={(pk) => {
          void loadUnifiedForKey(pk);
        }}
        onNavigateHome={() => navigate("/")}
        onNavigateVerify={() => navigate("/")}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#0a0a0a] dark:bg-[#0a0a0a] dark:text-neutral-100">
      {/* Minimal Crush-style Header */}
      <header className="w-full max-w-xl mx-auto px-6 pt-8 flex items-center justify-between gap-3">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setHomeView("choose");
            navigate("/");
          }}
          className="inline-flex items-center gap-2"
        >
          <img
            src="/avatar.svg"
            alt="NoAuth"
            className="w-5 h-5 rounded-full dark:ring-1 dark:ring-white/15"
          />
          <span className="text-base font-semibold tracking-tight">noauth</span>
        </a>

        <div className="flex items-center gap-1.5">
          <a
            href="/docs"
            aria-current={isDocsRoute ? "page" : undefined}
            onClick={(e) => {
              e.preventDefault();
              navigate("/docs");
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
              isDocsRoute
                ? "border-black bg-black text-white dark:border-white dark:bg-white dark:text-[#0a0a0a]"
                : "border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Docs</span>
          </a>
          <a
            href="https://github.com/uriva/noauth"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open source on GitHub"
            title="Open source on GitHub"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white transition-colors"
          >
            <Github className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </a>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={themeLabel}
            title={themeLabel}
            className="inline-flex items-center justify-center p-1.5 rounded-full text-neutral-400 hover:text-black hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-900 transition-colors cursor-pointer"
          >
            {theme === "dark" ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </header>

      <main
        className={`w-full max-w-xl mx-auto flex-1 px-6 py-10 space-y-8 ${
          isDocsRoute ? "" : "flex flex-col justify-center sm:pb-20"
        }`}
      >
        {pendingEncryptedPayload && (
          <form
            onSubmit={handleDecryptTransfer}
            className="rounded-2xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50/90 dark:bg-[#141414] p-4 space-y-3 animate-fade-in"
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
                <Lock className="w-3.5 h-3.5" />
                <span>Unlock transferred account</span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Enter the transfer passphrase shown on your other device to
                decrypt this key locally. Nothing is sent to the server.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                value={transferPassphrase}
                onChange={(e) => {
                  setTransferPassphrase(e.target.value);
                  setTransferError(null);
                }}
                placeholder="Enter transfer passphrase"
                required
                autoFocus
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:font-sans placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white"
              />
              <button
                type="submit"
                disabled={decryptingTransfer}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer disabled:opacity-60 shrink-0"
              >
                {decryptingTransfer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Decrypt</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingEncryptedPayload(null);
                  setTransferPassphrase("");
                  setTransferError(null);
                }}
                className="px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {pendingTransferKeypair && (
          <div className="rounded-2xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-3 animate-fade-in">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-950 dark:text-amber-100">
                Replace account on this device?
              </div>
              <p className="text-xs text-amber-900/80 dark:text-amber-200/80 leading-relaxed">
                This device already has verified profiles linked. Replacing it
                will switch this browser to the account from the QR code.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  saveStoredKeypair(pendingTransferKeypair);
                  setKeypair(pendingTransferKeypair);
                  setUnified(null);
                  setPendingTransferKeypair(null);
                  setTransferNotice("Account copied to this device.");
                }}
                className="px-3.5 py-1.5 rounded-full bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer"
              >
                Replace account
              </button>
              <button
                type="button"
                onClick={() => setPendingTransferKeypair(null)}
                className="px-3.5 py-1.5 rounded-full border border-amber-300 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {transferNotice && (
          <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200 animate-fade-in">
            <div className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{transferNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setTransferNotice(null)}
              className="text-[11px] underline underline-offset-2 cursor-pointer hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}

        {transferError && (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300 animate-fade-in">
            <span>{transferError}</span>
            <button
              type="button"
              onClick={() => setTransferError(null)}
              className="text-[11px] underline underline-offset-2 cursor-pointer hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        )}

        {isDocsRoute ? (
          <DocsPage />
        ) : isAuthRoute ? (
          <div className="w-full max-w-md mx-auto">
            <AuthSection
              keypair={keypair}
              unified={unified}
              onKeypairChange={(kp) => {
                setKeypair(kp);
                setUnified(null);
              }}
              onUnifiedChange={setUnified}
              onRefreshUnified={(pk) => {
                void loadUnifiedForKey(pk);
              }}
              onNavigateHome={() => navigate("/")}
              onNavigateVerify={() => navigate("/")}
            />
          </div>
        ) : (
          <>
        {/* Crisp Hero */}
        <section className="space-y-4">
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#0a0a0a] dark:text-white">
            Prove it&apos;s really you
          </h1>

          <div>
            <div className="flex items-center flex-wrap gap-4">
              <button
                type="button"
                onClick={() =>
                  setOpenInfo((v) => (v === "video" ? null : "video"))
                }
                aria-expanded={openInfo === "video"}
                className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  openInfo === "video"
                    ? "text-black dark:text-white"
                    : "text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white"
                }`}
              >
                <Play className="w-3 h-3 fill-current" />
                <span>Watch explainer</span>
                <span className="font-mono-code text-[10px] text-neutral-400 dark:text-neutral-500">
                  1:06
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    openInfo === "video" ? "rotate-180" : ""
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenInfo((v) => (v === "how" ? null : "how"))
                }
                aria-expanded={openInfo === "how"}
                className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                  openInfo === "how"
                    ? "text-black dark:text-white"
                    : "text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white"
                }`}
              >
                <span>How it works</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    openInfo === "how" ? "rotate-180" : ""
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  setOpenInfo((v) => (v === "use-cases" ? null : "use-cases"))
                }
                aria-expanded={openInfo === "use-cases"}
                className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                  openInfo === "use-cases"
                    ? "text-black dark:text-white"
                    : "text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white"
                }`}
              >
                <span>Use cases</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    openInfo === "use-cases" ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>

            {openInfo === "video" && <ExplainerVideoCard />}

            {openInfo === "how" && (
              <div className="mt-3 space-y-2.5 animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      step: "01",
                      title: "Set up your key",
                      body: "Link an Instagram, X, Facebook, or LinkedIn profile with a short tag — or share your personal key directly with family and friends.",
                    },
                    {
                      step: "02",
                      title: "Passkey-protected",
                      body: "Your private key is derived on demand from your passkey (WebAuthn PRF) — nothing secret is stored in browser storage, and it syncs across your devices.",
                    },
                    {
                      step: "03",
                      title: "Confirm in seconds",
                      body: "Tap a one-time link or enter a 6-digit code read aloud on a call, or sign in to apps in one click.",
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#111111] p-3.5 space-y-1"
                    >
                      <div className="font-mono-code text-[11px] text-neutral-400 dark:text-neutral-500">
                        {item.step}
                      </div>
                      <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                        {item.title}
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>
                <details className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#111111] p-3.5">
                  <summary className="text-xs font-semibold text-neutral-900 dark:text-white cursor-pointer">
                    Technical details
                  </summary>
                  <ul className="mt-2 space-y-1.5 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed list-disc pl-4">
                    <li>
                      Hybrid post-quantum key (ML-DSA-65, NIST FIPS 204, plus
                      Ed25519), generated in your browser. Both signatures
                      must verify.
                    </li>
                    <li>
                      Your tag is 54 characters:{" "}
                      <span className="font-mono-code">noauth:pq1:…</span>
                    </li>
                    <li>
                      Passkey-gated keys (WebAuthn PRF): your ML-DSA-65 +
                      Ed25519 seeds are derived in memory via HKDF on Face ID /
                      Touch ID / security key and wiped right after signing — no
                      plaintext private key is stored in localStorage.
                      Cross-ecosystem transfer uses a locally AES-256-GCM
                      (PBKDF2-SHA-256) encrypted QR inside the URL fragment.
                    </li>
                    <li>
                      Developers: free API key by email.{" "}
                      <span className="font-mono-code">
                        GET /api/identity/:platform/:handle
                      </span>{" "}
                      and{" "}
                      <span className="font-mono-code">POST /api/verify</span>{" "}
                      return authentication status only, never profile data.
                    </li>
                    <li>
                      Self-host on Cloudflare Workers + D1. MIT licensed.
                      Source:{" "}
                      <a
                        href="https://github.com/uriva/noauth"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 hover:text-black dark:hover:text-white"
                      >
                        github.com/uriva/noauth
                      </a>
                    </li>
                  </ul>
                </details>
              </div>
            )}

            {openInfo === "use-cases" && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 animate-fade-in">
                {[
                  {
                    step: "01",
                    title: "Beat voice cloning & deepfakes",
                    body: "AI can clone a voice from seconds of audio or deepfake a video call. Send a one-time link or read a 6-digit code aloud on the call — only the real person holding their key can pass.",
                  },
                  {
                    step: "02",
                    title: "Spot chat impersonators",
                    body: "Talking to someone on WhatsApp or DMs? Create a one-time check below to confirm they really own the X, Instagram, Facebook, or LinkedIn profile they claim.",
                  },
                  {
                    step: "03",
                    title: "Stop freemium abuse",
                    body: "Give users free quota without getting abused by fake or disposable emails. Tying sign-in to real social accounts stops throwaway farming without requiring credit cards.",
                  },
                  {
                    step: "04",
                    title: "Social verification",
                    body: "Let users prove they own an Instagram, X, Facebook, or LinkedIn handle without OAuth apps, API approvals, or platform lock-in.",
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#111111] p-3.5 space-y-1"
                  >
                    <div className="font-mono-code text-[11px] text-neutral-400 dark:text-neutral-500">
                      {item.step}
                    </div>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                      {item.title}
                    </div>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {homeView === "choose" ? (
          <section className="space-y-3 animate-fade-in">
            <button
              type="button"
              onClick={() => setHomeView("prove")}
              className="w-full text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-6 hover:border-black dark:hover:border-white transition-colors cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-center gap-3 text-lg sm:text-xl font-semibold text-neutral-900 dark:text-white">
                    <ShieldCheck className="w-6 h-6 shrink-0" />
                    <span>Prove your identity</span>
                  </div>
                  {unified && unified.profiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {unified.profiles.map((p) => (
                        <span
                          key={`${p.platform}:${p.handle}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-sm font-medium text-emerald-700 dark:text-emerald-400"
                        >
                          <PlatformIcon
                            platform={p.platform}
                            className="w-3.5 h-3.5 shrink-0"
                          />
                          <span>{p.display}</span>
                          <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <ArrowRight className="w-5 h-5 text-neutral-400 group-hover:text-black dark:group-hover:text-white transition-colors shrink-0" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setHomeView("check")}
              className="w-full text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-6 hover:border-black dark:hover:border-white transition-colors cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-lg sm:text-xl font-semibold text-neutral-900 dark:text-white">
                  <UserCheck className="w-6 h-6 shrink-0" />
                  <span>Check someone else</span>
                </div>
                <ArrowRight className="w-5 h-5 text-neutral-400 group-hover:text-black dark:group-hover:text-white transition-colors shrink-0" />
              </div>
            </button>
          </section>
        ) : homeView === "check" ? (
          <div className="space-y-4 animate-fade-in">
            <button
              type="button"
              onClick={() => setHomeView("choose")}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <ChatCheckCard
              onOpenCheck={(id) => navigate(`/v/${encodeURIComponent(id)}`)}
            />
          </div>
        ) : (
          <div className="space-y-4 animate-fade-in">
            <button
              type="button"
              onClick={() => setHomeView("choose")}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <section
              id="setup"
              className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-6 space-y-5"
            >
              {!keypair ? (
                <IdentityUnlockCard
                  allowPhoneHandoff
                  onReady={(id) => {
                    setKeypair(id);
                    setUnified(null);
                  }}
                />
              ) : loadingUnified && !unified ? (
                <div className="flex items-center justify-center py-10 gap-2 text-sm text-neutral-400">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Loading…</span>
                </div>
              ) : (
                <VerifyFlow
                  keypair={keypair}
                  unified={unified}
                  onKeypairChange={(kp) => {
                    setKeypair(kp);
                    setUnified(null);
                  }}
                  onUnifiedChange={(next) => {
                    setUnified(next);
                  }}
                  onRefreshUnified={(pk) => {
                    void loadUnifiedForKey(pk);
                  }}
                />
              )}
            </section>
          </div>
        )}

          </>
        )}
      </main>

      <footer className="w-full max-w-xl mx-auto px-6 pb-8 text-xs text-neutral-400 dark:text-neutral-500 flex items-center justify-between gap-4 flex-wrap">
        <span>
          noauth.uriv.me · Free forever ·{" "}
          <a
            href="https://github.com/uriva/noauth"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors underline underline-offset-2"
          >
            Open source (MIT)
          </a>{" "}
          · Built for{" "}
          <a
            href="https://crush.uriv.me"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors underline underline-offset-2"
          >
            Crush
          </a>{" "}
          &amp; the open web
        </span>
      </footer>
    </div>
  );
}

function AuthSection({
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  onRefreshUnified,
  onNavigateHome,
  onNavigateVerify,
}: {
  keypair: ActiveIdentity | null;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: ActiveIdentity) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  onRefreshUnified: (publicKey: string) => void;
  onNavigateHome: () => void;
  onNavigateVerify?: (query?: string) => void;
}) {
  const params =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();

  const hasAppRequest = getAuthEntryIntent(params) === "prove";
  const hasExplicitApp = Boolean(params.get("app")?.trim());
  const appName = params.get("app")?.trim() || "An application";
  const challenge =
    params.get("challenge")?.trim() ||
    `Sign in with NoAuth\nissuedAt: ${new Date().toISOString()}`;
  const mode = params.get("mode") === "popup" ? "popup" : "redirect";
  const redirectUrl = isAllowedRedirectUrl(params.get("redirect"));
  const requireProfile = params.get("requireProfile") !== "0";

  const [signing, setSigning] = useState(false);
  const [signedResult, setSignedResult] = useState<{
    publicKey: string;
    algorithm: string;
    signature: string;
    challenge: string;
    platform?: string;
    handle?: string;
  } | null>(null);
  const [setupMode, setSetupMode] = useState<"verify" | "import">("verify");
  const [showAddMore, setShowAddMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bare /auth visits first pick a side (prove mine vs check someone).
  // App-redirected visits already know: they are here to prove.
  const [intent, setIntent] = useState<"choose" | "prove">(
    hasAppRequest ? "prove" : "choose",
  );
  const [selectedProfileIdx, setSelectedProfileIdx] = useState(0);

  const profiles = unified?.profiles ?? [];
  const hasVerifiedProfile = profiles.length > 0;
  const selectedProfile = profiles[selectedProfileIdx] ?? profiles[0] ?? null;

  const navigateVerify = (query?: string) => {
    if (onNavigateVerify) {
      onNavigateVerify(query);
    } else {
      window.location.href = query ? `/verify?${query}` : "/verify";
    }
  };

  const handleApprove = async () => {
    if (!keypair) return;
    setError(null);
    setSigning(true);
    try {
      const signature = await signMessageWithIdentity(keypair, challenge);
      const payload = {
        type: "noauth:auth",
        ok: true,
        publicKey: keypair.publicKey,
        algorithm: keypair.algorithm,
        postQuantum: true,
        signature,
        challenge,
        platform: selectedProfile?.platform ?? null,
        handle: selectedProfile?.handle ?? null,
        linkedProfiles: profiles.map((p) => ({
          platform: p.platform,
          handle: p.handle,
          display: p.display,
          url: p.url,
        })),
      };

      if (mode === "popup" && window.opener) {
        const targetOrigin = redirectUrl ? redirectUrl.origin : "*";
        window.opener.postMessage(payload, targetOrigin);
        window.close();
        return;
      }

      if (redirectUrl) {
        const dest = new URL(redirectUrl.toString());
        dest.searchParams.set("publicKey", keypair.publicKey);
        dest.searchParams.set("signature", signature);
        dest.searchParams.set("challenge", challenge);
        if (selectedProfile) {
          dest.searchParams.set("platform", selectedProfile.platform);
          dest.searchParams.set("handle", selectedProfile.handle);
        }
        window.location.href = dest.toString();
        return;
      }

      setSignedResult({
        publicKey: keypair.publicKey,
        algorithm: keypair.algorithm,
        signature: `${signature.slice(0, 64)}… (${signature.length} chars)`,
        challenge,
        platform: selectedProfile?.platform,
        handle: selectedProfile?.handle,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not sign challenge.",
      );
    } finally {
      setSigning(false);
    }
  };

  return (
    <div className="animate-fade-in">
        {intent === "choose" ? (
          <div className="space-y-5 animate-fade-in">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
                What do you want to do?
              </h1>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setIntent("prove")}
                className="w-full text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-4 space-y-1 hover:border-black dark:hover:border-white transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  Provide proof of my profile
                </span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  Sign in to an app
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigateVerify()}
                className="w-full text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-4 space-y-1 hover:border-black dark:hover:border-white transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  I want proof of a profile
                </span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  Check someone else
                </span>
              </button>
            </div>
          </div>
        ) : !keypair ? (
          <div className="space-y-5 animate-fade-in">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
                {hasExplicitApp
                  ? `${appName} wants to verify your identity`
                  : "Prove who you are"}
              </h1>
              {redirectUrl && (
                <p className="text-xs font-mono-code text-neutral-500 dark:text-neutral-400">
                  → {redirectUrl.host}
                </p>
              )}
              {!hasAppRequest && (
                <button
                  type="button"
                  onClick={() => setIntent("choose")}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Other options</span>
                </button>
              )}
            </div>

            <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
              <IdentityUnlockCard
                compact
                preferUnlock
                onReady={onKeypairChange}
              />
              <details className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80">
                <summary className="text-xs font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer">
                  Or import an encrypted transfer link / backup
                </summary>
                <div className="mt-2.5">
                  <KeyImportForm onImported={onKeypairChange} />
                </div>
              </details>
            </section>
          </div>
        ) : signedResult ? (
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-semibold">
              <Check className="w-4 h-4" />
              <span>Signed</span>
            </div>
            <pre className="rounded-xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 p-3 font-mono-code text-[11px] overflow-x-auto">
              {JSON.stringify(signedResult, null, 2)}
            </pre>
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to NoAuth</span>
            </button>
          </section>
        ) : (
          <div className="space-y-5">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
                {hasExplicitApp
                  ? `${appName} wants to verify your identity`
                  : "Prove who you are"}
              </h1>
              {redirectUrl && (
                <p className="text-xs font-mono-code text-neutral-500 dark:text-neutral-400">
                  → {redirectUrl.host}
                </p>
              )}
              {!hasAppRequest && (
                <button
                  type="button"
                  onClick={() => setIntent("choose")}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Other options</span>
                </button>
              )}
            </div>

            {hasVerifiedProfile && !showAddMore ? (
              <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                <div className="space-y-2">
                  <div className="text-[11px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
                    Profile to prove
                  </div>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Profile to prove">
                    {profiles.map((p, idx) => {
                      const selected = p === selectedProfile;
                      return (
                        <button
                          key={`${p.platform}-${p.handle}`}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setSelectedProfileIdx(idx)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                            selected
                              ? "border-black dark:border-white bg-black text-white dark:bg-white dark:text-[#0a0a0a]"
                              : "border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 hover:border-black dark:hover:border-white"
                          }`}
                        >
                          <PlatformIcon
                            platform={p.platform}
                            className="w-3.5 h-3.5"
                          />
                          <span>{p.display}</span>
                          <BadgeCheck
                            className={`w-3.5 h-3.5 ${selected ? "" : "text-sky-500"}`}
                          />
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setSetupMode("verify");
                        setShowAddMore(true);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-neutral-300 dark:border-neutral-700 text-xs text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add profile</span>
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">
                    {error}
                  </p>
                )}

                <button
                  type="button"
                  disabled={signing}
                  onClick={handleApprove}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {signing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>
                    {selectedProfile
                      ? hasExplicitApp
                        ? `Prove ${selectedProfile.display} to ${appName}`
                        : `Sign & prove ${selectedProfile.display}`
                      : `Sign & continue to ${appName}`}
                  </span>
                </button>
              </section>
            ) : (
              <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex p-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() => setSetupMode("verify")}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        setupMode === "verify"
                          ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                          : "text-neutral-500 hover:text-black dark:hover:text-white"
                      }`}
                    >
                      Link a profile
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupMode("import")}
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        setupMode === "import"
                          ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                          : "text-neutral-500 hover:text-black dark:hover:text-white"
                      }`}
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Import key</span>
                    </button>
                  </div>

                  {hasVerifiedProfile && (
                    <button
                      type="button"
                      onClick={() => setShowAddMore(false)}
                      className="text-xs text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      Done
                    </button>
                  )}
                </div>

                {setupMode === "import" ? (
                  <div className="space-y-2.5">
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      Already set up NoAuth on another device? Scan its
                      encrypted transfer QR, or paste your encrypted transfer
                      link or secret backup below.
                    </p>
                    <KeyImportForm
                      onImported={(imported) => {
                        onKeypairChange(imported);
                        setShowAddMore(false);
                      }}
                    />
                  </div>
                ) : (
                  <VerifyFlow
                    keypair={keypair}
                    unified={unified}
                    onKeypairChange={onKeypairChange}
                    onUnifiedChange={(next) => {
                      onUnifiedChange(next);
                      if (next.profiles.length > 0) setShowAddMore(false);
                    }}
                    onRefreshUnified={onRefreshUnified}
                    compact
                  />
                )}

                {!requireProfile && (
                  <button
                    type="button"
                    onClick={handleApprove}
                    className="w-full text-center text-xs text-neutral-400 hover:text-black dark:hover:text-white underline underline-offset-2 cursor-pointer"
                  >
                    Sign without a linked social profile
                  </button>
                )}
              </section>
            )}
          </div>
        )}
    </div>
  );
}
