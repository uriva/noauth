import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, Smartphone } from "lucide-react";
import { buildTransferUrl, type StoredPQKeypair } from "../lib/clientCrypto";

/**
 * Displays a scannable QR code containing the user's secret key inside the URL
 * fragment (#import=...) so scanning it with a phone camera opens NoAuth and
 * copies the account locally without the secret ever hitting the server.
 */
export function DeviceTransferPanel({
  keypair,
}: {
  keypair: StoredPQKeypair;
}) {
  const [qrSvg, setQrSvg] = useState<string>("");
  const [copiedLink, setCopiedLink] = useState(false);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://noauth.uriv.me";
  const transferUrl = buildTransferUrl(origin, keypair);

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(transferUrl, {
      type: "svg",
      margin: 1,
      width: 196,
      errorCorrectionLevel: "M",
      color: { dark: "#0a0a0a", light: "#ffffff" },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [transferUrl]);

  const copyTransferLink = async () => {
    try {
      await navigator.clipboard.writeText(transferUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3.5 animate-fade-in">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
          <Smartphone className="w-3.5 h-3.5" />
          <span>Copy account to mobile</span>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          Scan with your phone&apos;s camera to open NoAuth with this account.
          Your secret stays in the link fragment and is never sent to the
          server.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div
          className="w-[196px] h-[196px] rounded-2xl bg-white p-2 border border-neutral-200 shrink-0 flex items-center justify-center overflow-hidden"
          dangerouslySetInnerHTML={{ __html: qrSvg }}
        />

        <div className="flex-1 w-full space-y-2.5 min-w-0">
          <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
            Keep this QR private. Anyone who scans it gets full access to this
            account.
          </p>
          <button
            type="button"
            onClick={copyTransferLink}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>Transfer link copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy transfer link</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
