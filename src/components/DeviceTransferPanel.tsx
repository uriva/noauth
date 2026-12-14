import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  Check,
  Copy,
  Fingerprint,
  Loader2,
  Lock,
  RefreshCw,
  Smartphone,
  Upload,
} from "lucide-react";
import {
  buildEncryptedTransferUrl,
  decryptSecretBackup,
  generateTransferPassphrase,
  importSecretBackup,
  isEncryptedSecretBackup,
  isPasskeyIdentity,
  MIN_TRANSFER_PASSPHRASE_LENGTH,
  resolveSigningKeypair,
  saveStoredKeypair,
  type ActiveIdentity,
  type StoredPQKeypair,
} from "../lib/clientCrypto";

/**
 * Generates an AES-256-GCM encrypted QR transfer link strictly locally in the
 * browser. The ciphertext sits in the URL fragment (#import=noauth_pq_enc1:...)
 * so neither the plaintext key nor the passphrase ever touches the server.
 *
 * For passkey-backed identities, the user explicitly unlocks via biometrics
 * before deriving and encrypting the ephemeral keypair.
 */
export function DeviceTransferPanel({
  keypair,
}: {
  keypair: ActiveIdentity;
}) {
  const passkeyBacked = isPasskeyIdentity(keypair);
  const [passphrase, setPassphrase] = useState<string>(() =>
    generateTransferPassphrase(),
  );
  const [transferUrl, setTransferUrl] = useState<string>("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [syncLinkQrUrl, setSyncLinkQrUrl] = useState<string>("");
  const [encrypting, setEncrypting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://noauth.uriv.me";
  const unlockPageUrl = `${origin.replace(/\/+$/, "")}/?setup=1`;

  useEffect(() => {
    if (!passkeyBacked) return;
    let cancelled = false;
    void QRCode.toString(unlockPageUrl, {
      type: "svg",
      margin: 4,
      errorCorrectionLevel: "M",
      color: { dark: "#000000", light: "#ffffff" },
    })
      .then((svg) => {
        if (!cancelled) {
          setSyncLinkQrUrl(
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
  }, [passkeyBacked, unlockPageUrl]);

  const trimmedPass = passphrase.trim();
  const isPassValid = trimmedPass.length >= MIN_TRANSFER_PASSPHRASE_LENGTH;

  const generateQrFromKeypair = async (
    concreteKeypair: StoredPQKeypair,
    pass: string,
  ): Promise<{ url: string; dataUrl: string }> => {
    const url = await buildEncryptedTransferUrl(origin, concreteKeypair, pass);
    const svg = await QRCode.toString(url, {
      type: "svg",
      margin: 4,
      errorCorrectionLevel: "L",
      color: { dark: "#000000", light: "#ffffff" },
    });
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return { url, dataUrl };
  };

  // Browser-local keys auto-generate the encrypted QR; passkey-backed keys
  // wait for an explicit biometric unlock click.
  useEffect(() => {
    if (passkeyBacked) {
      setTransferUrl("");
      setQrDataUrl("");
      setError(null);
      return;
    }
    if (!isPassValid) {
      setTransferUrl("");
      setQrDataUrl("");
      setError(
        `Enter at least ${MIN_TRANSFER_PASSPHRASE_LENGTH} characters for the transfer passphrase.`,
      );
      return;
    }

    let cancelled = false;
    setEncrypting(true);
    setError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { url, dataUrl } = await generateQrFromKeypair(
            keypair,
            trimmedPass,
          );
          if (cancelled) return;
          setTransferUrl(url);
          setQrDataUrl(dataUrl);
        } catch (err) {
          if (!cancelled) {
            setError(
              err instanceof Error
                ? err.message
                : "Could not encrypt transfer QR.",
            );
            setTransferUrl("");
            setQrDataUrl("");
          }
        } finally {
          if (!cancelled) setEncrypting(false);
        }
      })();
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [origin, keypair, passkeyBacked, trimmedPass, isPassValid]);

  const handleUnlockAndGenerateQr = async () => {
    if (!isPassValid) {
      setError(
        `Enter at least ${MIN_TRANSFER_PASSPHRASE_LENGTH} characters for the transfer passphrase.`,
      );
      return;
    }
    setEncrypting(true);
    setError(null);
    try {
      const concrete = await resolveSigningKeypair(keypair);
      const { url, dataUrl } = await generateQrFromKeypair(
        concrete,
        trimmedPass,
      );
      setTransferUrl(url);
      setQrDataUrl(dataUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not unlock passkey to encrypt transfer QR.",
      );
      setTransferUrl("");
      setQrDataUrl("");
    } finally {
      setEncrypting(false);
    }
  };

  const copyTransferLink = async () => {
    if (!transferUrl) return;
    try {
      await navigator.clipboard.writeText(transferUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const copyPassphrase = async () => {
    if (!trimmedPass) return;
    try {
      await navigator.clipboard.writeText(trimmedPass);
      setCopiedPass(true);
      window.setTimeout(() => setCopiedPass(false), 2000);
    } catch {
      // ignore
    }
  };

  const renderEncryptedTransferBody = () => (
    <div className="space-y-3.5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1 font-medium">
            <Lock className="w-3 h-3" />
            <span>One-time code</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyPassphrase}
              className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-black dark:text-neutral-300 dark:hover:text-white cursor-pointer"
            >
              {copiedPass ? (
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
            <button
              type="button"
              onClick={() => {
                setPassphrase(generateTransferPassphrase());
                if (passkeyBacked) {
                  setTransferUrl("");
                  setQrDataUrl("");
                }
              }}
              className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-black dark:text-neutral-300 dark:hover:text-white cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>
        </div>
        <input
          type="text"
          value={passphrase}
          onChange={(e) => {
            setPassphrase(e.target.value);
            if (passkeyBacked) {
              setTransferUrl("");
              setQrDataUrl("");
            }
          }}
          spellCheck={false}
          autoCapitalize="none"
          placeholder="At least 8 characters"
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs tracking-wider text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-black dark:focus:border-white"
        />
      </div>

      {passkeyBacked && !qrDataUrl && (
        <button
          type="button"
          disabled={encrypting || !isPassValid}
          onClick={handleUnlockAndGenerateQr}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
        >
          {encrypting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Fingerprint className="w-3.5 h-3.5" />
          )}
          <span>Unlock with passkey to generate encrypted QR</span>
        </button>
      )}

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400 leading-snug">
          {error}
        </p>
      )}

      {(!passkeyBacked || qrDataUrl) && (
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="w-60 h-60 max-w-full aspect-square rounded-2xl bg-white p-2 border border-neutral-200 shrink-0 flex items-center justify-center overflow-hidden">
            {encrypting ? (
              <Loader2 className="w-5 h-5 animate-spin text-neutral-400" />
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Encrypted device transfer QR code"
                className="w-full h-full block object-contain"
              />
            ) : (
              <span className="text-[11px] text-neutral-400 text-center px-3">
                Set a passphrase above to generate the encrypted QR
              </span>
            )}
          </div>

          <div className="flex-1 w-full space-y-2.5 min-w-0">
            <ol className="text-xs text-neutral-600 dark:text-neutral-300 space-y-1.5 list-decimal pl-4 leading-relaxed">
              <li>Scan this QR with your other device&apos;s camera.</li>
              <li>Type the one-time code above to unlock.</li>
            </ol>
            <button
              type="button"
              disabled={!transferUrl || encrypting}
              onClick={copyTransferLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Or copy link</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  if (passkeyBacked) {
    return (
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5 animate-fade-in">
        <div className="flex flex-col sm:flex-row items-center gap-4">
          <div className="w-32 h-32 rounded-xl bg-white p-1.5 border border-neutral-200 shrink-0 flex items-center justify-center overflow-hidden">
            {syncLinkQrUrl ? (
              <img
                src={syncLinkQrUrl}
                alt="Open NoAuth on your other device"
                className="w-full h-full block object-contain"
              />
            ) : (
              <Loader2 className="w-4 h-4 animate-spin text-neutral-400" />
            )}
          </div>
          <div className="space-y-1.5 text-center sm:text-left">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
              <Fingerprint className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Already synced with your passkey</span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Open <strong>noauth.uriv.me</strong> on your other phone or
              computer (or scan this QR) and tap{" "}
              <strong>Unlock with passkey</strong> — no code needed.
            </p>
          </div>
        </div>

        <details className="pt-2.5 border-t border-neutral-200/70 dark:border-neutral-800">
          <summary className="text-xs font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer">
            Using a different OS or account without passkey sync?
          </summary>
          <div className="mt-3">{renderEncryptedTransferBody()}</div>
        </details>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5 animate-fade-in">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
          <Smartphone className="w-3.5 h-3.5" />
          <span>Copy key to another device</span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Scan the QR on your other device and type the one-time code below.
        </p>
      </div>

      {renderEncryptedTransferBody()}
    </div>
  );
}

/**
 * Local-only key import form supporting both encrypted backups (`noauth_pq_enc1:...`
 * or full encrypted transfer URLs) and raw backups (`noauth_pq_sk:...`).
 */
export function KeyImportForm({
  onImported,
  placeholder = "Paste encrypted link, noauth_pq_enc1:..., or noauth_pq_sk:...",
}: {
  onImported: (kp: StoredPQKeypair) => void;
  placeholder?: string;
}) {
  const [rawInput, setRawInput] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedPayload = (() => {
    const trimmed = rawInput.trim();
    const hashIdx = trimmed.indexOf("#import=");
    if (hashIdx !== -1) {
      const fragment = trimmed.slice(hashIdx + "#import=".length);
      try {
        return decodeURIComponent(fragment).trim();
      } catch {
        return fragment.trim();
      }
    }
    return trimmed;
  })();

  const needsPassphrase = isEncryptedSecretBackup(normalizedPayload);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const kp = needsPassphrase
        ? await decryptSecretBackup(normalizedPayload, passphrase)
        : await importSecretBackup(normalizedPayload);
      if (needsPassphrase) saveStoredKeypair(kp);
      setRawInput("");
      setPassphrase("");
      onImported(kp);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not import secret key.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2">
      <div className="flex gap-2">
        <input
          type="password"
          value={rawInput}
          onChange={(e) => {
            setRawInput(e.target.value);
            setError(null);
          }}
          placeholder={placeholder}
          required
          className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:font-sans placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
        />
        {!needsPassphrase && (
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer disabled:opacity-60 shrink-0"
          >
            {busy ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Upload className="w-3 h-3" />
            )}
            <span>Import</span>
          </button>
        )}
      </div>

      {needsPassphrase && (
        <div className="flex gap-2 animate-fade-in">
          <input
            type="password"
            value={passphrase}
            onChange={(e) => {
              setPassphrase(e.target.value);
              setError(null);
            }}
            placeholder="Transfer passphrase"
            required
            className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:font-sans placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer disabled:opacity-60 shrink-0"
          >
            {busy ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Lock className="w-3 h-3" />
            )}
            <span>Decrypt &amp; import</span>
          </button>
        </div>
      )}

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
      )}
    </form>
  );
}
