import { ArrowUpRight, BadgeCheck, KeyRound, ShieldCheck, Smartphone } from "lucide-react";

export type Platform = "instagram" | "twitter" | "facebook" | "linkedin";

export const ALL_PLATFORMS: Platform[] = [
  "instagram",
  "twitter",
  "facebook",
  "linkedin",
];

export const isPostFirstPlatform = (p: Platform): boolean =>
  p === "facebook" || p === "linkedin";

export const isPostOnlyPlatform = (p: Platform): boolean =>
  p === "facebook" || p === "linkedin";

export interface PublicLinkedProfile {
  platform: Platform;
  handle: string;
  display: string;
  url: string;
  source: "bio" | "post";
  verifiedAt: number;
  lastCheckedAt: number;
}

export interface UnifiedIdentity {
  ok: true;
  found: boolean;
  authenticated: boolean;
  publicKey: string;
  fullPublicKey: string | null;
  algorithm: "ml-dsa-65+ed25519" | "ed25519";
  postQuantum: boolean;
  bioTag: string;
  hasAuthenticator: boolean;
  primaryPlatform: Platform | null;
  profiles: PublicLinkedProfile[];
}

export const PLATFORM_META: Record<
  Platform,
  {
    label: string;
    shortLabel: string;
    bioLocation: string;
    placeholder: string;
    postPlaceholder: string;
  }
> = {
  instagram: {
    label: "Instagram",
    shortLabel: "IG",
    bioLocation: "Instagram bio",
    placeholder: "@username or instagram.com/username",
    postPlaceholder: "https://www.instagram.com/p/...",
  },
  twitter: {
    label: "X / Twitter",
    shortLabel: "X",
    bioLocation: "X bio",
    placeholder: "@handle or x.com/handle",
    postPlaceholder: "https://x.com/handle/status/...",
  },
  facebook: {
    label: "Facebook",
    shortLabel: "FB",
    bioLocation: "Facebook bio",
    placeholder: "username or facebook.com/username",
    postPlaceholder: "https://www.facebook.com/share/p/... or .../posts/...",
  },
  linkedin: {
    label: "LinkedIn",
    shortLabel: "IN",
    bioLocation: "LinkedIn About section",
    placeholder: "username or linkedin.com/in/username",
    postPlaceholder:
      "https://www.linkedin.com/posts/... or https://lnkd.in/...",
  },
};

export function PlatformIcon({
  platform,
  className = "w-3.5 h-3.5",
}: {
  platform: Platform;
  className?: string;
}) {
  if (platform === "instagram") {
    return (
      <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    );
  }
  if (platform === "twitter") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    );
  }
  if (platform === "facebook") {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.6-1.5h1.6V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1v2.1H7.7v3h2.6V21h3.2z" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.21 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
    </svg>
  );
}

/**
 * Pure cryptographic identity summary card — shows verified handles and key proof only
 * (zero scraped profile photos, bios, or personal data).
 */
export function VerifiedIdentityCard({
  identity,
}: {
  identity: UnifiedIdentity;
}) {
  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-[#0d0d0d] p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-900 dark:text-white">
          <BadgeCheck className="w-4 h-4 text-sky-500" />
          <span>Authenticated identity</span>
        </span>
        <div className="flex items-center gap-1.5">
          {identity.hasAuthenticator && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium">
              <Smartphone className="w-3 h-3" />
              <span>Authenticator</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neutral-200/70 dark:bg-neutral-800 font-mono-code text-[10px] text-neutral-700 dark:text-neutral-300">
            <ShieldCheck className="w-3 h-3" />
            <span>{identity.postQuantum ? "ML-DSA-65 + Ed25519" : "Ed25519"}</span>
          </span>
        </div>
      </div>

      <div className="rounded-xl bg-white dark:bg-[#141414] border border-neutral-200/80 dark:border-neutral-800 px-3 py-2 flex items-center gap-2">
        <KeyRound className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
        <code className="font-mono-code text-[11px] text-neutral-800 dark:text-neutral-200 truncate">
          {identity.bioTag}
        </code>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {identity.profiles.map((p) => (
          <a
            key={`${p.platform}-${p.handle}`}
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-[#161616] border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-xs font-medium text-neutral-800 dark:text-neutral-200 transition-colors"
          >
            <PlatformIcon platform={p.platform} className="w-3.5 h-3.5" />
            <span>{p.display}</span>
            <ArrowUpRight className="w-3 h-3 opacity-50" />
          </a>
        ))}
      </div>

      <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
        Auth proof only — NoAuth never stores or exposes your photos, bio, or personal profile data.
      </p>
    </div>
  );
}
