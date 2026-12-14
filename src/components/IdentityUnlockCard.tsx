import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ArrowLeft, Fingerprint, KeyRound, Loader2, Plus } from "lucide-react";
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
 * One simple question, big readable text:
 * "Do you already have a passkey?" -> [I have a passkey] / [Set up new]
 *
 * On desktop without built-in biometrics (e.g. Linux), "Set up new" offers a
 * quick phone QR first plus a one-click option to set up on this computer.
 */
export function IdentityUnlockCard({
  onReady,
  allowPhoneHandoff = false,
}: {
  onReady: (identity: ActiveIdentity) => void;
  compact?: boolean;
  preferUnlock?: boolean;
  allowPhoneHandoff?: boolean;
}) {
  const isDesktop = detectDeviceKind() === "desktop";
  const [step, setStep] = useState<"ask" | "phone-handoff">("ask");
  const [busy, setBusy] = useState<"create" | "unlock" | "local" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showLocalFallback, setShowLocalFallback] = useState(false);
  const [phoneQrUrl, setPhoneQrUrl] = useState<string>("");
  const [platformPasskey, setPlatformPasskey] = useState<boolean | null>(null);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://noauth.uriv.me";
  const mobileSetupUrl = `${origin.replace(/\/+$/, "")}/?setup=1`;

  useEffect(() => {
    let cancelled = false;
    void isPlatformPasskeyAvailable().then((ok) => {
      if (!cancelled) setPlatformPasskey(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step !== "phone-handoff") return;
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
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [step, mobileSetupUrl]);

  const createLocalKey = async () => {
    const kp = await generatePQKeypair();
    saveStoredIdentity(kp);
    onReady(kp);
  };

  const handleSetUpNew = async () => {
    setError(null);
    const hasPlatform =
      platformPasskey ?? (await isPlatformPasskeyAvailable());

    // On desktop without built-in passkeys, offer the phone QR first.
    if (allowPhoneHandoff && isDesktop && !hasPlatform && step === "ask") {
      setStep("phone-handoff");
      return;
    }

    setBusy("create");
    try {
      if (!hasPlatform) {
        await createLocalKey();
        return;
      }
      const id = await createPasskeyIdentity();
      onReady(id);
    } catch (err) {
      if (err instanceof PrfUnsupportedError) {
        try {
          await createLocalKey();
          return;
        } catch (localErr) {
          setError(
            localErr instanceof Error
              ? localErr.message
              : "Could not create your key.",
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
        err instanceof Error ? err.message : "Could not create your key.",
      );
    } finally {
      setBusy(null);
    }
  };

  if (step === "phone-handoff") {
    return (
      <div className="space-y-5 animate-fade-in">
        <button
          type="button"
          onClick={() => {
            setStep("ask");
            setError(null);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
          Scan with your phone
        </h2>

        <div className="flex justify-center">
          <div className="w-52 h-52 rounded-2xl bg-white p-2 border border-neutral-200 flex items-center justify-center overflow-hidden">
            {phoneQrUrl ? (
              <img
                src={phoneQrUrl}
                alt="Open NoAuth setup on your phone"
                className="w-full h-full block object-contain"
              />
            ) : (
              <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={busy !== null}
          onClick={handleLocalOnly}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-2xl border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-base font-medium text-neutral-900 dark:text-white transition-colors disabled:opacity-60 cursor-pointer"
        >
          {busy === "local" ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <KeyRound className="w-4 h-4" />
          )}
          <span>Set up on this computer instead</span>
        </button>

        {error && (
          <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
        Do you already have a passkey?
      </h2>

      <div className="space-y-3">
        {isWebAuthnSupported() && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleUnlock}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-4 rounded-2xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-base font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === "unlock" ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Fingerprint className="w-5 h-5" />
            )}
            <span>I have a passkey</span>
          </button>
        )}

        <button
          type="button"
          disabled={busy !== null}
          onClick={handleSetUpNew}
          className={`w-full inline-flex items-center justify-center gap-2.5 px-5 py-4 rounded-2xl text-base font-medium transition-colors disabled:opacity-60 cursor-pointer ${
            isWebAuthnSupported()
              ? "border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-neutral-900 dark:text-white"
              : "bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200"
          }`}
        >
          {busy === "create" ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Plus className="w-5 h-5" />
          )}
          <span>Set up new</span>
        </button>
      </div>

      {error && (
        <div className="space-y-2">
          <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
          {showLocalFallback && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={handleLocalOnly}
              className="text-sm font-medium text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white underline underline-offset-4 cursor-pointer"
            >
              {busy === "local" ? "Setting up…" : "Continue without passkey"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
