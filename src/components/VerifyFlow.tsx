import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  formatBioTag,
  formatSecretBackup,
  generateEd25519Keypair,
  importSecretBackup,
  saveStoredKeypair,
  signMessageWithKeypair,
  type StoredKeypair,
} from "../lib/clientCrypto";
import {
  ALL_PLATFORMS,
  isPostFirstPlatform,
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type UnifiedIdentity,
} from "./PlatformUI";

export function VerifyFlow({
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  compact = false,
}: {
  keypair: StoredKeypair;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: StoredKeypair) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  compact?: boolean;
}) {
  const [platform, setPlatform] = useState<Platform>("twitter");
  const [handle, setHandle] = useState("");
  const [postUrl, setPostUrl] = useState("");
  const [usePostMode, setUsePostMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedTag, setCopiedTag] = useState(false);

  // Key backup / import controls
  const [showKeyTools, setShowKeyTools] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [importInput, setImportInput] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [unlinkingKey, setUnlinkingKey] = useState<string | null>(null);

  const bioTag = formatBioTag(keypair.publicKey);
  const meta = PLATFORM_META[platform];
  const linkedProfiles = unified?.profiles ?? [];
  const connectedPlatforms = new Set(linkedProfiles.map((p) => p.platform));

  const handleSelectPlatform = (next: Platform) => {
    if (next === platform) return;
    setPlatform(next);
    setHandle("");
    setPostUrl("");
    setUsePostMode(isPostFirstPlatform(next));
    setError(null);
    setNotice(null);
  };

  const copyBioTag = async () => {
    try {
      await navigator.clipboard.writeText(bioTag);
      setCopiedTag(true);
      window.setTimeout(() => setCopiedTag(false), 1800);
    } catch {
      // ignore
    }
  };

  const copySecretKey = async () => {
    try {
      await navigator.clipboard.writeText(formatSecretBackup(keypair));
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleRotateKey = async () => {
    setKeyError(null);
    try {
      const fresh = await generateEd25519Keypair();
      saveStoredKeypair(fresh);
      onKeypairChange(fresh);
      setNotice("Generated a fresh Ed25519 keypair locally in this browser.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not generate keypair.",
      );
    }
  };

  const handleImportSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    try {
      const imported = await importSecretBackup(importInput);
      onKeypairChange(imported);
      setImportInput("");
      setShowKeyTools(false);
      setNotice("Imported your Ed25519 identity keypair.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not import secret key.",
      );
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload = usePostMode
        ? {
            platform,
            publicKey: keypair.publicKey,
            postUrl: postUrl.trim(),
          }
        : {
            platform,
            publicKey: keypair.publicKey,
            handle: handle.trim(),
          };

      const res = await fetch("/api/web/verify-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        identity?: { display?: string };
        unified?: UnifiedIdentity;
      };

      if (!res.ok || !data.ok || !data.unified) {
        setError(data.error || "Could not verify that profile yet.");
        return;
      }

      onUnifiedChange(data.unified);
      setHandle("");
      setPostUrl("");
      setNotice(
        usePostMode
          ? `Verified ${data.identity?.display || meta.label}! You can delete that temporary post now.`
          : `Verified ${data.identity?.display || meta.label}! Keep the tag in your bio so any app can verify you live.`,
      );
    } catch {
      setError("Network error while checking your profile.");
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (p: Platform, h: string) => {
    const id = `${p}:${h}`;
    setUnlinkingKey(id);
    setError(null);
    try {
      const timestamp = Date.now();
      const message = `noauth:unlink:${p}:${h}:${timestamp}`;
      const signature = await signMessageWithKeypair(keypair, message);

      const res = await fetch("/api/web/unlink", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: p,
          handle: h,
          publicKey: keypair.publicKey,
          timestamp,
          signature,
        }),
      });
      if (res.ok) {
        const refreshed = await fetch(
          `/api/web/key/${encodeURIComponent(keypair.publicKey)}`,
        );
        if (refreshed.ok) {
          onUnifiedChange((await refreshed.json()) as UnifiedIdentity);
        }
      }
    } catch {
      setError("Could not unlink profile right now.");
    } finally {
      setUnlinkingKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Step 1: Your public key bio tag (generated locally via Web Crypto Ed25519) */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-neutral-500 dark:text-neutral-400">
            <KeyRound className="w-3.5 h-3.5" />
            <span>Your public bio tag</span>
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setShowKeyTools((v) => !v);
                setKeyError(null);
              }}
              className="text-[11px] text-neutral-400 hover:text-neutral-800 dark:text-neutral-500 dark:hover:text-neutral-200 transition-colors cursor-pointer"
            >
              {showKeyTools ? "Hide key tools" : "Backup / import"}
            </button>
            <button
              type="button"
              onClick={copyBioTag}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-700 hover:text-black dark:text-neutral-200 dark:hover:text-white cursor-pointer"
            >
              {copiedTag ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy tag</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200/90 dark:border-neutral-800 px-3 py-2.5 font-mono-code text-xs sm:text-[13px] text-black dark:text-white break-all select-all">
          {bioTag}
        </div>

        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
          50 chars · Ed25519 keypair generated in your browser. Your private key
          never leaves this device.
        </p>

        {showKeyTools && (
          <div className="pt-2.5 mt-1 border-t border-neutral-200 dark:border-neutral-800 space-y-3 animate-fade-in">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copySecretKey}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-xs font-medium transition-colors cursor-pointer"
              >
                {copiedSecret ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Secret copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy secret backup</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleRotateKey}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white text-xs font-medium transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>New keypair</span>
              </button>
            </div>

            <form onSubmit={handleImportSecret} className="flex gap-2">
              <input
                type="password"
                value={importInput}
                onChange={(e) => setImportInput(e.target.value)}
                placeholder="Paste noauth_sk:... from another device"
                className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 font-mono-code text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-[#0a0a0a] text-xs font-medium cursor-pointer shrink-0"
              >
                <Upload className="w-3 h-3" />
                <span>Import</span>
              </button>
            </form>

            {keyError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {keyError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Step 2: Crush Swipe-style 4-platform selector */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
        {ALL_PLATFORMS.map((p) => {
          const active = platform === p;
          const isLinked = connectedPlatforms.has(p);
          return (
            <button
              key={p}
              type="button"
              onClick={() => handleSelectPlatform(p)}
              className={`relative inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                active
                  ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                  : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
              }`}
            >
              <PlatformIcon platform={p} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{PLATFORM_META[p].shortLabel}</span>
              {isLinked && (
                <span
                  aria-label="Verified"
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Step 3: Verify bio (or quick public post for FB/LinkedIn) */}
      <form onSubmit={handleVerify} className="space-y-3">
        {!usePostMode ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400">
              Paste the tag into your {meta.bioLocation}, then enter your{" "}
              {meta.label} handle
            </label>
            <input
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder={meta.placeholder}
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              {platform === "linkedin"
                ? "LinkedIn hides personal About sections from logged-out readers. Drop your tag in a quick Public LinkedIn post (or comment on an existing public post), paste the link below, then delete it right after."
                : platform === "facebook"
                  ? "Facebook keeps personal bios private. Create a quick Public Facebook post with your tag, tap Share → Copy link, paste it below, and delete the post right after."
                  : `Create a quick Public ${meta.label} post with your tag, paste the post link below, then delete it right after.`}
            </p>
            <input
              type="text"
              inputMode="url"
              value={postUrl}
              onChange={(e) => setPostUrl(e.target.value)}
              placeholder={meta.postPlaceholder}
              required
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
            />
          </div>
        )}

        {error && (
          <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
            {error}
          </p>
        )}

        {notice && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
            {notice}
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
            <ShieldCheck className="w-4 h-4" />
          )}
          <span>
            {usePostMode
              ? `Verify ${meta.label} post`
              : `Verify ${meta.label} bio`}
          </span>
        </button>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              setUsePostMode((v) => !v);
              setError(null);
            }}
            className="text-[11px] text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 underline underline-offset-2 cursor-pointer"
          >
            {usePostMode
              ? platform === "facebook"
                ? "Have a public Facebook Page? Verify via bio instead"
                : platform === "linkedin"
                  ? "Have a fully public LinkedIn? Verify via About instead"
                  : "Use bio verification instead (no post needed)"
              : isPostFirstPlatform(platform)
                ? "Use quick public post instead (recommended)"
                : "Or verify with a public post instead"}
          </button>
        </div>
      </form>

      {/* Connected profiles list */}
      {!compact && linkedProfiles.length > 0 && (
        <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 space-y-2">
          <div className="text-[11px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
            Linked to this public key ({linkedProfiles.length})
          </div>
          <div className="space-y-1.5">
            {linkedProfiles.map((p) => {
              const id = `${p.platform}:${p.handle}`;
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200/80 dark:border-neutral-800 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlatformIcon
                      platform={p.platform}
                      className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-300 shrink-0"
                    />
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-neutral-900 dark:text-neutral-100 hover:underline truncate inline-flex items-center gap-1"
                    >
                      <span>{p.display}</span>
                      <ArrowUpRight className="w-3 h-3 opacity-60" />
                    </a>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400">
                      {p.source}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={unlinkingKey === id}
                    onClick={() => handleUnlink(p.platform, p.handle)}
                    title="Unlink this profile"
                    className="p-1 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {unlinkingKey === id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
