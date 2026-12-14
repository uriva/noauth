import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Fingerprint,
  Loader2,
  Plus,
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
  startPlatform: Platform,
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
  instagram: "Your Instagram @username",
  twitter: "Your X @handle",
  facebook: "Paste your Facebook post link",
  linkedin: "Paste your LinkedIn post link",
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
  const startPlatform: Platform = initialPlatform ?? "instagram";
  const mobile = isMobileDevice();
  const linkedProfiles = unified?.profiles ?? [];

  const [platform, setPlatform] = useState<Platform>(startPlatform);
  const [addingAnother, setAddingAnother] = useState(false);
  const [inputs, setInputs] = useState<Record<Platform, string>>(() =>
    createInitialInputs(startPlatform, initialHandle),
  );
  const [tasks, setTasks] = useState<Partial<Record<Platform, TaskStatus>>>({});
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [copiedTag, setCopiedTag] = useState(false);

  // Track latest unified identity so parallel verifications never clobber each other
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
  const postOnly = isPostOnlyPlatform(platform);
  const meta = PLATFORM_META[platform];
  const currentTask = tasks[platform];
  const inputValue = inputs[platform];
  const busy = Boolean(currentTask?.busy);
  const error = currentTask?.error ?? null;
  const errorReason = currentTask?.errorReason ?? null;
  const bioTag = formatBioTag(keypair.publicKey);
  const showSetupForm = compact || linkedProfiles.length === 0 || addingAnother;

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
      setGlobalNotice("Switched to a passkey-backed key.");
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
      setGlobalNotice("Unlocked passkey identity.");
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
      setGlobalNotice("Generated a new keypair.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not generate keypair.",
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
          error: data.error || "Could not find your tag on that profile yet.",
          errorReason: data.reason ?? null,
        });
        return;
      }

      const merged = mergeUnified(data.unified);
      onUnifiedChange(merged);
      updateInput(targetPlatform, "");
      setAddingAnother(false);
      const verifiedViaPost = data.identity?.source === "post";
      updateTask(targetPlatform, { error: null, errorReason: null });
      setGlobalNotice(
        verifiedViaPost
          ? `Verified ${data.identity?.display || targetMeta.label}. You can delete that temporary post now.`
          : `Verified ${data.identity?.display || targetMeta.label}. You're all set!`,
      );
    } catch {
      updateTask(targetPlatform, {
        error: "Network error while checking your profile.",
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

  const renderPlatformInstruction = () => {
    if (platform === "instagram") {
      return mobile ? (
        <>
          Open the <strong>Instagram</strong> app →{" "}
          <strong>Edit profile</strong> → paste into <strong>Bio</strong> →{" "}
          <strong>Done</strong>.
        </>
      ) : (
        <>
          Open{" "}
          <a
            href="https://www.instagram.com/accounts/edit/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 font-medium text-neutral-900 dark:text-white inline-flex items-center gap-0.5"
          >
            <span>Instagram Edit Profile</span>
            <ArrowUpRight className="w-3 h-3" />
          </a>
          , paste the tag into your <strong>Bio</strong>, and click{" "}
          <strong>Submit</strong>.
        </>
      );
    }
    if (platform === "twitter") {
      return mobile ? (
        <>
          Open the <strong>X</strong> app → <strong>Edit profile</strong> →
          paste into <strong>Bio</strong> → <strong>Save</strong>.
        </>
      ) : (
        <>
          Open{" "}
          <a
            href="https://x.com/settings/profile"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 font-medium text-neutral-900 dark:text-white inline-flex items-center gap-0.5"
          >
            <span>X Edit Profile</span>
            <ArrowUpRight className="w-3 h-3" />
          </a>
          , paste the tag into your <strong>Bio</strong>, and click{" "}
          <strong>Save</strong>.
        </>
      );
    }
    if (platform === "facebook") {
      return (
        <>
          Make a quick <strong>public Facebook post</strong> with your tag, tap{" "}
          <strong>Share → Copy link</strong>, and paste the link below. You can
          delete the post right after.
        </>
      );
    }
    return (
      <>
        Make a quick <strong>public LinkedIn post</strong> with your tag, copy
        its link, and paste it below. You can delete the post right after.
      </>
    );
  };

  return (
    <div className="space-y-4">
      {/* Verified profiles summary (returning users) */}
      {!compact && linkedProfiles.length > 0 && (
        <div className="space-y-2.5">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 divide-y divide-emerald-500/15">
            {linkedProfiles.map((p) => {
              const id = `${p.platform}:${p.handle}`;
              return (
                <div
                  key={id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlatformIcon
                      platform={p.platform}
                      className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0"
                    />
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-neutral-900 dark:text-white hover:underline inline-flex items-center gap-0.5 truncate"
                    >
                      <span className="truncate">{p.display}</span>
                      <ArrowUpRight className="w-3 h-3 opacity-60 shrink-0" />
                    </a>
                  </div>
                  <button
                    type="button"
                    disabled={unlinkingKey === id}
                    onClick={() => handleUnlink(p.platform, p.handle)}
                    title={`Unlink ${p.display}`}
                    aria-label={`Unlink ${p.display}`}
                    className="p-1 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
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

          {unlinkError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              {unlinkError}
            </p>
          )}

          {!addingAnother && (
            <button
              type="button"
              onClick={() => {
                setAddingAnother(true);
                setGlobalNotice(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Link another social profile</span>
            </button>
          )}
        </div>
      )}

      {globalNotice && (
        <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
          {globalNotice}
        </p>
      )}

      {/* Clean 1-2-3 guided registration */}
      {showSetupForm && (
        <div className="space-y-4">
          {!compact && linkedProfiles.length > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-900 dark:text-white">
                Add another profile
              </span>
              <button
                type="button"
                onClick={() => setAddingAnother(false)}
                className="text-xs text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Step 1: Pick network */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-neutral-900 dark:text-white">
              1. Pick a profile
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
              {ALL_PLATFORMS.map((p) => {
                const active = platform === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setPlatform(p);
                      setGlobalNotice(null);
                    }}
                    className={`inline-flex flex-col sm:flex-row items-center justify-center gap-1 py-2 px-1.5 rounded-lg text-[11px] font-medium transition-all cursor-pointer ${
                      active
                        ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                        : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                    }`}
                  >
                    <PlatformIcon platform={p} className="w-3.5 h-3.5 shrink-0" />
                    <span>{SHORT_LABELS[p]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Copy & paste tag */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-neutral-900 dark:text-white">
              2. Copy this tag and paste it in {meta.label}
            </div>
            <div className="flex items-center gap-2 rounded-xl bg-neutral-50 dark:bg-[#0b0b0b] border border-neutral-200 dark:border-neutral-800 pl-3 pr-1.5 py-1.5">
              <span className="flex-1 min-w-0 font-mono-code text-xs text-black dark:text-white truncate select-all">
                {bioTag}
              </span>
              <button
                type="button"
                onClick={copyBioTag}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-xs font-medium shrink-0 cursor-pointer"
              >
                {copiedTag ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              {renderPlatformInstruction()}
            </p>
          </div>

          {/* Step 3: Verify */}
          <form onSubmit={handleVerify} className="space-y-2.5">
            <div className="text-xs font-semibold text-neutral-900 dark:text-white">
              3. Enter your {postOnly ? "post link" : "username"} to verify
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
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
            />

            {error && (
              <div className="space-y-1">
                <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                  {error}
                </p>
                {!postOnly && errorReason === "private_or_unavailable" && (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Private profile? Paste a public {meta.label} post link with
                    your tag in the box above instead.
                  </p>
                )}
              </div>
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
              <span>Verify {meta.label}</span>
            </button>
          </form>
        </div>
      )}

      {/* Quiet collapsed "More options" for device transfer, backup, and key management */}
      <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setMoreOpen((v) => !v);
              setKeyError(null);
            }}
            aria-expanded={moreOpen}
            className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white transition-colors cursor-pointer"
          >
            <span>More options</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                moreOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {passkeyBacked ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
              <Fingerprint className="w-3 h-3" />
              <span>Passkey synced</span>
            </span>
          ) : (
            <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-600 hover:text-black dark:text-neutral-300 dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white text-xs font-medium transition-colors disabled:opacity-60 cursor-pointer"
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
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {keyError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
