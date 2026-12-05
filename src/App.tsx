import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  Code2,
  Eye,
  KeyRound,
  Loader2,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import {
  loadOrCreateKeypair,
  type StoredKeypair,
} from "./lib/clientCrypto";
import { AuthPage } from "./components/AuthPage";
import { DeveloperSection } from "./components/DeveloperSection";
import { LookupPanel } from "./components/LookupPanel";
import {
  VerifiedIdentityCard,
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

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/",
  );
  const [keypair, setKeypair] = useState<StoredKeypair | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [unified, setUnified] = useState<UnifiedIdentity | null>(null);
  const [showCardPreview, setShowCardPreview] = useState(false);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = (to: string) => {
    if (window.location.pathname === to) return;
    window.history.pushState({}, "", to);
    setPathname(to);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    loadOrCreateKeypair()
      .then((kp) => {
        if (!cancelled) setKeypair(kp);
      })
      .catch((err) => {
        if (!cancelled) {
          setKeyError(
            err instanceof Error
              ? err.message
              : "Your browser does not support Web Crypto Ed25519 yet.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadUnifiedForKey = useCallback(async (publicKey: string) => {
    try {
      const res = await fetch(
        `/api/web/key/${encodeURIComponent(publicKey)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as UnifiedIdentity;
        setUnified(data);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (keypair) {
      void loadUnifiedForKey(keypair.publicKey);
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

  if (pathname === "/auth" || pathname.startsWith("/auth/")) {
    return (
      <AuthPage
        theme={theme}
        onToggleTheme={toggleTheme}
        keypair={keypair}
        unified={unified}
        onKeypairChange={(kp) => {
          setKeypair(kp);
          setUnified(null);
        }}
        onUnifiedChange={setUnified}
        onNavigateHome={() => navigate("/")}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col justify-between bg-white text-[#0a0a0a] dark:bg-[#0a0a0a] dark:text-neutral-100">
      {/* Header — matches Crush */}
      <header className="w-full max-w-xl mx-auto px-6 pt-8 flex items-center justify-between gap-3">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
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
            href="#lookup"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Lookup</span>
          </a>
          <a
            href="#developers"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium transition-colors"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>API</span>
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

      <main className="w-full max-w-xl mx-auto px-6 py-12 space-y-12">
        {/* Hero */}
        <section className="space-y-5">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Zero OAuth · Zero passwords · Zero gatekeepers
          </p>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#0a0a0a] dark:text-white">
            Put a public key in your bio. Sign in everywhere.
          </h1>
          <p className="text-base text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-lg">
            Drop one 50-character Ed25519 tag into your Instagram, X, Facebook,
            or LinkedIn bio. Any app can verify you own your real profiles
            without OAuth approvals, passwords, or email signups.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="#setup"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>Set up your key</span>
            </a>
            <a
              href="#developers"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-sm font-medium transition-colors"
            >
              <span>Use in your app</span>
              <ArrowDown className="w-4 h-4" />
            </a>
          </div>
        </section>

        {/* How it works for users (3 ultra-crisp steps) */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            {
              step: "01",
              title: "Generate a key",
              body: "Created locally in your browser using Web Crypto Ed25519. Your private key never leaves your device.",
            },
            {
              step: "02",
              title: "Drop it in your bio",
              body: "Paste your noauth:... tag into your IG, X, Facebook, or LinkedIn bio (or a quick public post).",
            },
            {
              step: "03",
              title: "Sign in anywhere",
              body: "Use the same key across all 4 networks. Apps like Crush verify your identity in 1 click.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-4 space-y-1.5"
            >
              <div className="font-mono-code text-[11px] text-neutral-400 dark:text-neutral-500">
                {item.step}
              </div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                {item.title}
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </section>

        {/* Interactive User Setup (exact Crush Swipe verification UX) */}
        <section
          id="setup"
          className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
                Link your social profiles
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Put the same tag in multiple profiles to bind them under one
                public identity — just like Crush Swipe.
              </p>
            </div>
            {unified && unified.profiles.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCardPreview((v) => !v)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{showCardPreview ? "Hide card" : "Preview card"}</span>
              </button>
            )}
          </div>

          {keyError ? (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
              {keyError}
            </div>
          ) : !keypair ? (
            <div className="flex items-center justify-center py-10 gap-2 text-xs text-neutral-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Generating local Ed25519 keypair…</span>
            </div>
          ) : (
            <>
              {showCardPreview && unified && unified.profiles.length > 0 && (
                <div className="max-w-sm mx-auto pt-1 pb-2 animate-fade-in">
                  <VerifiedIdentityCard identity={unified} />
                </div>
              )}

              <VerifyFlow
                keypair={keypair}
                unified={unified}
                onKeypairChange={(kp) => {
                  setKeypair(kp);
                  setUnified(null);
                  setShowCardPreview(false);
                }}
                onUnifiedChange={(next) => {
                  setUnified(next);
                  if (next.profiles.length > 0) setShowCardPreview(true);
                }}
              />
            </>
          )}
        </section>

        {/* Live Public Identity Lookup */}
        <LookupPanel />

        {/* Divider */}
        <div className="h-px bg-neutral-200 dark:bg-neutral-800" />

        {/* Developer Documentation + Email-gated Instant API Key */}
        <DeveloperSection />
      </main>

      <footer className="w-full max-w-xl mx-auto px-6 pb-8 text-xs text-neutral-400 dark:text-neutral-500 flex items-center justify-between gap-4 flex-wrap">
        <span>
          noauth.uriv.me · Built for{" "}
          <a
            href="https://crush.uriv.me"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors underline underline-offset-2"
          >
            Crush
          </a>{" "}
          &amp; the open web · Ed25519 in your bio
        </span>
        <span className="font-mono-code text-[11px]">noauth:ed25519</span>
      </footer>
    </div>
  );
}
