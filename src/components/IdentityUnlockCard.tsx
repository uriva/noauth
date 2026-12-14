import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Fingerprint, KeyRound, Loader2, Smartphone } from "lucide-react";
import {
  createPasskeyIdentity,
  generatePQKeypair,
  isPlatformPasskeyAvailable,
  isWebAuthnSupported,
  PrfUnsupportedError,
  saveStoredIdentity,
  unlockPasskeyIdentity,
  type ActiveIdentity,
} from "../lib/clientCrypto";
import { detectDeviceKind } from "../lib/device";

/**
 * Dead-simple, device-aware onboarding card:
 * - On desktop (outside /auth or /v/:id): recommends scanning a quick QR to
 *   set up on your phone (where Face ID / fingerprint and social apps live),
 *   with a single fallback button to set up on this computer.
 * - On mobile (or inside /auth and /v/:id): one primary button that creates a
 *   passkey automatically (and silently falls back to a browser key if PRF is
 *   unavailable), plus a quiet link for returning users.
 */
export function IdentityUnlockCard({
  onReady,
  compact = false,
  preferUnlock = false,
  allowPhoneHandoff = false,
}: {
  onReady: (identity: ActiveIdentity) => void;
  compact?: boolean;
  preferUnlock?: boolean;
  allowPhoneHandoff?: boolean;
}) {
  const device = detectDeviceKind();
  const isDesktop = device === "desktop";
  const showPhoneFirst = allowPhoneHandoff && isDesktop && !preferUnlock;

  const [busy, setBusy] = useState<"create" | "unlock" | "local" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showLocalFallback, setShowLocalFallback] = useState(false);
  const [phoneQrUrl, setPhoneQrUrl] = useState<string>("");
  const [platformPasskey, setPlatformPasskey] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void isPlatformPasskeyAvailable().then((ok) => {
      if (!cancelled) setPlatformPasskey(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://noauth.uriv.me";
  const mobileSetupUrl = `${origin.replace(/\/+$/, "")}/?setup=1`;

  useEffect(() => {
    if (!showPhoneFirst) return;
    let cancelled = false;
    void QRCode.toString(mobileSetupUrl, {
      type: "svg",
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((svg) => {
        if (!cancelled) {
          setPhoneQrUrl(
            `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
          );
        }
      })
      .catch(() => {
        // ignore QR errors
      });
    return () => {
      cancelled = true;
    };
  }, [showPhoneFirst, mobileSetupUrl]);

  const createLocalKey = async () => {
    const kp = await generatePQKeypair();
    saveStoredIdentity(kp);
    onReady(kp);
  };

  const handleCreate = async () => {
    setError(null);
    setBusy("create");
    try {
      const hasPlatform =
        platformPasskey ?? (await isPlatformPasskeyAvailable());
      if (!hasPlatform) {
        await createLocalKey();
        return;
      }
      const id = await createPasskeyIdentity();
      onReady(id);
    } catch (err) {
      if (err instanceof PrfUnsupportedError) {
        // Seamlessly fall back to a browser key without making the user think.
        try {
          await createLocalKey();
          return;
        } catch (localErr) {
          setError(
            localErr instanceof Error
              ? localErr.message
              : "Could not create your key in this browser.",
          );
          return;
        }
      }
      setShowLocalFallback(true);
      setError(
        err instanceof Error ? err.message : "Could not create passkey.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handleUnlock = async () => {
    setError(null);
    setBusy("unlock");
    try {
      const id = await unlockPasskeyIdentity();
      onReady(id);
    } catch (err) {
      if (err instanceof PrfUnsupportedError) {
        setShowLocalFallback(true);
      }
      setError(
        err instanceof Error ? err.message : "Could not unlock passkey.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handleLocalOnly = async () => {
    setError(null);
    setBusy("local");
    try {
      await createLocalKey();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not create your key in this browser.",
      );
    } finally {
      setBusy(null);
    }
  };

  const biometricLabel =
    device === "ios"
      ? "Face ID or Touch ID"
      : device === "android"
        ? "your phone's passkey"
        : "your passkey";

  if (showPhoneFirst) {
    return (
      <div className="space-y-4 animate-fade-in">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="w-36 h-36 rounded-xl bg-white p-1.5 border border-neutral-200 shrink-0 flex items-center justify-center overflow-hidden">
            {phoneQrUrl ? (
              <img
                src={phoneQrUrl}
                alt="Open NoAuth setup on your phone"
                className="w-full h-full block object-contain"
              />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
            )}
          </div>

          <div className="space-y-1.5 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
              <Smartphone className="w-3.5 h-3.5" />
              <span>Easiest: set up on your phone</span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              {platformPasskey === false
                ? "Scan with your phone's camera to save your key with Face ID or fingerprint (this browser has no built-in passkey)."
                : "Scan with your phone's camera. Your key saves with Face ID or fingerprint, and your social apps are already right there."}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleCreate}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === "create" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Fingerprint className="w-3.5 h-3.5" />
            )}
            <span>Set up on this computer instead</span>
          </button>

          {platformPasskey !== false && isWebAuthnSupported() && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleUnlock}
              className="text-xs text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white underline underline-offset-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy === "unlock"
                ? "Unlocking…"
                : "Already set up? Unlock with passkey"}
            </button>
          )}
        </div>

        {error && (
          <div className="space-y-1.5">
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            {showLocalFallback && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleLocalOnly}
                className="text-xs font-medium text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white underline underline-offset-2 cursor-pointer"
              >
                {busy === "local"
                  ? "Creating key…"
                  : "Continue without passkey"}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`${
        compact
          ? "space-y-3"
          : "rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5"
      } animate-fade-in`}
    >
      <div className="space-y-1">
        <div className="text-sm font-semibold text-neutral-900 dark:text-white">
          {preferUnlock
            ? "Unlock your NoAuth key"
            : "Step 1 · Create your key"}
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          {preferUnlock
            ? `Tap below to unlock with ${biometricLabel}. New here? You can set up in 30 seconds.`
            : `Saved automatically with ${biometricLabel}. No passwords or accounts.`}
        </p>
      </div>

      <button
        type="button"
        disabled={busy !== null}
        onClick={preferUnlock ? handleUnlock : handleCreate}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
      >
        {busy === (preferUnlock ? "unlock" : "create") ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Fingerprint className="w-4 h-4" />
        )}
        <span>
          {preferUnlock ? "Unlock with passkey" : "Create my key"}
        </span>
      </button>

      {error && (
        <div className="space-y-1.5">
          <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
            {error}
          </p>
          {showLocalFallback && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleLocalOnly}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white underline underline-offset-2 cursor-pointer"
            >
              <KeyRound className="w-3 h-3" />
              <span>
                {busy === "local"
                  ? "Creating key…"
                  : "Continue without passkey"}
              </span>
            </button>
          )}
        </div>
      )}

      {isWebAuthnSupported() && (
        <div className="text-center pt-0.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={preferUnlock ? handleCreate : handleUnlock}
            className="text-xs text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white underline underline-offset-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {preferUnlock
              ? busy === "create"
                ? "Creating key…"
                : "First time? Create a new key"
              : busy === "unlock"
                ? "Unlocking…"
                : "Already set up? Unlock with passkey"}
          </button>
        </div>
      )}
    </div>
  );
}
