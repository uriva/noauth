import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronDown,
  Copy,
  Fingerprint,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import {
  createPasskeyIdentity,
  formatBioTag,
  formatSecretBackup,
  generatePQKeypair,
  isPasskeyIdentity,
  isPlatformPasskeyAvailable,
  resolveSigningKeypair,
  saveStoredKeypair,
  signMessageWithIdentity,
  unlockPasskeyIdentity,
  type ActiveIdentity,
} from "../lib/clientCrypto";
import { isMobileDevice } from "../lib/device";
import { DeviceTransferPanel, KeyImportForm } from "./DeviceTransferPanel";
import {
  ALL_PLATFORMS,
  isPostOnlyPlatform,
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type UnifiedIdentity,
} from "./PlatformUI";

interface TaskStatus {
  busy: boolean;
  error: string | null;
  errorReason: string | null;
}

const createInitialInputs = (
  startPlatform: Platform | null,
  initialHandle?: string,
): Record<Platform, string> => ({
  instagram: startPlatform === "instagram" ? (initialHandle ?? "") : "",
  twitter: startPlatform === "twitter" ? (initialHandle ?? "") : "",
  facebook: startPlatform === "facebook" ? (initialHandle ?? "") : "",
  linkedin: startPlatform === "linkedin" ? (initialHandle ?? "") : "",
});

const detectPlatformFromUrl = (raw: string): Platform | null => {
  const lower = raw.trim().toLowerCase();
  if (/(?:instagram\.com|instagr\.am)\//i.test(lower)) return "instagram";
  if (/(?:x\.com|twitter\.com)\//i.test(lower)) return "twitter";
  if (/(?:facebook\.com|fb\.com|fb\.watch)\//i.test(lower)) return "facebook";
  if (/(?:linkedin\.com|lnkd\.in)\//i.test(lower)) return "linkedin";
  return null;
};

const INPUT_PLACEHOLDERS: Record<Platform, string> = {
  instagram: "@username",
  twitter: "@handle",
  facebook: "Paste post link",
  linkedin: "Paste post link",
};

const SHORT_LABELS: Record<Platform, string> = {
  instagram: "Instagram",
  twitter: "X",
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

export function VerifyFlow({
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  compact = false,
  initialPlatform,
  initialHandle,
}: {
  keypair: ActiveIdentity;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: ActiveIdentity) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  onRefreshUnified?: (publicKey: string) => void;
  compact?: boolean;
  initialPlatform?: Platform;
  initialHandle?: string;
}) {
  const mobile = isMobileDevice();
  const linkedProfiles = unified?.profiles ?? [];
  const linkedPlatforms = new Set(linkedProfiles.map((p) => p.platform));
  const availablePlatforms = ALL_PLATFORMS.filter(
    (p) => !linkedPlatforms.has(p),
  );

  const [platform, setPlatform] = useState<Platform | null>(
    initialPlatform ?? null,
  );
  const [inputs, setInputs] = useState<Record<Platform, string>>(() =>
    createInitialInputs(initialPlatform ?? null, initialHandle),
  );
  const [tasks, setTasks] = useState<Partial<Record<Platform, TaskStatus>>>({});
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [copiedTag, setCopiedTag] = useState(false);

  const unifiedRef = useRef<UnifiedIdentity | null>(unified);
  unifiedRef.current = unified;

  // Quiet progressive disclosure for power-user actions
  const [moreOpen, setMoreOpen] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [unlinkingKey, setUnlinkingKey] = useState<string | null>(null);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  const passkeyBacked = isPasskeyIdentity(keypair);
  const [webAuthnAvailable, setWebAuthnAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void isPlatformPasskeyAvailable().then((ok) => {
      if (!cancelled) setWebAuthnAvailable(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const postOnly = platform ? isPostOnlyPlatform(platform) : false;
  const meta = platform ? PLATFORM_META[platform] : null;
  const currentTask = platform ? tasks[platform] : undefined;
  const inputValue = platform ? inputs[platform] : "";
  const busy = Boolean(currentTask?.busy);
  const error = currentTask?.error ?? null;
  const errorReason = currentTask?.errorReason ?? null;
  const bioTag = formatBioTag(keypair.publicKey);

  const updateInput = (targetPlatform: Platform, value: string) => {
    setInputs((prev) => ({ ...prev, [targetPlatform]: value }));
  };

  const updateTask = (key: Platform, patch: Partial<TaskStatus>) => {
    setTasks((prev) => {
      const existing = prev[key] ?? {
        busy: false,
        error: null,
        errorReason: null,
      };
      return { ...prev, [key]: { ...existing, ...patch } };
    });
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
    setKeyError(null);
    setKeyBusy("copy");
    try {
      const concrete = await resolveSigningKeypair(keypair);
      await navigator.clipboard.writeText(formatSecretBackup(concrete));
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not unlock secret backup.",
      );
    } finally {
      setKeyBusy(null);
    }
  };

  const handleCreatePasskey = async () => {
    setKeyError(null);
    setKeyBusy("create-passkey");
    try {
      const fresh = await createPasskeyIdentity();
      onKeypairChange(fresh);
      setMoreOpen(false);
      setShowTransfer(false);
      setGlobalNotice("Switched to a passkey.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not create passkey.",
      );
    } finally {
      setKeyBusy(null);
    }
  };

  const handleUnlockPasskey = async () => {
    setKeyError(null);
    setKeyBusy("unlock-passkey");
    try {
      const restored = await unlockPasskeyIdentity();
      onKeypairChange(restored);
      setMoreOpen(false);
      setShowTransfer(false);
      setGlobalNotice("Unlocked passkey.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not unlock passkey.",
      );
    } finally {
      setKeyBusy(null);
    }
  };

  const handleRotateKey = async () => {
    setKeyError(null);
    setKeyBusy("rotate");
    try {
      const fresh = await generatePQKeypair();
      saveStoredKeypair(fresh);
      onKeypairChange(fresh);
      setMoreOpen(false);
      setShowTransfer(false);
      setGlobalNotice("Created a new key.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not create new key.",
      );
    } finally {
      setKeyBusy(null);
    }
  };

  const mergeUnified = (incoming: UnifiedIdentity): UnifiedIdentity => {
    const prev = unifiedRef.current;
    if (!prev || prev.publicKey !== incoming.publicKey) {
      unifiedRef.current = incoming;
      return incoming;
    }
    const byId = new Map(
      prev.profiles.map((p) => [`${p.platform}:${p.handle}`, p]),
    );
    for (const p of incoming.profiles) {
      byId.set(`${p.platform}:${p.handle}`, p);
    }
    const merged: UnifiedIdentity = {
      ...incoming,
      profiles: Array.from(byId.values()).sort(
        (a, b) => a.verifiedAt - b.verifiedAt,
      ),
    };
    unifiedRef.current = merged;
    return merged;
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platform) return;
    const targetPlatform = platform;
    const rawValue = inputs[targetPlatform].trim();
    const targetPostOnly = isPostOnlyPlatform(targetPlatform);
    const targetMeta = PLATFORM_META[targetPlatform];

    if (!rawValue || tasks[targetPlatform]?.busy) return;

    setGlobalNotice(null);
    updateTask(targetPlatform, {
      busy: true,
      error: null,
      errorReason: null,
    });
    try {
      const payload = targetPostOnly
        ? {
            platform: targetPlatform,
            publicKey: keypair.publicKey,
            fullPublicKey: keypair.fullPublicKey,
            postUrl: rawValue,
          }
        : {
            platform: targetPlatform,
            publicKey: keypair.publicKey,
            fullPublicKey: keypair.fullPublicKey,
            handle: rawValue,
          };

      const res = await fetch("/api/web/verify-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        reason?: string;
        error?: string;
        identity?: { display?: string; source?: "bio" | "post" };
        unified?: UnifiedIdentity;
      };

      if (!res.ok || !data.ok || !data.unified) {
        updateTask(targetPlatform, {
          error: data.error || "Tag not found yet.",
          errorReason: data.reason ?? null,
        });
        return;
      }

      const merged = mergeUnified(data.unified);
      onUnifiedChange(merged);
      updateInput(targetPlatform, "");
      setPlatform(null);
      const verifiedViaPost = data.identity?.source === "post";
      updateTask(targetPlatform, { error: null, errorReason: null });
      setGlobalNotice(
        verifiedViaPost
          ? `Verified ${data.identity?.display || targetMeta.label}. You can delete that post now.`
          : `Verified ${data.identity?.display || targetMeta.label}!`,
      );
    } catch {
      updateTask(targetPlatform, {
        error: "Network error. Try again.",
        errorReason: null,
      });
    } finally {
      updateTask(targetPlatform, { busy: false });
    }
  };

  const handleUnlink = async (p: Platform, h: string) => {
    const id = `${p}:${h}`;
    setUnlinkingKey(id);
    setUnlinkError(null);
    setGlobalNotice(null);
    try {
      const timestamp = Date.now();
      const message = `noauth:unlink:${p}:${h}:${timestamp}`;
      const signature = await signMessageWithIdentity(keypair, message);

      const res = await fetch("/api/web/unlink", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: p,
          handle: h,
          publicKey: keypair.publicKey,
          fullPublicKey: keypair.fullPublicKey,
          timestamp,
          signature,
        }),
      });
      if (res.ok) {
        const refreshed = await fetch(
          `/api/web/key/${encodeURIComponent(keypair.publicKey)}`,
          { cache: "no-store" },
        );
        if (refreshed.ok) {
          const next = (await refreshed.json()) as UnifiedIdentity;
          unifiedRef.current = next;
          onUnifiedChange(next);
        }
      } else {
        setUnlinkError("Could not unlink profile right now.");
      }
    } catch {
      setUnlinkError("Could not unlink profile right now.");
    } finally {
      setUnlinkingKey(null);
    }
  };

  const renderPasteAction = () => {
    if (platform === "instagram") {
      return mobile ? (
        <span>Paste in Instagram → Edit profile → Bio</span>
      ) : (
        <a
          href="https://www.instagram.com/accounts/edit/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
        >
          <span>Paste in Instagram bio</span>
          <ArrowUpRight className="w-4 h-4" />
        </a>
      );
    }
    if (platform === "twitter") {
      return mobile ? (
        <span>Paste in X → Edit profile → Bio</span>
      ) : (
        <a
          href="https://x.com/settings/profile"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 underline underline-offset-4 hover:opacity-80"
        >
          <span>Paste in X bio</span>
          <ArrowUpRight className="w-4 h-4" />
        </a>
      );
    }
    if (platform === "facebook") {
      return <span>Post it publicly on Facebook and copy the link</span>;
    }
    return <span>Post it publicly on LinkedIn and copy the link</span>;
  };

  return (
    <div className="space-y-6">
      {/* Focused single-platform verification screen */}
      {platform && meta ? (
        <div className="space-y-5 animate-fade-in">
          <button
            type="button"
            onClick={() => {
              setPlatform(null);
              setGlobalNotice(null);
            }}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2.5">
            <PlatformIcon platform={platform} className="w-6 h-6 shrink-0" />
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
              Verify {SHORT_LABELS[platform]}
            </h2>
          </div>

          {/* Step 1: Copy */}
          <div className="space-y-2">
            <div className="text-sm font-semibold text-neutral-900 dark:text-white">
              1. Copy your tag
            </div>
            <div className="flex items-center gap-2 rounded-2xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 pl-3.5 pr-2 py-2">
              <span className="flex-1 min-w-0 font-mono-code text-sm text-black dark:text-white truncate select-all">
                {bioTag}
              </span>
              <button
                type="button"
                onClick={copyBioTag}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium shrink-0 cursor-pointer"
              >
                {copiedTag ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Step 2: Paste */}
          <div className="space-y-1">
            <div className="text-sm font-semibold text-neutral-900 dark:text-white">
              2. {renderPasteAction()}
            </div>
          </div>

          {/* Step 3: Verify */}
          <form onSubmit={handleVerify} className="space-y-3">
            <div className="text-sm font-semibold text-neutral-900 dark:text-white">
              3. Enter your {postOnly ? "post link" : "username"}
            </div>
            <input
              type="text"
              value={inputValue}
              onChange={(e) => {
                const nextVal = e.target.value;
                const detected = detectPlatformFromUrl(nextVal);
                if (detected && detected !== platform) {
                  updateInput(detected, nextVal);
                  setPlatform(detected);
                } else {
                  updateInput(platform, nextVal);
                }
              }}
              placeholder={INPUT_PLACEHOLDERS[platform]}
              required
              autoFocus
              className="w-full px-4 py-3.5 rounded-2xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-base text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
            />

            {error && (
              <p className="text-sm text-rose-600 dark:text-rose-400">
                {error}
                {!postOnly && errorReason === "private_or_unavailable"
                  ? " Private profile? Paste a public post link instead."
                  : ""}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-4 rounded-2xl bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-base font-medium transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
              <span>Verify {SHORT_LABELS[platform]}</span>
            </button>
          </form>
        </div>
      ) : (
        /* Main picker screen: existing verified profiles + add ones you don't have yet */
        <div className="space-y-6 animate-fade-in">
          {!compact && linkedProfiles.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
                Your profiles
              </h2>
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 divide-y divide-emerald-500/15">
                {linkedProfiles.map((p) => {
                  const id = `${p.platform}:${p.handle}`;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-3 px-4 py-3.5 text-base"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlatformIcon
                          platform={p.platform}
                          className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0"
                        />
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-neutral-900 dark:text-white hover:underline inline-flex items-center gap-1 truncate"
                        >
                          <span className="truncate">{p.display}</span>
                          <BadgeCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        </a>
                      </div>
                      <button
                        type="button"
                        disabled={unlinkingKey === id}
                        onClick={() => handleUnlink(p.platform, p.handle)}
                        title={`Remove ${p.display}`}
                        aria-label={`Remove ${p.display}`}
                        className="p-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {unlinkingKey === id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>

              {unlinkError && (
                <p className="text-sm text-rose-600 dark:text-rose-400">
                  {unlinkError}
                </p>
              )}
            </div>
          )}

          {globalNotice && (
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
              {globalNotice}
            </p>
          )}

          {availablePlatforms.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
                {linkedProfiles.length > 0
                  ? "Add another profile"
                  : "Pick a profile to verify"}
              </h2>

              <div className="grid grid-cols-2 gap-2.5">
                {availablePlatforms.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setPlatform(p);
                      setGlobalNotice(null);
                    }}
                    className="flex items-center justify-center gap-2.5 px-4 py-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] hover:border-black dark:hover:border-white text-base font-medium text-neutral-900 dark:text-white transition-colors cursor-pointer"
                  >
                    <PlatformIcon platform={p} className="w-5 h-5 shrink-0" />
                    <span>{SHORT_LABELS[p]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quiet collapsed "More options" for device transfer, backup, and key management */}
      <div className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setMoreOpen((v) => !v);
              setKeyError(null);
            }}
            aria-expanded={moreOpen}
            className="inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span>More options</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${
                moreOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {passkeyBacked ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Fingerprint className="w-3.5 h-3.5" />
              <span>Passkey synced</span>
            </span>
          ) : (
            <span className="text-xs text-neutral-400 dark:text-neutral-500">
              Saved on this device
            </span>
          )}
        </div>

        {moreOpen && (
          <div className="space-y-3 animate-fade-in">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTransfer((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                  showTransfer
                    ? "border-black dark:border-white text-black dark:text-white"
                    : "border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-black dark:hover:border-white"
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Use on another device</span>
              </button>

              <button
                type="button"
                disabled={keyBusy !== null}
                onClick={copySecretKey}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
              >
                {keyBusy === "copy" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : copiedSecret ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Backup copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy backup key</span>
                  </>
                )}
              </button>

              {webAuthnAvailable && !passkeyBacked && (
                <button
                  type="button"
                  disabled={keyBusy !== null}
                  onClick={handleCreatePasskey}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {keyBusy === "create-passkey" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Fingerprint className="w-3.5 h-3.5" />
                  )}
                  <span>Switch to passkey</span>
                </button>
              )}

              {webAuthnAvailable && (
                <button
                  type="button"
                  disabled={keyBusy !== null}
                  onClick={handleUnlockPasskey}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {keyBusy === "unlock-passkey" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Fingerprint className="w-3.5 h-3.5" />
                  )}
                  <span>Unlock passkey</span>
                </button>
              )}

              <button
                type="button"
                disabled={keyBusy !== null}
                onClick={passkeyBacked ? handleCreatePasskey : handleRotateKey}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
              >
                {keyBusy === "rotate" || keyBusy === "create-passkey" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Start over</span>
              </button>
            </div>

            {showTransfer && <DeviceTransferPanel keypair={keypair} />}

            <KeyImportForm
              onImported={(imported) => {
                onKeypairChange(imported);
                setMoreOpen(false);
                setShowTransfer(false);
                setGlobalNotice("Imported your key.");
              }}
            />

            {keyError && (
              <p className="text-sm text-rose-600 dark:text-rose-400">
                {keyError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
