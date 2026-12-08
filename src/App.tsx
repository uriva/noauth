import { useCallback, useEffect, useState } from "react";
import {
  ChevronDown,
  Code2,
  Eye,
  Github,
  KeyRound,
  Loader2,
  MessageCircle,
  Moon,
  Search,
  Sun,
} from "lucide-react";
import {
  loadOrCreateKeypair,
  type StoredPQKeypair,
} from "./lib/clientCrypto";
import { AuthPage } from "./components/AuthPage";
import { ChatVerifyPage } from "./components/ChatVerifyPage";
import { DeveloperSection } from "./components/DeveloperSection";
import { LookupPanel } from "./components/LookupPanel";
import {
  VerifiedIdentityCard,
  type Platform,
  type UnifiedIdentity,
} from "./components/PlatformUI";
import { VerifyFlow } from "./components/VerifyFlow";

type Theme = "light" | "dark";
type ActiveSection = "setup" | "lookup" | "developers";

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

function getInitialSection(): ActiveSection {
  if (typeof window === "undefined") return "setup";
  const hash = window.location.hash.replace(/^#/, "").toLowerCase();
  if (hash === "developers" || hash === "api") return "developers";
  if (hash === "lookup") return "lookup";
  return "setup";
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/",
  );
  const [section, setSection] = useState<ActiveSection>(getInitialSection);
  const [openInfo, setOpenInfo] = useState<"how" | "use-cases" | null>(null);
  const [keypair, setKeypair] = useState<StoredPQKeypair | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [unified, setUnified] = useState<UnifiedIdentity | null>(null);
  const [showCardPreview, setShowCardPreview] = useState(false);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    const onHashChange = () => setSection(getInitialSection());
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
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

  const openChatVerify = (platform?: Platform, handle?: string) => {
    const qs = new URLSearchParams();
    if (platform) qs.set("platform", platform);
    if (handle) qs.set("handle", handle);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    navigate(`/verify${suffix}`);
  };

  const openSection = (next: ActiveSection) => {
    setSection(next);
    if (typeof window !== "undefined") {
      const hash = next === "setup" ? "" : `#${next}`;
      window.history.replaceState({}, "", `/${hash}`);
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    if (pathname === "/verify" || pathname.startsWith("/verify/")) {
      document.title = "Verify who you're talking to — NoAuth";
    } else if (pathname === "/auth" || pathname.startsWith("/auth/")) {
      const appName = new URLSearchParams(window.location.search)
        .get("app")
        ?.trim();
      document.title = appName
        ? `Sign in to ${appName} — NoAuth`
        : "Sign in with NoAuth";
    } else if (!/^\/v\/[A-Za-z0-9_-]{6,32}\/?$/.test(pathname)) {
      document.title =
        "NoAuth — Put a tag in your bio. Prove it's you everywhere.";
    }
  }, [pathname]);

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
        onRefreshUnified={(pk) => {
          void loadUnifiedForKey(pk);
        }}
        onNavigateHome={() => navigate("/")}
        onNavigateVerify={(query) =>
          navigate(query ? `/verify?${query}` : "/verify")
        }
      />
    );
  }

  const chatCheckMatch = pathname.match(/^\/v\/([A-Za-z0-9_-]{6,32})\/?$/);
  if (
    chatCheckMatch ||
    pathname === "/verify" ||
    pathname.startsWith("/verify/")
  ) {
    return (
      <ChatVerifyPage
        theme={theme}
        onToggleTheme={toggleTheme}
        checkIdFromRoute={chatCheckMatch ? chatCheckMatch[1] : null}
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
        onNavigateVerify={(query) =>
          navigate(query ? `/verify?${query}` : "/verify")
        }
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
            navigate("/");
            openSection("setup");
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
            href="/verify"
            onClick={(e) => {
              e.preventDefault();
              navigate("/verify");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Verify chat</span>
          </a>
          <button
            type="button"
            onClick={() => openSection("developers")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              section === "developers"
                ? "border-black dark:border-white text-black dark:text-white"
                : "border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>API</span>
          </button>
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

      <main className="w-full max-w-xl mx-auto flex-1 px-6 py-10 space-y-8">
        {/* Crisp Hero */}
        <section className="space-y-4">
          <p className="text-xs font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Free · Open source
          </p>
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-[#0a0a0a] dark:text-white">
            Put a tag in your bio. Prove it&apos;s you everywhere.
          </h1>
          <p className="text-base text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-lg">
            Add one short tag to your Instagram, X, Facebook, or LinkedIn bio.
            Then sign in to apps, or prove in a chat that the profile is
            really yours. Free and open source.
          </p>

          <div>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() =>
                  setOpenInfo((v) => (v === "how" ? null : "how"))
                }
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

            {openInfo === "how" && (
              <div className="mt-3 space-y-2.5 animate-fade-in">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {[
                    {
                      step: "01",
                      title: "Add the tag",
                      body: "Copy your tag into your bio on Instagram, X, Facebook, or LinkedIn.",
                    },
                    {
                      step: "02",
                      title: "Back it up",
                      body: "Scan a code with your Authenticator app, so you can sign in from any device.",
                    },
                    {
                      step: "03",
                      title: "Sign in or send proof",
                      body: "Apps check you in one step, or send a proof link in WhatsApp and DMs.",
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
                      Authenticator backup: a TOTP code unlocks an
                      AES-256-GCM encrypted backup of your key.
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
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 animate-fade-in">
                {[
                  {
                    step: "01",
                    title: "Spot chat impersonators",
                    body: "Talking to someone on WhatsApp or DMs? Send a one-time link from /verify to confirm they really own the X, Instagram, Facebook, or LinkedIn profile they claim.",
                  },
                  {
                    step: "02",
                    title: "Stop freemium abuse",
                    body: "Give users free quota without getting abused by fake or disposable emails. Tying sign-in to real social accounts stops throwaway farming without requiring credit cards.",
                  },
                  {
                    step: "03",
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

        {/* Progressive Disclosure Mode Switcher — one focused workflow at a time */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
          {(
            [
              { id: "setup", label: "My key", icon: KeyRound },
              { id: "lookup", label: "Check someone", icon: Search },
              { id: "developers", label: "Developers", icon: Code2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => openSection(tab.id)}
                className={`inline-flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl text-xs font-medium transition-all cursor-pointer ${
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

        {/* Active Panel */}
        {section === "setup" && (
          <section
            id="setup"
            className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 animate-fade-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
                  Set up your identity
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Link your profiles, then back them up with your
                  Authenticator app.
                </p>
              </div>
              {unified && unified.profiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCardPreview((v) => !v)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{showCardPreview ? "Hide card" : "Preview"}</span>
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
                <span>Getting your tag ready…</span>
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
                  }}
                  onRefreshUnified={(pk) => {
                    void loadUnifiedForKey(pk);
                  }}
                />
              </>
            )}
          </section>
        )}

        {section === "lookup" && (
          <LookupPanel onOpenChatVerify={openChatVerify} />
        )}

        {section === "developers" && <DeveloperSection />}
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
