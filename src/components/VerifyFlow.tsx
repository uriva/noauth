import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  User,
} from "lucide-react";
import {
  formatBioTag,
  formatSecretBackup,
  generatePQKeypair,
  importSecretBackup,
  saveStoredKeypair,
  signMessageWithKeypair,
  type StoredPQKeypair,
} from "../lib/clientCrypto";
import {
  AuthenticatorPairPanel,
  AuthenticatorUnlockForm,
} from "./AuthenticatorPanel";
import { DeviceTransferPanel } from "./DeviceTransferPanel";
import {
  ALL_PLATFORMS,
  isPostFirstPlatform,
  isPostOnlyPlatform,
  PLATFORM_META,
  PlatformIcon,
  type Platform,
  type UnifiedIdentity,
} from "./PlatformUI";

type VerifyMode = "bio" | "post";
type TaskKey = `${Platform}:${VerifyMode}`;

interface PlatformTabDraft {
  handle: string;
  postUrl: string;
  usePostMode: boolean;
}

interface TaskStatus {
  busy: boolean;
  error: string | null;
  errorReason: string | null;
  notice: string | null;
}

const createInitialDrafts = (
  startPlatform: Platform,
  initialHandle?: string,
): Record<Platform, PlatformTabDraft> => ({
  instagram: {
    handle: startPlatform === "instagram" ? (initialHandle ?? "") : "",
    postUrl: "",
    usePostMode: isPostFirstPlatform("instagram"),
  },
  twitter: {
    handle: startPlatform === "twitter" ? (initialHandle ?? "") : "",
    postUrl: "",
    usePostMode: isPostFirstPlatform("twitter"),
  },
  facebook: {
    handle: startPlatform === "facebook" ? (initialHandle ?? "") : "",
    postUrl: "",
    usePostMode: isPostFirstPlatform("facebook"),
  },
  linkedin: {
    handle: startPlatform === "linkedin" ? (initialHandle ?? "") : "",
    postUrl: "",
    usePostMode: isPostFirstPlatform("linkedin"),
  },
});

export function VerifyFlow({
  keypair,
  unified,
  onKeypairChange,
  onUnifiedChange,
  onRefreshUnified,
  compact = false,
  initialPlatform,
  initialHandle,
}: {
  keypair: StoredPQKeypair;
  unified: UnifiedIdentity | null;
  onKeypairChange: (kp: StoredPQKeypair) => void;
  onUnifiedChange: (next: UnifiedIdentity) => void;
  onRefreshUnified?: (publicKey: string) => void;
  compact?: boolean;
  initialPlatform?: Platform;
  initialHandle?: string;
}) {
  const startPlatform = initialPlatform ?? "twitter";
  const [platform, setPlatform] = useState<Platform>(startPlatform);
  const [drafts, setDrafts] = useState<Record<Platform, PlatformTabDraft>>(() =>
    createInitialDrafts(startPlatform, initialHandle),
  );
  const [tasks, setTasks] = useState<Partial<Record<TaskKey, TaskStatus>>>({});
  const [showFormForVerified, setShowFormForVerified] = useState<
    Partial<Record<Platform, boolean>>
  >({});
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [copiedTag, setCopiedTag] = useState(false);

  // Track latest unified identity so parallel verifications never clobber each other
  const unifiedRef = useRef<UnifiedIdentity | null>(unified);
  unifiedRef.current = unified;

  // Progressive disclosure drawers
  const [drawer, setDrawer] = useState<
    "none" | "transfer" | "pair" | "unlock" | "backup"
  >("none");
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [importInput, setImportInput] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [unlinkingKey, setUnlinkingKey] = useState<string | null>(null);

  const currentDraft = drafts[platform];
  const postOnly = isPostOnlyPlatform(platform);
  const usePostMode = postOnly || currentDraft.usePostMode;
  const currentMode: VerifyMode = usePostMode ? "post" : "bio";
  const currentTaskKey: TaskKey = `${platform}:${currentMode}`;
  const currentTask = tasks[currentTaskKey];
  const handle = currentDraft.handle;
  const postUrl = currentDraft.postUrl;
  const busy = Boolean(currentTask?.busy);
  const error = currentTask?.error ?? null;
  const errorReason = currentTask?.errorReason ?? null;
  const notice = currentTask?.notice ?? globalNotice;

  const updateDraft = (
    targetPlatform: Platform,
    patch: Partial<PlatformTabDraft>,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [targetPlatform]: { ...prev[targetPlatform], ...patch },
    }));
  };

  const updateTask = (key: TaskKey, patch: Partial<TaskStatus>) => {
    setTasks((prev) => {
      const existing = prev[key] ?? {
        busy: false,
        error: null,
        errorReason: null,
        notice: null,
      };
      return { ...prev, [key]: { ...existing, ...patch } };
    });
  };

  const isPlatformBusy = (p: Platform): boolean =>
    Boolean(tasks[`${p}:bio`]?.busy || tasks[`${p}:post`]?.busy);

  const bioTag = formatBioTag(keypair.publicKey);
  const meta = PLATFORM_META[platform];
  const linkedProfiles = unified?.profiles ?? [];
  const connectedPlatforms = new Set(linkedProfiles.map((p) => p.platform));
  const platformProfiles = linkedProfiles.filter(
    (p) => p.platform === platform,
  );
  const platformNotice =
    tasks[`${platform}:post`]?.notice ??
    tasks[`${platform}:bio`]?.notice ??
    globalNotice;
  const isCurrentPlatformVerified = platformProfiles.length > 0;
  const formOpen =
    !isCurrentPlatformVerified || Boolean(showFormForVerified[platform]);

  const toggleDrawer = (next: "transfer" | "pair" | "unlock" | "backup") => {
    setDrawer((cur) => (cur === next ? "none" : next));
    setKeyError(null);
  };

  const handleSelectPlatform = (next: Platform) => {
    if (next === platform) return;
    setPlatform(next);
    setGlobalNotice(null);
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
      const fresh = await generatePQKeypair();
      saveStoredKeypair(fresh);
      onKeypairChange(fresh);
      setDrawer("none");
      setGlobalNotice("Generated a fresh post-quantum keypair locally.");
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
      setDrawer("none");
      setGlobalNotice("Imported your post-quantum identity keypair.");
    } catch (err) {
      setKeyError(
        err instanceof Error ? err.message : "Could not import secret key.",
      );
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
      hasAuthenticator: incoming.hasAuthenticator || prev.hasAuthenticator,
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
    const targetDraft = drafts[targetPlatform];
    const targetUsePost =
      isPostOnlyPlatform(targetPlatform) || targetDraft.usePostMode;
    const targetMode: VerifyMode = targetUsePost ? "post" : "bio";
    const taskKey: TaskKey = `${targetPlatform}:${targetMode}`;
    const targetMeta = PLATFORM_META[targetPlatform];
    const targetPublicKey = keypair.publicKey;
    const targetFullPublicKey = keypair.fullPublicKey;

    if (tasks[taskKey]?.busy) return;

    setGlobalNotice(null);
    updateTask(taskKey, {
      busy: true,
      error: null,
      errorReason: null,
      notice: null,
    });
    try {
      const payload = targetUsePost
        ? {
            platform: targetPlatform,
            publicKey: targetPublicKey,
            fullPublicKey: targetFullPublicKey,
            postUrl: targetDraft.postUrl.trim(),
          }
        : {
            platform: targetPlatform,
            publicKey: targetPublicKey,
            fullPublicKey: targetFullPublicKey,
            handle: targetDraft.handle.trim(),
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
        updateTask(taskKey, {
          error: data.error || "Could not verify that profile yet.",
          errorReason: data.reason ?? null,
        });
        return;
      }

      const merged = mergeUnified(data.unified);
      onUnifiedChange(merged);
      updateDraft(
        targetPlatform,
        targetMode === "post" ? { postUrl: "" } : { handle: "" },
      );
      setShowFormForVerified((prev) => ({ ...prev, [targetPlatform]: false }));
      const verifiedViaPost = data.identity?.source === "post";
      updateTask(taskKey, {
        error: null,
        errorReason: null,
        notice: verifiedViaPost
          ? `Verified ${data.identity?.display || targetMeta.label}! You can delete that temporary post now.`
          : `Verified ${data.identity?.display || targetMeta.label}! Keep the tag in your bio so apps can verify you live.`,
      });
      // Prompt Authenticator QR pairing gently once their first profile is verified
      if (!merged.hasAuthenticator && !compact) {
        setDrawer("pair");
      }
    } catch {
      updateTask(taskKey, {
        error: "Network error while checking your profile.",
        errorReason: null,
      });
    } finally {
      updateTask(taskKey, { busy: false });
    }
  };

  const handleUnlink = async (p: Platform, h: string) => {
    const id = `${p}:${h}`;
    setUnlinkingKey(id);
    updateTask(currentTaskKey, { error: null, errorReason: null });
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
      }
    } catch {
      updateTask(currentTaskKey, {
        error: "Could not unlink profile right now.",
        errorReason: null,
      });
    } finally {
      setUnlinkingKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Step 1: Compact Post-Quantum Bio Tag */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-medium text-neutral-500 dark:text-neutral-400">
            <KeyRound className="w-3.5 h-3.5" />
            <span>
              {usePostMode
                ? "Step 1 · Copy into a public post"
                : `Step 1 · Copy into your ${meta.bioLocation}`}
            </span>
          </span>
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

        <div className="rounded-xl bg-white dark:bg-[#0b0b0b] border border-neutral-200/90 dark:border-neutral-800 px-3 py-2.5 font-mono-code text-xs sm:text-[13px] text-black dark:text-white break-all select-all">
          {bioTag}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-neutral-500 dark:text-neutral-400">
          <button
            type="button"
            onClick={() => toggleDrawer("unlock")}
            className="ml-auto underline underline-offset-2 hover:text-black dark:hover:text-white cursor-pointer"
          >
            {compact
              ? "Restore existing account"
              : "Already have an account? Restore with Authenticator"}
          </button>
        </div>

        {drawer === "unlock" && (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0b0b0b] p-3.5 space-y-3 animate-fade-in">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
                <Smartphone className="w-3.5 h-3.5" />
                <span>Restore account with Authenticator app</span>
              </span>
              <button
                type="button"
                onClick={() => setDrawer("none")}
                className="text-[11px] text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Use this if you already set up NoAuth on another device and paired
              an Authenticator app. Or scan the{" "}
              <span className="font-medium text-neutral-700 dark:text-neutral-300">
                Copy to mobile
              </span>{" "}
              QR on your other device.
            </p>
            <AuthenticatorUnlockForm
              onUnlocked={({
                keypair: unlockedKp,
                unified: unlockedUnified,
              }) => {
                onKeypairChange(unlockedKp);
                unifiedRef.current = unlockedUnified;
                onUnifiedChange(unlockedUnified);
                setDrawer("none");
                setGlobalNotice(
                  "Restored your account via Authenticator app!",
                );
              }}
            />
          </div>
        )}
      </div>

      {/* Step 2: Crush Swipe-style 4-platform selector */}
      <div className="space-y-3">
        <div className="text-[11px] uppercase tracking-wider font-medium text-neutral-500 dark:text-neutral-400">
          Step 2 · Verify your profile
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800">
          {ALL_PLATFORMS.map((p) => {
            const active = platform === p;
            const isLinked = connectedPlatforms.has(p);
            const pBusy = isPlatformBusy(p);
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
                {pBusy ? (
                  <Loader2
                    aria-label="Verifying"
                    className="w-3 h-3 animate-spin text-neutral-500 dark:text-neutral-400 shrink-0"
                  />
                ) : (
                  isLinked && (
                    <span
                      aria-label="Verified"
                      className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    />
                  )
                )}
              </button>
            );
          })}
        </div>

        {!formOpen ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-xs">
                  {platformProfiles.map((p) => (
                    <a
                      key={`${p.platform}:${p.handle}`}
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-neutral-900 dark:text-white hover:underline inline-flex items-center gap-0.5 truncate"
                    >
                      <span>{p.display}</span>
                      <ArrowUpRight className="w-3 h-3 opacity-60 shrink-0" />
                    </a>
                  ))}
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Verified
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setShowFormForVerified((prev) => ({
                    ...prev,
                    [platform]: true,
                  }))
                }
                className="text-[11px] text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white underline underline-offset-2 shrink-0 cursor-pointer"
              >
                Add another
              </button>
            </div>
            {platformNotice && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
                {platformNotice}
              </p>
            )}
          </div>
        ) : (
          <>
            {/* Clear Bio vs. Public post mode selector (hidden on post-only platforms like FB & LinkedIn) */}
            {!postOnly && (
              <div
                role="tablist"
                aria-label="Verification method"
                className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-neutral-100/80 dark:bg-neutral-900/80 border border-neutral-200/80 dark:border-neutral-800"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!usePostMode}
                  onClick={() => {
                    updateDraft(platform, { usePostMode: false });
                    setGlobalNotice(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    !usePostMode
                      ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                  }`}
                >
                  {tasks[`${platform}:bio`]?.busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <User className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Bio</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={usePostMode}
                  onClick={() => {
                    updateDraft(platform, { usePostMode: true });
                    setGlobalNotice(null);
                  }}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    usePostMode
                      ? "bg-white dark:bg-[#1a1a1a] text-black dark:text-white shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
                  }`}
                >
                  {tasks[`${platform}:post`]?.busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Public post</span>
                </button>
              </div>
            )}

            <form onSubmit={handleVerify} className="space-y-3">
              {!usePostMode ? (
                <input
                  type="text"
                  value={handle}
                  onChange={(e) =>
                    updateDraft(platform, { handle: e.target.value })
                  }
                  placeholder={meta.placeholder}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
                />
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    {platform === "linkedin"
                      ? "Drop your tag in a quick Public LinkedIn post (or comment on an existing public post), paste the link below, then delete it right after."
                      : platform === "facebook"
                        ? "Create a quick Public Facebook post with your tag, tap Share → Copy link, paste it below, and delete it right after."
                        : `Create a quick Public ${meta.label} post with your tag, paste the link below, then delete it right after.`}
                  </p>
                  <input
                    type="text"
                    inputMode="url"
                    value={postUrl}
                    onChange={(e) =>
                      updateDraft(platform, { postUrl: e.target.value })
                    }
                    placeholder={meta.postPlaceholder}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0d0d0d] border border-neutral-200 dark:border-neutral-800 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
                  />
                </div>
              )}

              {error && (
                <div className="space-y-1.5">
                  <p className="text-xs text-rose-600 dark:text-rose-400 leading-relaxed">
                    {error}
                  </p>
                  {!usePostMode && errorReason === "private_or_unavailable" && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDraft(platform, { usePostMode: true });
                        updateTask(currentTaskKey, {
                          error: null,
                          errorReason: null,
                        });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-neutral-900 dark:text-white underline underline-offset-2 cursor-pointer"
                    >
                      <span>Switch to Public post</span>
                    </button>
                  )}
                </div>
              )}

              {notice && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 leading-relaxed">
                  {notice}
                </p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-black text-white hover:bg-neutral-800 dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-neutral-200 text-sm font-medium transition-colors disabled:opacity-60 cursor-pointer"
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
                {isCurrentPlatformVerified && (
                  <button
                    type="button"
                    onClick={() =>
                      setShowFormForVerified((prev) => ({
                        ...prev,
                        [platform]: false,
                      }))
                    }
                    className="px-3.5 py-2.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-500 hover:text-black dark:text-neutral-400 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </div>

      {/* Connected profiles list */}
      {!compact && linkedProfiles.length > 0 && (
        <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 space-y-2">
          <div className="text-[11px] uppercase tracking-wider font-medium text-neutral-400 dark:text-neutral-500">
            Linked to this key ({linkedProfiles.length})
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

      {/* Progressive disclosure bar: Copy to mobile QR / Authenticator App QR / Secret backup */}
      <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => toggleDrawer("transfer")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              drawer === "transfer"
                ? "border-black dark:border-white text-black dark:text-white"
                : "border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-black dark:hover:border-white"
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Copy to mobile</span>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer("pair")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              drawer === "pair"
                ? "border-black dark:border-white text-black dark:text-white"
                : "border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-black dark:hover:border-white"
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>
              {unified?.hasAuthenticator
                ? "Authenticator paired"
                : "Scan with Authenticator app"}
            </span>
            {unified?.hasAuthenticator && (
              <Check className="w-3 h-3 text-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleDrawer("backup")}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              drawer === "backup"
                ? "border-black dark:border-white text-black dark:text-white"
                : "border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 hover:text-black dark:hover:text-white"
            }`}
          >
            <span>Key backup</span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${
                drawer === "backup" ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {drawer === "transfer" && <DeviceTransferPanel keypair={keypair} />}

        {drawer === "pair" && (
          <AuthenticatorPairPanel
            keypair={keypair}
            unified={unified}
            onPaired={() => onRefreshUnified?.(keypair.publicKey)}
          />
        )}

        {drawer === "backup" && (
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#141414] p-4 space-y-3 animate-fade-in">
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
                placeholder="Paste noauth_pq_sk:... from another device"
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
    </div>
  );
}
