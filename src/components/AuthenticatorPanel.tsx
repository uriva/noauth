import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Loader2,
  QrCode,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import {
  buildOtpAuthUri,
  formatSecretBackup,
  generateTotpSecretBase32,
  importSecretBackup,
  signMessageWithKeypair,
  type StoredPQKeypair,
} from "../lib/clientCrypto";
import {
  ALL_PLATFORMS,
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type UnifiedIdentity,
} from "./PlatformUI";

/**
 * Displays a scannable SVG QR code for Google Authenticator / Apple Passwords / 1Password / Authy
 * and encrypts the user's post-quantum key backup into an AES-256-GCM vault unlocked by their 6-digit TOTP.
 */
export function AuthenticatorPairPanel({
  keypair,
  unified,
  onPaired,
}: {
  keypair: StoredPQKeypair;
  unified: UnifiedIdentity | null;
  onPaired: () => void;
}) {
  const [secretBase32, setSecretBase32] = useState<string>(() =>
    generateTotpSecretBase32(),
  );
  const [qrSvg, setQrSvg] = useState<string>("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [pairedNow, setPairedNow] = useState(false);

  const accountLabel =
    unified?.profiles[0]?.handle || keypair.publicKey.slice(0, 10);
  const otpUri = buildOtpAuthUri(secretBase32, accountLabel);
  const alreadyPaired = Boolean(unified?.hasAuthenticator) || pairedNow;

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(otpUri, {
      type: "svg",
      margin: 1,
      width: 184,
      color: { dark: "#0a0a0a", light: "#ffffff" },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [otpUri]);

  const copyManualSecret = async () => {
    try {
      await navigator.clipboard.writeText(secretBase32);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleConfirmPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const timestamp = Date.now();
      const message = `noauth:totp:enroll:${keypair.publicKey}:${timestamp}`;
      const signature = await signMessageWithKeypair(keypair, message);

      const res = await fetch("/api/web/totp/enroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey: keypair.publicKey,
          fullPublicKey: keypair.fullPublicKey,
          secretBackup: formatSecretBackup(keypair),
          totpSecretBase32: secretBase32,
          code: code.trim(),
          timestamp,
          signature,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || "Could not pair Authenticator app.");
        return;
      }
      setPairedNow(true);
      setCode("");
      onPaired();
    } catch {
      setError("Network error while pairing Authenticator app.");
    } finally {
      setBusy(false);
    }
  };

  if (alreadyPaired) {
    return (
      <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3.5 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200">
        <div className="flex items-center gap-2 min-w-0">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="leading-snug">
            Authenticator app paired — you can unlock your post-quantum key on
            any phone or browser with a 6-digit code.
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setSecretBase32(generateTotpSecretBase32());
            setPairedNow(false);
            setError(null);
          }}
          className="text-[11px] underline underline-offset-2 shrink-0 cursor-pointer hover:opacity-80"
        >
          Re-pair
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5 animate-fade-in">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
          <QrCode className="w-3.5 h-3.5" />
          <span>Scan with your Authenticator app</span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Works with Google Authenticator, Apple Passwords, 1Password, Authy,
          and Bitwarden. Lets you sign in on any device with a 6-digit code
          without copying keys.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div
          className="w-[184px] h-[184px] rounded-2xl bg-white p-2 border border-neutral-200 shrink-0 flex items-center justify-center overflow-hidden"
          dangerouslySetInnerHTML={{ __html: qrSvg }}
        />

        <div className="flex-1 w-full space-y-3 min-w-0">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
              <span>Or enter setup key manually</span>
              <button
                type="button"
                onClick={copyManualSecret}
                className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-black dark:text-neutral-300 dark:hover:text-white cursor-pointer"
              >
                {copiedSecret ? (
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
            <div className="rounded-lg bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 px-2.5 py-1.5 font-mono-code text-[11px] tracking-wider text-neutral-900 dark:text-neutral-100 break-all select-all">
              {secretBase32}
            </div>
          </div>

          <form onSubmit={handleConfirmPair} className="space-y-2">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ""))}
              placeholder="Enter 6-digit code"
              required
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-sm tracking-[0.22em] text-center text-neutral-900 dark:text-neutral-100 placeholder:tracking-normal placeholder:font-sans placeholder:text-xs placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white"
            />
            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400 leading-snug">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>Confirm &amp; pair Authenticator</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

/**
 * Unlocks an existing user's post-quantum keypair on a new device using
 * their social handle + live 6-digit code from their Authenticator app.
 */
export function AuthenticatorUnlockForm({
  onUnlocked,
  initialPlatform,
  initialHandle,
  initialPublicKey,
}: {
  onUnlocked: (result: {
    keypair: StoredPQKeypair;
    unified: UnifiedIdentity;
  }) => void;
  initialPlatform?: Platform;
  initialHandle?: string;
  initialPublicKey?: string;
}) {
  const lockedToKey = Boolean(initialPublicKey);
  const [platform, setPlatform] = useState<Platform>(
    initialPlatform ?? "twitter",
  );
  const [handle, setHandle] = useState(
    initialPublicKey
      ? `noauth:pq1:${initialPublicKey}`
      : (initialHandle ?? ""),
  );
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const trimmed = initialPublicKey ? initialPublicKey : handle.trim();
      const isRawKey =
        lockedToKey ||
        trimmed.startsWith("noauth:") ||
        /^[A-Za-z0-9_-]{43}$/.test(trimmed);

      const res = await fetch("/api/web/totp/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isRawKey
            ? { publicKey: trimmed, code: code.trim() }
            : { platform, handle: trimmed, code: code.trim() },
        ),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        secretBackup?: string;
        unified?: UnifiedIdentity;
      };
      if (!res.ok || !data.ok || !data.secretBackup || !data.unified) {
        setError(data.error || "Could not unlock with that code.");
        return;
      }
      const imported = await importSecretBackup(data.secretBackup);
      setCode("");
      onUnlocked({ keypair: imported, unified: data.unified });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while unlocking Authenticator vault.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleUnlock} className="space-y-3 animate-fade-in">
      {!lockedToKey && (
        <>
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
            {ALL_PLATFORMS.map((p) => {
              const active = platform === p;
              return (
                <button
                  key={p}
                  type="button"
                  aria-label={PLATFORM_META[p].label}
                  title={PLATFORM_META[p].label}
                  onClick={() => {
                    setPlatform(p);
                    setError(null);
                  }}
                  className={`inline-flex items-center justify-center py-2 px-2 rounded-lg transition-all cursor-pointer ${
                    active
                      ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                  }`}
                >
                  <PlatformIcon platform={p} className="w-4 h-4 shrink-0" />
                </button>
              );
            })}
          </div>

          <input
            type="text"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder={`${PLATFORM_META[platform].placeholder} (or noauth:pq1:...)`}
            required
            className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
          />
        </>
      )}

      <input
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={8}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ""))}
        placeholder="6-digit Authenticator code"
        required
        className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 font-mono-code text-sm tracking-[0.22em] text-center text-neutral-900 dark:text-neutral-100 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white"
      />

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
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
          <Smartphone className="w-4 h-4" />
        )}
        <span>Unlock identity with Authenticator</span>
      </button>
    </form>
  );
}
