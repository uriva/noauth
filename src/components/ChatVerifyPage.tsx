import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Moon,
  Phone,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Sun,
  Upload,
  X,
} from "lucide-react";
import {
  importSecretBackup,
  signMessageWithKeypair,
  type StoredPQKeypair,
} from "../lib/clientCrypto";
import {
  findTrustedKeyLabel,
  formatShortKeyTag,
  loadTrustedKeys,
  normalizeKeyTagClient,
  removeTrustedKey,
  saveTrustedKey,
  type TrustedKeyEntry,
} from "../lib/trustedKeys";
import { AuthenticatorUnlockForm } from "./AuthenticatorPanel";
import {
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type PublicLinkedProfile,
  type UnifiedIdentity,
} from "./PlatformUI";
import { VerifyFlow } from "./VerifyFlow";

type Theme = "light" | "dark";

export interface PublicChatVerification {
  id: string;
  mode: "request" | "proof";
  status: "pending" | "verified" | "expired";
  shareUrl: string;
  shortCode: string | null;
  expectedPlatform: Platform | null;
  expectedHandle: string | null;
  expectedDisplay: string | null;
  expectedUrl: string | null;
  expectedPublicKey: string | null;
  context: string | null;
  challenge: string;
  profileAlreadyOnNoAuth: boolean;
  profileHasAuthenticator: boolean;
  verifiedPublicKey: string | null;
  verifiedAlgorithm: "ml-dsa-65+ed25519" | "ed25519" | null;
  postQuantum: boolean;
  verifiedPlatform: Platform | null;
  verifiedHandle: string | null;
  verifiedDisplay: string | null;
  verifiedUrl: string | null;
  verifiedProfiles: PublicLinkedProfile[];
  createdAt: number;
  expiresAt: number;
  verifiedAt: number | null;
  isStaleProof: boolean;
}

const formatSpokenCode = (code: string): string =>
  code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;

const formatRelativeTime = (ts: number, now: number): string => {
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
};

const formatTimeLeft = (expiresAt: number, now: number): string => {
  const diffSec = Math.max(0, Math.floor((expiresAt - now) / 1000));
  if (diffSec <= 0) return "Expired";
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (mins >= 1) return `${mins}m left`;
  return `${secs}s left`;
};

function WhatsAppIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2m0 1.67c2.2 0 4.26.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c.01-4.54 3.7-8.24 8.26-8.24m-3.6 3.92c-.18 0-.47.07-.72.34-.25.27-.95.93-.95 2.27s.97 2.63 1.11 2.81c.14.18 1.91 2.92 4.63 4.09.65.28 1.15.45 1.54.57.65.21 1.24.18 1.71.11.52-.08 1.6-.65 1.83-1.28.23-.63.23-1.17.16-1.28-.07-.11-.25-.18-.52-.32s-1.6-.79-1.85-.88c-.25-.09-.43-.14-.61.14-.18.27-.7.88-.86 1.06-.16.18-.32.2-.59.07-.27-.14-1.15-.42-2.19-1.35-.81-.72-1.36-1.61-1.52-1.88-.16-.27-.02-.42.12-.55.12-.12.27-.32.41-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.14-.61-1.47-.84-2.01-.22-.53-.45-.46-.61-.47z" />
    </svg>
  );
}

function ShareActions({
  shareUrl,
  shareMessage,
}: {
  shareUrl: string;
  shareMessage: string;
}) {
  const [copiedMode, setCopiedMode] = useState<"none" | "message" | "link">(
    "none",
  );
  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copyText = async (text: string, mode: "message" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode("none"), 2000);
    } catch {
      // ignore
    }
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({
        text: shareMessage,
        url: shareUrl,
      });
    } catch {
      // cancelled
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 px-3 py-2.5 flex items-center justify-between gap-2">
        <code className="font-mono-code text-xs text-neutral-900 dark:text-neutral-100 truncate select-all">
          {shareUrl}
        </code>
        <button
          type="button"
          onClick={() => copyText(shareUrl, "link")}
          className="inline-flex items-center gap-1 text-xs font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white shrink-0 cursor-pointer"
        >
          {copiedMode === "link" ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy link</span>
            </>
          )}
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-[#25D366] hover:bg-[#1ebe5d] text-[#052e16] text-xs font-semibold transition-colors"
        >
          <WhatsAppIcon className="w-4 h-4 shrink-0" />
          <span>Send on WhatsApp</span>
        </a>

        <button
          type="button"
          onClick={() => copyText(shareMessage, "message")}
          className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-900 dark:text-neutral-100 transition-colors cursor-pointer"
        >
          {copiedMode === "message" ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-500" />
              <span>Message copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy message</span>
            </>
          )}
        </button>

        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            aria-label="Share"
            title="Share"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function SpokenCodeBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const formatted = formatSpokenCode(code);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 px-3.5 py-3 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
          <Phone className="w-3 h-3 shrink-0" />
          <span>On a call? Read this code aloud</span>
        </span>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white cursor-pointer"
        >
          {copied ? (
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
      <div className="font-mono-code text-2xl font-semibold tracking-[0.2em] text-[#0a0a0a] dark:text-white select-all">
        {formatted}
      </div>
      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
        They open <span className="font-mono-code">noauth.uriv.me</span>, tap{" "}
        <span className="font-medium text-neutral-700 dark:text-neutral-300">
          Got a code?
        </span>
        , and enter these 6 digits.
      </p>
    </div>
  );
}

function VerifiedResultCard({
  check,
  now,
  justConfirmed = false,
  onStartNew,
}: {
  check: PublicChatVerification;
  now: number;
  justConfirmed?: boolean;
  onStartNew?: () => void;
}) {
  const [showTech, setShowTech] = useState(false);

  const platform = check.verifiedPlatform;
  const display = check.verifiedDisplay ?? check.verifiedHandle ?? null;
  const url = check.verifiedUrl;
  const trustedLabel = findTrustedKeyLabel(check.verifiedPublicKey);
  const isKeyOnly = !display;

  return (
    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 space-y-4 animate-fade-in">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-full bg-emerald-500/15 dark:bg-emerald-500/20 flex items-center justify-center shrink-0">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div className="space-y-1 min-w-0">
          <h2 className="text-base font-semibold text-neutral-900 dark:text-white leading-snug">
            {justConfirmed
              ? "Confirmed! You can head back to your call or chat."
              : isKeyOnly
                ? trustedLabel
                  ? `Confirmed — it's really ${trustedLabel}`
                  : "Confirmed — matched expected key"
                : check.mode === "proof"
                  ? `Verified owner of ${display}`
                  : `Confirmed — it's really ${display}`}
          </h2>
          <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
            {justConfirmed
              ? "The person who sent this check sees a green checkmark on their screen now."
              : isKeyOnly
                ? "They proved live control of the exact NoAuth key you expected — no social profile needed."
                : check.mode === "proof"
                  ? "The owner of this profile signed this link, though proof links can be forwarded. Send a fresh check to be sure."
                  : "They proved live control of this social profile with their cryptographic key."}
          </p>
        </div>
      </div>

      {isKeyOnly && check.verifiedPublicKey && (
        <div className="rounded-xl bg-white dark:bg-[#111111] border border-neutral-200/90 dark:border-neutral-800 p-3.5 space-y-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4 text-neutral-900 dark:text-neutral-100" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                  {trustedLabel || "Matched personal key"}
                </span>
                <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
              </div>
              <div className="font-mono-code text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                {formatShortKeyTag(check.verifiedPublicKey)}
              </div>
            </div>
          </div>
        </div>
      )}

      {platform && url && display && (
        <div className="rounded-xl bg-white dark:bg-[#111111] border border-neutral-200/90 dark:border-neutral-800 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center shrink-0">
                <PlatformIcon
                  platform={platform}
                  className="w-4 h-4 text-neutral-900 dark:text-neutral-100"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                    {display}
                  </span>
                  <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  {PLATFORM_META[platform].label}
                </div>
              </div>
            </div>

            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium shrink-0 transition-colors"
            >
              <span>Open profile</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Tap &ldquo;Open profile&rdquo; to double-check it&apos;s the exact
            account you expected.
          </p>
        </div>
      )}

      {check.context && (
        <div className="rounded-xl bg-white/80 dark:bg-[#111111] border border-neutral-200/80 dark:border-neutral-800 px-3.5 py-2.5 space-y-0.5">
          <div className="text-[10px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
            {check.mode === "proof" ? "Signed message" : "Context"}
          </div>
          <p className="text-xs text-neutral-800 dark:text-neutral-200 leading-relaxed">
            {check.mode === "proof" ? `"${check.context}"` : check.context}
          </p>
        </div>
      )}

      {check.isStaleProof && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            This proof link is over 24 hours old. To be 100% sure right now,
            send them a fresh live check.
          </span>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-emerald-200/70 dark:border-emerald-900/50 text-[11px] text-neutral-500 dark:text-neutral-400">
        <span className="inline-flex items-center gap-1">
          <Clock className="w-3 h-3" />
          <span>
            Verified{" "}
            {check.verifiedAt
              ? formatRelativeTime(check.verifiedAt, now)
              : "just now"}
          </span>
        </span>
        <button
          type="button"
          onClick={() => setShowTech((v) => !v)}
          className="inline-flex items-center gap-1 hover:text-black dark:hover:text-white cursor-pointer"
        >
          <span>Proof details</span>
          <ChevronDown
            className={`w-3 h-3 transition-transform ${showTech ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      {showTech && (
        <div className="rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 p-3 space-y-1.5 font-mono-code text-[11px] text-neutral-600 dark:text-neutral-400 animate-fade-in">
          <div>
            algorithm:{" "}
            <span className="text-neutral-900 dark:text-neutral-200">
              {check.verifiedAlgorithm || "ml-dsa-65+ed25519"}
            </span>
          </div>
          {check.verifiedPublicKey && (
            <div className="break-all">
              key:{" "}
              <span className="text-neutral-900 dark:text-neutral-200">
                {check.verifiedPublicKey}
              </span>
            </div>
          )}
          <div className="pt-1 border-t border-neutral-100 dark:border-neutral-800 whitespace-pre-wrap break-all">
            {check.challenge}
          </div>
        </div>
      )}

      {onStartNew && (
        <button
          type="button"
          onClick={onStartNew}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white bg-white dark:bg-[#111111] text-xs font-medium text-neutral-900 dark:text-neutral-100 transition-colors cursor-pointer"
        >
          <span>Verify someone else</span>
        </button>
      )}
    </div>
  );
}

export function ChatCheckCard({
  onOpenCheck,
}: {
  onOpenCheck?: (id: string) => void;
} = {}) {
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [activeCheck, setActiveCheck] = useState<PublicChatVerification | null>(
    null,
  );
  const [loadingCheck, setLoadingCheck] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? Boolean(new URLSearchParams(window.location.search).get("c"))
      : false,
  );
  const [now, setNow] = useState(() => Date.now());

  // Compact secondary drawers on the verify card
  const [panel, setPanel] = useState<"none" | "code" | "key">("none");
  const [codeInput, setCodeInput] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const [keyInput, setKeyInput] = useState("");
  const [keyLabelInput, setKeyLabelInput] = useState("");
  const [trustedKeys, setTrustedKeys] = useState<TrustedKeyEntry[]>(() =>
    loadTrustedKeys(),
  );

  const fetchCheck = useCallback(async (id: string, quiet = false) => {
    if (!quiet) {
      setLoadingCheck(true);
      setCreateError(null);
    }
    try {
      const res = await fetch(`/api/web/checks/${encodeURIComponent(id)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        check?: PublicChatVerification;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.check) {
        if (!quiet) {
          setCreateError(data.error || "Verification link not found or expired.");
          setActiveCheck(null);
        }
        return;
      }
      setActiveCheck(data.check);
    } catch {
      if (!quiet) {
        setCreateError("Network error while loading verification.");
      }
    } finally {
      if (!quiet) setLoadingCheck(false);
    }
  }, []);

  useEffect(() => {
    const queryCheckId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("c")
        : null;
    if (queryCheckId) {
      void fetchCheck(queryCheckId, false);
    }
  }, [fetchCheck]);

  useEffect(() => {
    if (!activeCheck || activeCheck.status !== "pending") return;
    const id = activeCheck.id;
    const poll = () => {
      void fetchCheck(id, true);
    };
    const interval = window.setInterval(poll, 2500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeCheck, fetchCheck]);

  useEffect(() => {
    if (!activeCheck) return;
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [activeCheck]);

  const handleCreate = async (expectedPublicKey?: string) => {
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/web/checks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          expectedPublicKey ? { expectedPublicKey } : {},
        ),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        check?: PublicChatVerification;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.check) {
        setCreateError(data.error || "Could not create verification check.");
        return;
      }
      setActiveCheck(data.check);
      setPanel("none");
      setNow(Date.now());
      if (typeof window !== "undefined") {
        window.history.replaceState(
          {},
          "",
          `/?c=${encodeURIComponent(data.check.id)}`,
        );
      }
    } catch {
      setCreateError("Network error while creating verification check.");
    } finally {
      setCreating(false);
    }
  };

  const handleCreateKeyCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const normalized = normalizeKeyTagClient(keyInput);
    if (!normalized) {
      setCreateError(
        "Paste a valid NoAuth key tag (noauth:pq1:...) or 43-character key.",
      );
      return;
    }
    if (keyLabelInput.trim()) {
      setTrustedKeys(saveTrustedKey(keyLabelInput, normalized));
    }
    await handleCreate(normalized);
    setKeyInput("");
    setKeyLabelInput("");
  };

  const handleLookupCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeError(null);
    const digits = codeInput.replace(/\D/g, "");
    if (digits.length !== 6) {
      setCodeError("Enter all 6 digits.");
      return;
    }
    setCodeBusy(true);
    try {
      const res = await fetch(
        `/api/web/checks/code/${encodeURIComponent(digits)}`,
      );
      const data = (await res.json()) as {
        ok?: boolean;
        id?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.id) {
        setCodeError(
          data.error || "Code not found or expired. Ask them for a fresh code.",
        );
        return;
      }
      setCodeInput("");
      setPanel("none");
      if (onOpenCheck) {
        onOpenCheck(data.id);
      } else if (typeof window !== "undefined") {
        window.location.href = `/v/${encodeURIComponent(data.id)}`;
      }
    } catch {
      setCodeError("Network error while looking up that code.");
    } finally {
      setCodeBusy(false);
    }
  };

  const handleReset = () => {
    setActiveCheck(null);
    setCreateError(null);
    if (typeof window !== "undefined") {
      window.history.replaceState({}, "", "/");
    }
  };

  if (loadingCheck) {
    return (
      <section
        id="verify-chat"
        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-6 flex items-center justify-center gap-2 text-xs text-neutral-400"
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading your check…</span>
      </section>
    );
  }

  if (activeCheck && activeCheck.status === "verified") {
    return (
      <div id="verify-chat">
        <VerifiedResultCard
          check={activeCheck}
          now={now}
          onStartNew={handleReset}
        />
      </div>
    );
  }

  if (activeCheck && activeCheck.status === "pending") {
    const trustedLabel = findTrustedKeyLabel(activeCheck.expectedPublicKey);
    const waitingTarget =
      activeCheck.expectedDisplay ?? trustedLabel ?? "them";
    const shareMessage = activeCheck.expectedDisplay
      ? `Hey, can you tap this link to confirm you own ${activeCheck.expectedDisplay}? ${activeCheck.shareUrl}`
      : `Hey, can you tap this link to confirm it's really you? ${activeCheck.shareUrl}`;

    return (
      <section
        id="verify-chat"
        className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 animate-fade-in"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
            </span>
            <span>Waiting for {waitingTarget} to confirm…</span>
          </span>
          <span className="text-[11px] font-mono-code text-neutral-400 dark:text-neutral-500 shrink-0">
            {formatTimeLeft(activeCheck.expiresAt, now)}
          </span>
        </div>

        {activeCheck.shortCode && <SpokenCodeBox code={activeCheck.shortCode} />}

        <div className="space-y-1">
          <div className="text-xs font-semibold text-neutral-900 dark:text-white">
            {activeCheck.shortCode ? "Or send the link" : "Send this link"}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
            {activeCheck.expectedPublicKey
              ? "Only the person holding the expected key can confirm. This screen updates automatically the moment they do."
              : "They'll confirm with their verified profile. This screen updates automatically the moment they do."}
          </p>
        </div>

        <ShareActions
          shareUrl={activeCheck.shareUrl}
          shareMessage={shareMessage}
        />

        <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-xs text-neutral-400 dark:text-neutral-500">
          <button
            type="button"
            onClick={() => void fetchCheck(activeCheck.id, true)}
            className="inline-flex items-center gap-1 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Check now</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="hover:text-black dark:hover:text-white underline underline-offset-2 transition-colors cursor-pointer"
          >
            Start a new check
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      id="verify-chat"
      className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 animate-fade-in"
    >
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-white">
          Verify someone
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
          On a call, video chat, or DM? Send a one-time link or read a 6-digit
          code aloud. Only the real person holding their key can confirm.
        </p>
      </div>

      {activeCheck?.status === "expired" && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          Your previous check expired. Create a fresh one below.
        </div>
      )}

      {createError && (
        <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
          {createError}
        </p>
      )}

      <button
        type="button"
        onClick={() => void handleCreate()}
        disabled={creating}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
      >
        {creating ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Link2 className="w-4 h-4" />
        )}
        <span>Create verification check</span>
      </button>

      <div className="flex items-center justify-between gap-3 flex-wrap pt-1 text-xs text-neutral-500 dark:text-neutral-400">
        <button
          type="button"
          onClick={() => {
            setPanel((p) => (p === "code" ? "none" : "code"));
            setCodeError(null);
          }}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            panel === "code"
              ? "text-black dark:text-white font-medium"
              : "hover:text-black dark:hover:text-white"
          }`}
        >
          <Phone className="w-3 h-3" />
          <span>Got a code?</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPanel((p) => (p === "key" ? "none" : "key"));
            setCreateError(null);
          }}
          className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
            panel === "key"
              ? "text-black dark:text-white font-medium"
              : "hover:text-black dark:hover:text-white"
          }`}
        >
          <KeyRound className="w-3 h-3" />
          <span>Check a personal key (no social media)</span>
        </button>
      </div>

      {panel === "code" && (
        <form
          onSubmit={handleLookupCode}
          className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-3.5 space-y-2.5 animate-fade-in"
        >
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            Someone on a call read you a 6-digit code? Enter it to prove
            it&apos;s really you.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={codeInput}
              onChange={(e) => {
                setCodeInput(e.target.value.replace(/[^\d\s-]/g, ""));
                setCodeError(null);
              }}
              placeholder="123 456"
              required
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-sm tracking-[0.2em] text-center text-neutral-900 dark:text-neutral-100 placeholder:tracking-normal placeholder:font-sans placeholder:text-xs placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white"
            />
            <button
              type="submit"
              disabled={codeBusy}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer shrink-0"
            >
              {codeBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <span>Continue</span>
              )}
            </button>
          </div>
          {codeError && (
            <p className="text-xs text-rose-600 dark:text-rose-400 leading-snug">
              {codeError}
            </p>
          )}
        </form>
      )}

      {panel === "key" && (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-3.5 space-y-3 animate-fade-in">
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            For family or friends without social media: paste their{" "}
            <span className="font-mono-code">noauth:pq1:…</span> key once. Only
            their device or Authenticator app can pass the check.
          </p>

          {trustedKeys.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
                Saved on this device
              </div>
              <div className="flex flex-wrap gap-1.5">
                {trustedKeys.map((entry) => (
                  <div
                    key={entry.publicKey}
                    className="inline-flex items-center rounded-full border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0b0b0b] text-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => void handleCreate(entry.publicKey)}
                      className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 font-medium text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <KeyRound className="w-3 h-3 text-neutral-400" />
                      <span>{entry.label}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${entry.label}`}
                      title={`Remove ${entry.label}`}
                      onClick={() =>
                        setTrustedKeys(removeTrustedKey(entry.publicKey))
                      }
                      className="px-2 py-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleCreateKeyCheck} className="space-y-2">
            <input
              type="text"
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value);
                setCreateError(null);
              }}
              placeholder="Paste their noauth:pq1:... key"
              required
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:font-sans placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
            />
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={40}
                value={keyLabelInput}
                onChange={(e) => setKeyLabelInput(e.target.value)}
                placeholder="Save name locally (optional, e.g. Mom)"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
              />
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer shrink-0"
              >
                {creating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span>Check key</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

export function ChatVerifyPage({
  theme,
  onToggleTheme,
  checkIdFromRoute,
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  onRefreshUnified,
  onNavigateHome,
  onNavigateVerify,
}: {
  theme: Theme;
  onToggleTheme: () => void;
  checkIdFromRoute: string | null;
  keypair: StoredPQKeypair | null;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: StoredPQKeypair) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  onRefreshUnified: (publicKey: string) => void;
  onNavigateHome: () => void;
  onNavigateVerify: (query?: string) => void;
}) {
  const isRespondRoute = Boolean(checkIdFromRoute);

  const initialSearch =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Active check (either created on /verify?c=... or opened at /v/:id)
  const [activeCheck, setActiveCheck] = useState<PublicChatVerification | null>(
    null,
  );
  const [loadingCheck, setLoadingCheck] = useState<boolean>(() =>
    Boolean(checkIdFromRoute || initialSearch.get("c")),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Prover state (on /v/:id)
  const [proving, setProving] = useState(false);
  const [proveError, setProveError] = useState<string | null>(null);
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [selectedProfileIdx, setSelectedProfileIdx] = useState(0);
  const [showLinkAnother, setShowLinkAnother] = useState(false);
  const [onboardTab, setOnboardTab] = useState<"setup" | "authenticator">(
    "setup",
  );
  const [backupInput, setBackupInput] = useState("");
  const [backupError, setBackupError] = useState<string | null>(null);
  const [showBackupImport, setShowBackupImport] = useState(false);
  const onboardDefaultAppliedRef = useRef<string | null>(null);

  const fetchCheck = useCallback(async (id: string, quiet = false) => {
    if (!quiet) {
      setLoadingCheck(true);
      setLoadError(null);
    }
    try {
      const res = await fetch(`/api/web/checks/${encodeURIComponent(id)}`);
      const data = (await res.json()) as {
        ok?: boolean;
        check?: PublicChatVerification;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.check) {
        if (!quiet) {
          setLoadError(data.error || "Verification link not found or expired.");
          setActiveCheck(null);
        }
        return;
      }
      setActiveCheck(data.check);
      if (
        onboardDefaultAppliedRef.current !== data.check.id &&
        data.check.status === "pending"
      ) {
        onboardDefaultAppliedRef.current = data.check.id;
        setOnboardTab(
          data.check.profileHasAuthenticator ? "authenticator" : "setup",
        );
      }
    } catch {
      if (!quiet) {
        setLoadError("Network error while loading verification.");
      }
    } finally {
      if (!quiet) setLoadingCheck(false);
    }
  }, []);

  // Load check from /v/:id or /verify?c=:id
  useEffect(() => {
    const queryCheckId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("c")
        : null;
    const idToLoad = checkIdFromRoute || queryCheckId;
    if (idToLoad) {
      void fetchCheck(idToLoad, false);
    } else {
      setActiveCheck(null);
      setLoadError(null);
      setLoadingCheck(false);
    }
  }, [checkIdFromRoute, fetchCheck]);

  // Live polling when waiting on a pending request on /verify
  useEffect(() => {
    if (isRespondRoute) return;
    if (!activeCheck || activeCheck.status !== "pending") return;

    const id = activeCheck.id;
    const poll = () => {
      void fetchCheck(id, true);
    };
    const interval = window.setInterval(poll, 2500);
    const onVisibility = () => {
      if (document.visibilityState === "visible") poll();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [isRespondRoute, activeCheck, fetchCheck]);

  // Tick relative timers every 15s
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/web/checks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        check?: PublicChatVerification;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.check) {
        setCreateError(data.error || "Could not create verification link.");
        return;
      }
      setActiveCheck(data.check);
      setNow(Date.now());
      if (typeof window !== "undefined") {
        window.history.replaceState(
          {},
          "",
          `/verify?c=${encodeURIComponent(data.check.id)}`,
        );
      }
    } catch {
      setCreateError("Network error while creating verification link.");
    } finally {
      setCreating(false);
    }
  };

  const handleResetVerify = () => {
    setActiveCheck(null);
    setLoadError(null);
    setCreateError(null);
    setJustConfirmed(false);
    if (isRespondRoute) {
      onNavigateVerify();
    } else if (typeof window !== "undefined") {
      window.history.replaceState({}, "", "/verify");
    }
  };

  const handleProveRequest = async () => {
    if (!activeCheck || !keypair) return;
    setProveError(null);
    setProving(true);
    try {
      const signature = await signMessageWithKeypair(
        keypair,
        activeCheck.challenge,
      );
      const isKeyOnlyCheck = Boolean(activeCheck.expectedPublicKey);
      const profiles = unified?.profiles ?? [];
      const matchingProfile = isKeyOnlyCheck
        ? null
        : activeCheck.expectedPlatform && activeCheck.expectedHandle
          ? profiles.find(
              (p) =>
                p.platform === activeCheck.expectedPlatform &&
                p.handle === activeCheck.expectedHandle,
            )
          : profiles[selectedProfileIdx] ?? profiles[0];

      const res = await fetch(
        `/api/web/checks/${encodeURIComponent(activeCheck.id)}/prove`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            publicKey: keypair.publicKey,
            fullPublicKey: keypair.fullPublicKey,
            platform: matchingProfile?.platform,
            handle: matchingProfile?.handle,
            signature,
          }),
        },
      );
      const data = (await res.json()) as {
        ok?: boolean;
        check?: PublicChatVerification;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.check) {
        setProveError(data.error || "Could not confirm your identity yet.");
        return;
      }
      setActiveCheck(data.check);
      setJustConfirmed(true);
      setNow(Date.now());
    } catch (err) {
      setProveError(
        err instanceof Error ? err.message : "Could not sign verification.",
      );
    } finally {
      setProving(false);
    }
  };

  const handleImportSecretForKeyCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackupError(null);
    try {
      const imported = await importSecretBackup(backupInput);
      onKeypairChange(imported);
      setBackupInput("");
      setShowBackupImport(false);
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : "Could not import secret backup.",
      );
    }
  };

  const themeLabel =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";

  const isKeyOnlyCheck = Boolean(activeCheck?.expectedPublicKey);
  const localKeyMatchesExpected = Boolean(
    keypair &&
      activeCheck?.expectedPublicKey &&
      keypair.publicKey === activeCheck.expectedPublicKey,
  );

  const profiles = unified?.profiles ?? [];
  const matchingLocalProfile =
    activeCheck && activeCheck.expectedPlatform && activeCheck.expectedHandle
      ? profiles.find(
          (p) =>
            p.platform === activeCheck.expectedPlatform &&
            p.handle === activeCheck.expectedHandle,
        ) ?? null
      : profiles[selectedProfileIdx] ?? profiles[0] ?? null;

  const canConfirmNow = Boolean(
    keypair &&
      activeCheck &&
      activeCheck.status === "pending" &&
      (isKeyOnlyCheck
        ? localKeyMatchesExpected
        : Boolean(matchingLocalProfile) && !showLinkAnother),
  );

  const requestShareMessage = activeCheck
    ? activeCheck.expectedDisplay
      ? `Hey, can you tap this link to confirm you own ${activeCheck.expectedDisplay}? ${activeCheck.shareUrl}`
      : `Hey, can you tap this link to confirm it's really you? ${activeCheck.shareUrl}`
    : "";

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
            verify
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          {isRespondRoute ? (
            <button
              type="button"
              onClick={() => onNavigateVerify()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
            >
              <span>Check someone</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Home</span>
            </button>
          )}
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
        </div>
      </header>

      <main className="w-full max-w-md mx-auto px-5 py-8 flex-1 flex flex-col justify-center">
        {/* =================================================================
            ROUTE B: /v/:id — Opening a verification link from WhatsApp / DM
           ================================================================= */}
        {isRespondRoute ? (
          loadingCheck ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-xs">Loading verification…</span>
            </div>
          ) : loadError || !activeCheck ? (
            <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-full bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center">
                <AlertCircle className="w-5 h-5 text-neutral-500" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-semibold text-neutral-900 dark:text-white">
                  Verification link unavailable
                </h1>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  {loadError || "This link doesn't exist or has expired."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateVerify()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <span>Create a new verification link</span>
              </button>
            </section>
          ) : activeCheck.status === "expired" ? (
            <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-full bg-amber-500/10 flex items-center justify-center">
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-semibold text-neutral-900 dark:text-white">
                  This verification link expired
                </h1>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  Links expire after 30 minutes for safety. Ask the person
                  you&apos;re chatting with to send a fresh one.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateVerify()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <span>Create a fresh check</span>
              </button>
            </section>
          ) : activeCheck.status === "verified" ? (
            <div className="space-y-4">
              <VerifiedResultCard
                check={activeCheck}
                now={now}
                justConfirmed={justConfirmed}
                onStartNew={() => onNavigateVerify()}
              />
            </div>
          ) : (
            /* Pending request — Prover screen */
            <div className="space-y-5 animate-fade-in">
              <div className="space-y-1.5">
                <p className="text-xs font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                  Identity check ·{" "}
                  {formatTimeLeft(activeCheck.expiresAt, now)}
                </p>
                <h1 className="text-2xl font-semibold tracking-tight text-[#0a0a0a] dark:text-white leading-snug">
                  {activeCheck.expectedDisplay
                    ? activeCheck.context
                      ? `Confirm you own ${activeCheck.expectedDisplay} for ${activeCheck.context}`
                      : `Confirm you own ${activeCheck.expectedDisplay}`
                    : activeCheck.context
                      ? `Confirm it's really you for ${activeCheck.context}`
                      : "Confirm it's really you"}
                </h1>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  {isKeyOnlyCheck
                    ? "The person who sent this check expects a specific NoAuth key. Only the device or Authenticator holding that key can confirm."
                    : activeCheck.context
                      ? `${activeCheck.context} will see the profile you confirm.`
                      : "The person who sent this check will see the profile you confirm."}
                </p>
              </div>

              {activeCheck.expectedPublicKey && (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] px-4 py-3 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-700 flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4 text-neutral-900 dark:text-neutral-100" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Expected NoAuth key
                    </div>
                    <div className="font-mono-code text-xs font-medium text-neutral-900 dark:text-white truncate">
                      {formatShortKeyTag(activeCheck.expectedPublicKey)}
                    </div>
                  </div>
                </div>
              )}

              {activeCheck.expectedPlatform && activeCheck.expectedDisplay && (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-white dark:bg-[#1c1c1c] border border-neutral-200 dark:border-neutral-700 flex items-center justify-center shrink-0">
                      <PlatformIcon
                        platform={activeCheck.expectedPlatform}
                        className="w-4 h-4 text-neutral-900 dark:text-neutral-100"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Requested profile
                      </div>
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                        {activeCheck.expectedDisplay}
                      </div>
                    </div>
                  </div>
                  {activeCheck.expectedUrl && (
                    <a
                      href={activeCheck.expectedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-neutral-500 hover:text-black dark:hover:text-white inline-flex items-center gap-0.5 shrink-0"
                    >
                      <span>Profile</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}

              {!keypair ? (
                <div className="flex items-center justify-center py-10 gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing secure verification…</span>
                </div>
              ) : isKeyOnlyCheck ? (
                localKeyMatchesExpected ? (
                  <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                    <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                      <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
                      <span>This device holds the expected key.</span>
                    </div>

                    {proveError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                        {proveError}
                      </p>
                    )}

                    <button
                      type="button"
                      disabled={proving}
                      onClick={handleProveRequest}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {proving ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      <span>Yes, confirm it&apos;s really me</span>
                    </button>
                  </section>
                ) : (
                  <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                    <div className="rounded-xl bg-neutral-50 dark:bg-[#161616] border border-neutral-200/80 dark:border-neutral-800 px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                      This browser holds a different key. Open this check on the
                      device where you set up NoAuth, or unlock your key below
                      with your Authenticator app.
                    </div>

                    <AuthenticatorUnlockForm
                      initialPublicKey={activeCheck.expectedPublicKey ?? undefined}
                      onUnlocked={({
                        keypair: unlockedKp,
                        unified: unlockedUnified,
                      }) => {
                        onKeypairChange(unlockedKp);
                        onUnifiedChange(unlockedUnified);
                      }}
                    />

                    <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowBackupImport((v) => !v);
                          setBackupError(null);
                        }}
                        className="text-xs text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                      >
                        Or paste secret key backup
                      </button>

                      {showBackupImport && (
                        <form
                          onSubmit={handleImportSecretForKeyCheck}
                          className="space-y-2 animate-fade-in"
                        >
                          <div className="flex gap-2">
                            <input
                              type="password"
                              value={backupInput}
                              onChange={(e) => setBackupInput(e.target.value)}
                              placeholder="Paste noauth_pq_sk:..."
                              required
                              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
                            />
                            <button
                              type="submit"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer shrink-0"
                            >
                              <Upload className="w-3 h-3" />
                              <span>Import</span>
                            </button>
                          </div>
                          {backupError && (
                            <p className="text-xs text-rose-600 dark:text-rose-400">
                              {backupError}
                            </p>
                          )}
                        </form>
                      )}
                    </div>
                  </section>
                )
              ) : canConfirmNow && matchingLocalProfile ? (
                <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                  {!activeCheck.expectedPlatform && profiles.length > 1 ? (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                        Choose which profile to confirm
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {profiles.map((p, idx) => {
                          const selected =
                            p.platform === matchingLocalProfile.platform &&
                            p.handle === matchingLocalProfile.handle;
                          return (
                            <button
                              key={`${p.platform}-${p.handle}`}
                              type="button"
                              onClick={() => {
                                setSelectedProfileIdx(idx);
                                setProveError(null);
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                                selected
                                  ? "border-black dark:border-white bg-black text-white dark:bg-white dark:text-[#0a0a0a]"
                                  : "border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-black dark:hover:border-white"
                              }`}
                            >
                              <PlatformIcon
                                platform={p.platform}
                                className="w-3.5 h-3.5"
                              />
                              <span>{p.display}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                      <BadgeCheck className="w-4 h-4 text-sky-500 shrink-0" />
                      <span>
                        Ready to confirm as{" "}
                        <strong className="text-neutral-900 dark:text-white">
                          {matchingLocalProfile.display}
                        </strong>
                      </span>
                    </div>
                  )}

                  {proveError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                      {proveError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={proving}
                    onClick={handleProveRequest}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {proving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    <span>
                      {activeCheck.expectedDisplay
                        ? `Yes, confirm I own ${matchingLocalProfile.display}`
                        : `Yes, confirm it's me (${matchingLocalProfile.display})`}
                    </span>
                  </button>

                  {!activeCheck.expectedPlatform && (
                    <div className="text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setShowLinkAnother(true);
                          setProveError(null);
                        }}
                        className="text-[11px] text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 underline underline-offset-2 cursor-pointer"
                      >
                        Use a different profile
                      </button>
                    </div>
                  )}
                </section>
              ) : (
                <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                  {showLinkAnother && profiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowLinkAnother(false)}
                      className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3 h-3" />
                      <span>Back to my linked profiles</span>
                    </button>
                  )}

                  {profiles.length > 0 && activeCheck.expectedDisplay && (
                    <div className="rounded-xl bg-neutral-50 dark:bg-[#161616] border border-neutral-200/80 dark:border-neutral-800 px-3 py-2 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                      This browser is linked to{" "}
                      <strong>{profiles[0].display}</strong>, but this check is
                      asking for <strong>{activeCheck.expectedDisplay}</strong>.
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() => setOnboardTab("setup")}
                      className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        onboardTab === "setup"
                          ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                          : "text-neutral-500 hover:text-black dark:hover:text-white"
                      }`}
                    >
                      First time (30 sec)
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnboardTab("authenticator")}
                      className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        onboardTab === "authenticator"
                          ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                          : "text-neutral-500 hover:text-black dark:hover:text-white"
                      }`}
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>Authenticator</span>
                    </button>
                  </div>

                  {onboardTab === "authenticator" ? (
                    <div className="space-y-2.5">
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        Already set up NoAuth on another device? Enter your
                        6-digit Authenticator code to confirm right away.
                      </p>
                      <AuthenticatorUnlockForm
                        initialPlatform={
                          activeCheck.expectedPlatform ?? undefined
                        }
                        initialHandle={activeCheck.expectedHandle ?? undefined}
                        onUnlocked={({
                          keypair: unlockedKp,
                          unified: unlockedUnified,
                        }) => {
                          onKeypairChange(unlockedKp);
                          onUnifiedChange(unlockedUnified);
                          setShowLinkAnother(false);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        Prove you own{" "}
                        {activeCheck.expectedDisplay ? (
                          <strong className="text-neutral-800 dark:text-neutral-200">
                            {activeCheck.expectedDisplay}
                          </strong>
                        ) : (
                          "your profile"
                        )}{" "}
                        once by adding the tag below to your bio (or a quick
                        temporary post), then tap confirm.
                      </p>
                      <VerifyFlow
                        keypair={keypair}
                        unified={unified}
                        initialPlatform={
                          activeCheck.expectedPlatform ?? undefined
                        }
                        initialHandle={activeCheck.expectedHandle ?? undefined}
                        onKeypairChange={onKeypairChange}
                        onUnifiedChange={(next) => {
                          onUnifiedChange(next);
                          setShowLinkAnother(false);
                        }}
                        onRefreshUnified={onRefreshUnified}
                        compact
                      />
                    </div>
                  )}
                </section>
              )}
            </div>
          )
        ) : (
          /* =================================================================
             ROUTE A: /verify — Create a one-time verification check link
             ================================================================= */
          <div className="space-y-6 animate-fade-in">
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold tracking-tight leading-[1.12] text-[#0a0a0a] dark:text-white">
                Verify who you&apos;re talking to.
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 leading-relaxed">
                Send them a one-time link. They confirm a social profile they
                own, and you see the verified result right here.
              </p>
            </div>

            {loadingCheck ? (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading your check…</span>
                </div>
              ) : activeCheck && activeCheck.status === "verified" ? (
                <VerifiedResultCard
                  check={activeCheck}
                  now={now}
                  onStartNew={handleResetVerify}
                />
              ) : activeCheck && activeCheck.status === "pending" ? (
                /* Live Waiting Screen */
                <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4 animate-fade-in">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
                      </span>
                      <span>
                        Waiting for{" "}
                        {activeCheck.expectedDisplay
                          ? activeCheck.expectedDisplay
                          : "them"}{" "}
                        to confirm…
                      </span>
                    </span>
                    <span className="text-[11px] font-mono-code text-neutral-400 dark:text-neutral-500 shrink-0">
                      {formatTimeLeft(activeCheck.expiresAt, now)}
                    </span>
                  </div>

                  {activeCheck.shortCode && (
                    <SpokenCodeBox code={activeCheck.shortCode} />
                  )}

                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                      {activeCheck.shortCode ? "Or send the link" : "Send this link"}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      {activeCheck.expectedDisplay ? (
                        <>
                          Only the real owner of{" "}
                          <strong className="text-neutral-800 dark:text-neutral-200">
                            {activeCheck.expectedDisplay}
                          </strong>{" "}
                          can pass this check.
                        </>
                      ) : (
                        "They'll confirm with their verified profile."
                      )}{" "}
                      This screen updates automatically the moment they confirm.
                    </p>
                  </div>

                  <ShareActions
                    shareUrl={activeCheck.shareUrl}
                    shareMessage={requestShareMessage}
                  />

                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-xs text-neutral-400 dark:text-neutral-500">
                    <button
                      type="button"
                      onClick={() => void fetchCheck(activeCheck.id, true)}
                      className="inline-flex items-center gap-1 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Check now</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetVerify}
                      className="hover:text-black dark:hover:text-white underline underline-offset-2 transition-colors cursor-pointer"
                    >
                      Start a new check
                    </button>
                  </div>
                </section>
              ) : (
                /* Step 1 Form: Create Verification Link */
                <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111111] p-5 space-y-4">
                  {activeCheck?.status === "expired" && (
                    <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      Your previous check link expired. Create a fresh one below.
                    </div>
                  )}

                  <form onSubmit={handleCreateRequest} className="space-y-4">
                    {createError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                        {createError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={creating}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {creating ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Link2 className="w-4 h-4" />
                      )}
                      <span>Create verification link</span>
                    </button>
                  </form>
                </section>
              )}
          </div>
        )}
      </main>

      <footer className="w-full max-w-md mx-auto px-5 pb-6 text-[11px] text-neutral-400 dark:text-neutral-500 text-center">
        No accounts or passwords · Verified with post-quantum cryptography
      </footer>
    </div>
  );
}
