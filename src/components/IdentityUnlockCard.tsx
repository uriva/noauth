import { useState } from "react";
import { Fingerprint, KeyRound, Loader2 } from "lucide-react";
import {
  createPasskeyIdentity,
  generatePQKeypair,
  isWebAuthnSupported,
  PrfUnsupportedError,
  saveStoredIdentity,
  unlockPasskeyIdentity,
  type ActiveIdentity,
} from "../lib/clientCrypto";

/**
 * First-run / recovery onboarding card for Passkey (WebAuthn PRF) identities.
 * Requires a user click so the OS biometric/passkey prompt fires cleanly on
 * demand, and falls back to a browser-local key when PRF isn't supported.
 */
export function IdentityUnlockCard({
  onReady,
  compact = false,
  preferUnlock = false,
}: {
  onReady: (identity: ActiveIdentity) => void;
  compact?: boolean;
  preferUnlock?: boolean;
}) {
  const webAuthnAvailable = isWebAuthnSupported();
  const [busy, setBusy] = useState<"create" | "unlock" | "local" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prfUnsupported, setPrfUnsupported] = useState(!webAuthnAvailable);

  const handleCreatePasskey = async () => {
    setError(null);
    setBusy("create");
    try {
      const id = await createPasskeyIdentity();
      onReady(id);
    } catch (err) {
      if (err instanceof PrfUnsupportedError) {
        setPrfUnsupported(true);
      }
      setError(
        err instanceof Error ? err.message : "Could not create passkey.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handleUnlockPasskey = async () => {
    setError(null);
    setBusy("unlock");
    try {
      const id = await unlockPasskeyIdentity();
      onReady(id);
    } catch (err) {
      if (err instanceof PrfUnsupportedError) {
        setPrfUnsupported(true);
      }
      setError(
        err instanceof Error ? err.message : "Could not unlock passkey.",
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCreateLocal = async () => {
    setError(null);
    setBusy("local");
    try {
      const kp = await generatePQKeypair();
      saveStoredIdentity(kp);
      onReady(kp);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Your browser does not support Web Crypto Ed25519 yet.",
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={`${
        compact
          ? "space-y-3"
          : "rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5"
      } animate-fade-in`}
    >
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
          <Fingerprint className="w-3.5 h-3.5" />
          <span>
            {preferUnlock
              ? "Unlock or create your post-quantum passkey"
              : "Set up your post-quantum passkey"}
          </span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Your ML-DSA-65 + Ed25519 key is derived on demand via Face ID, Touch
          ID, or security key (WebAuthn PRF). Nothing secret is stored in
          browser storage, and it syncs across your devices.
        </p>
      </div>

      {webAuthnAvailable && !prfUnsupported && (
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            disabled={busy !== null}
            onClick={preferUnlock ? handleUnlockPasskey : handleCreatePasskey}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === (preferUnlock ? "unlock" : "create") ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Fingerprint className="w-3.5 h-3.5" />
            )}
            <span>
              {preferUnlock
                ? "Unlock existing passkey"
                : "Create passkey identity"}
            </span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={preferUnlock ? handleCreatePasskey : handleUnlockPasskey}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-700 dark:text-neutral-200 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === (preferUnlock ? "create" : "unlock") ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            <span>
              {preferUnlock
                ? "Create new passkey"
                : "Unlock existing passkey"}
            </span>
          </button>
        </div>
      )}

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
          {error}
        </p>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        {prfUnsupported ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleCreateLocal}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === "local" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <KeyRound className="w-3.5 h-3.5" />
            )}
            <span>Continue with browser-only key</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleCreateLocal}
            className="text-[11px] text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 underline underline-offset-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy === "local"
              ? "Generating browser key…"
              : "Use a browser-only key instead"}
          </button>
        )}
      </div>
    </div>
  );
}
