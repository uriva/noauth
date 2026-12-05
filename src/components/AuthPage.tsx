import { useState } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Loader2,
  Moon,
  Plus,
  ShieldCheck,
  Smartphone,
  Sun,
} from "lucide-react";
import {
  signMessageWithKeypair,
  type StoredPQKeypair,
} from "../lib/clientCrypto";
import { AuthenticatorUnlockForm } from "./AuthenticatorPanel";
import { PlatformIcon, type UnifiedIdentity } from "./PlatformUI";
import { VerifyFlow } from "./VerifyFlow";

type Theme = "light" | "dark";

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

export function AuthPage({
  theme,
  onToggleTheme,
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  onRefreshUnified,
  onNavigateHome,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  keypair: StoredPQKeypair | null;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: StoredPQKeypair) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  onRefreshUnified: (publicKey: string) => void;
  onNavigateHome: () => void;
}) {
  const params =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();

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
  const [setupMode, setSetupMode] = useState<"verify" | "authenticator">(
    "verify",
  );
  const [showAddMore, setShowAddMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const profiles = unified?.profiles ?? [];
  const hasVerifiedProfile = profiles.length > 0;
  const primaryProfile = profiles[0] ?? null;

  const handleApprove = async () => {
    if (!keypair) return;
    setError(null);
    setSigning(true);
    try {
      const signature = await signMessageWithKeypair(keypair, challenge);
      const payload = {
        type: "noauth:auth",
        ok: true,
        publicKey: keypair.publicKey,
        algorithm: keypair.algorithm,
        postQuantum: true,
        signature,
        challenge,
        platform: primaryProfile?.platform ?? null,
        handle: primaryProfile?.handle ?? null,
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
        if (primaryProfile) {
          dest.searchParams.set("platform", primaryProfile.platform);
          dest.searchParams.set("handle", primaryProfile.handle);
        }
        window.location.href = dest.toString();
        return;
      }

      setSignedResult({
        publicKey: keypair.publicKey,
        algorithm: keypair.algorithm,
        signature: `${signature.slice(0, 64)}… (${signature.length} chars)`,
        challenge,
        platform: primaryProfile?.platform,
        handle: primaryProfile?.handle,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not sign challenge.",
      );
    } finally {
      setSigning(false);
    }
  };

  const themeLabel =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  return (
    <div className="min-h-screen flex flex-col justify-between bg-white text-[#0a0a0a] dark:bg-[#0a0a0a] dark:text-neutral-100">
      <header className="w-full max-w-md mx-auto px-5 pt-6 pb-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onNavigateHome}
          className="inline-flex items-center gap-2 text-base font-semibold tracking-tight hover:opacity-80 transition-opacity cursor-pointer"
        >
          <img
            src="/avatar.svg"
            alt="NoAuth"
            className="w-5 h-5 rounded-full dark:ring-1 dark:ring-white/15"
          />
          <span>noauth</span>
          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400">
            sign in
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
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
      </header>

      <main className="w-full max-w-md mx-auto px-5 py-8 flex-1 flex flex-col justify-center">
        {!keypair ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-neutral-400">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-xs">Loading post-quantum key…</span>
          </div>
        ) : signedResult ? (
          <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-sm font-semibold">
              <Check className="w-4 h-4" />
              <span>Post-quantum challenge signed</span>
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
              <p className="text-xs font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                Post-quantum sign-in
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white">
                {appName} wants to verify your identity
              </h1>
              {redirectUrl && (
                <p className="text-xs font-mono-code text-neutral-500 dark:text-neutral-400">
                  → {redirectUrl.host}
                </p>
              )}
            </div>

            {hasVerifiedProfile && !showAddMore ? (
              <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                <div className="space-y-2">
                  <div className="text-[11px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
                    Verified profiles on this key
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profiles.map((p) => (
                      <span
                        key={`${p.platform}-${p.handle}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-medium"
                      >
                        <PlatformIcon
                          platform={p.platform}
                          className="w-3.5 h-3.5"
                        />
                        <span>{p.display}</span>
                        <BadgeCheck className="w-3.5 h-3.5 text-sky-500" />
                      </span>
                    ))}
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
                  <span>Sign &amp; continue to {appName}</span>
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
                      New device / bio
                    </button>
                    <button
                      type="button"
                      onClick={() => setSetupMode("authenticator")}
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        setupMode === "authenticator"
                          ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                          : "text-neutral-500 hover:text-black dark:hover:text-white"
                      }`}
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>Authenticator</span>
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

                {setupMode === "authenticator" ? (
                  <AuthenticatorUnlockForm
                    onUnlocked={({
                      keypair: unlockedKp,
                      unified: unlockedUnified,
                    }) => {
                      onKeypairChange(unlockedKp);
                      onUnifiedChange(unlockedUnified);
                      setShowAddMore(false);
                    }}
                  />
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
      </main>

      <footer className="w-full max-w-md mx-auto px-5 pb-6 text-[11px] text-neutral-400 dark:text-neutral-500 text-center">
        Post-quantum ML-DSA-65 + Ed25519 · Free forever · Private key stays local
      </footer>
    </div>
  );
}
