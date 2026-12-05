import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, BadgeCheck, KeyRound } from "lucide-react";

export type Platform = "instagram" | "twitter" | "facebook" | "linkedin";

export const ALL_PLATFORMS: Platform[] = [
  "instagram",
  "twitter",
  "facebook",
  "linkedin",
];

export const isPostFirstPlatform = (p: Platform): boolean =>
  p === "facebook" || p === "linkedin";

export interface ProfileHighlight {
  platform: Platform;
  text: string;
  url?: string;
  createdAt?: string;
}

export interface ProfileBioItem {
  platform: Platform;
  text: string;
}

export interface ProfilePhotoSlide {
  url: string;
  platform: Platform;
}

export interface PublicLinkedProfile {
  platform: Platform;
  handle: string;
  display: string;
  url: string;
  source: "bio" | "post";
  verifiedAt: number;
  lastCheckedAt: number;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  highlights: ProfileHighlight[];
}

export interface UnifiedIdentity {
  ok: true;
  found: boolean;
  publicKey: string;
  fullPublicKey: string | null;
  algorithm: "ml-dsa-65+ed25519" | "ed25519";
  postQuantum: boolean;
  bioTag: string;
  hasAuthenticator: boolean;
  displayName: string | null;
  bio: string | null;
  bios: ProfileBioItem[];
  avatarUrl: string | null;
  photos: ProfilePhotoSlide[];
  highlights: ProfileHighlight[];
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
    gradientClass: string;
  }
> = {
  instagram: {
    label: "Instagram",
    shortLabel: "IG",
    bioLocation: "Instagram bio",
    placeholder: "@username or instagram.com/username",
    postPlaceholder: "https://www.instagram.com/p/...",
    gradientClass: "from-zinc-900 via-rose-950 to-amber-950",
  },
  twitter: {
    label: "X / Twitter",
    shortLabel: "X",
    bioLocation: "X bio",
    placeholder: "@handle or x.com/handle",
    postPlaceholder: "https://x.com/handle/status/...",
    gradientClass: "from-neutral-950 via-zinc-900 to-slate-950",
  },
  facebook: {
    label: "Facebook",
    shortLabel: "FB",
    bioLocation: "Facebook page intro",
    placeholder: "facebook.com/username",
    postPlaceholder: "https://www.facebook.com/share/p/... or .../posts/...",
    gradientClass: "from-slate-950 via-blue-950 to-indigo-950",
  },
  linkedin: {
    label: "LinkedIn",
    shortLabel: "IN",
    bioLocation: "LinkedIn About section",
    placeholder: "linkedin.com/in/your-name",
    postPlaceholder:
      "https://www.linkedin.com/posts/... or https://lnkd.in/...",
    gradientClass: "from-slate-950 via-sky-950 to-zinc-900",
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

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Crush-style visual identity card built automatically from all social profiles
 * that share the same Ed25519 public key.
 */
export function VerifiedIdentityCard({
  identity,
}: {
  identity: UnifiedIdentity;
}) {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [slide, setSlide] = useState(0);
  const tapStartRef = useRef<{ x: number; y: number } | null>(null);

  const primaryPlatform: Platform = identity.primaryPlatform ?? "twitter";
  const rawPhotos: ProfilePhotoSlide[] =
    identity.photos.length > 0
      ? identity.photos
      : identity.avatarUrl
        ? [{ url: identity.avatarUrl, platform: primaryPlatform }]
        : [];
  const highlights = identity.highlights ?? [];
  const hasHighlights = highlights.length > 0;
  const photoSlideCount = Math.max(1, rawPhotos.length);
  const highlightsSlideIndex = hasHighlights ? photoSlideCount : -1;
  const totalSlides = photoSlideCount + (hasHighlights ? 1 : 0);

  useEffect(() => {
    setFailedUrls({});
    setSlide(0);
  }, [identity.publicKey, rawPhotos.length, highlights.length]);

  const activeSlide = Math.min(slide, totalSlides - 1);
  const isHighlightsSlide =
    hasHighlights && activeSlide === highlightsSlideIndex;
  const activePhoto = isHighlightsSlide
    ? (rawPhotos[0] ?? null)
    : (rawPhotos[activeSlide] ?? rawPhotos[0] ?? null);
  const showPhoto = Boolean(activePhoto && !failedUrls[activePhoto.url]);
  const displayName = identity.displayName || "Verified Identity";
  const gradientBg = PLATFORM_META[primaryPlatform].gradientClass;
  const primaryHighlightPlatform = highlights[0]?.platform ?? "twitter";

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    tapStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (totalSlides > 1 && tapStartRef.current) {
      const dx = Math.abs(e.clientX - tapStartRef.current.x);
      const dy = Math.abs(e.clientY - tapStartRef.current.y);
      if (dx < 8 && dy < 8) {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        setSlide((prev) =>
          relX > rect.width * 0.45
            ? (prev + 1) % totalSlides
            : (prev - 1 + totalSlides) % totalSlides,
        );
      }
    }
    tapStartRef.current = null;
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      className={`relative w-full aspect-[4/5] max-h-[460px] rounded-[28px] overflow-hidden border border-neutral-200/80 dark:border-white/10 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)] select-none ${
        totalSlides > 1 ? "cursor-pointer" : ""
      }`}
    >
      {showPhoto && activePhoto ? (
        <img
          src={activePhoto.url}
          alt={displayName}
          draggable={false}
          onError={() =>
            setFailedUrls((prev) => ({ ...prev, [activePhoto.url]: true }))
          }
          className={`absolute inset-0 w-full h-full object-cover object-center bg-neutral-900 transition-all duration-300 ${
            isHighlightsSlide ? "scale-110 blur-2xl brightness-[0.3]" : ""
          }`}
        />
      ) : (
        <div
          className={`absolute inset-0 bg-gradient-to-br ${gradientBg} flex flex-col items-center justify-center pb-20`}
        >
          {!isHighlightsSlide && (
            <>
              <div className="w-24 h-24 rounded-full bg-white/10 border border-white/20 backdrop-blur-md flex items-center justify-center text-3xl font-semibold tracking-tight text-white/95 shadow-inner">
                {initialsFromName(displayName)}
              </div>
              <span className="mt-3 text-[11px] font-medium tracking-wide uppercase text-white/55">
                {identity.postQuantum
                  ? "Post-quantum verified identity"
                  : "Verified identity"}
              </span>
            </>
          )}
        </div>
      )}

      {/* Segmented slide bars */}
      {totalSlides > 1 && (
        <div
          className="absolute top-3 left-3.5 right-3.5 flex gap-1.5 z-20"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {Array.from({ length: totalSlides }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={
                idx === highlightsSlideIndex ? "Highlights" : `Photo ${idx + 1}`
              }
              onClick={() => setSlide(idx)}
              className={`h-1 flex-1 rounded-full transition-all cursor-pointer ${
                activeSlide === idx
                  ? "bg-white/95"
                  : "bg-white/35 hover:bg-white/55"
              }`}
            />
          ))}
        </div>
      )}

      {/* Top badges */}
      <div className="absolute top-6 left-4 right-4 z-10 flex items-center justify-between gap-2 pointer-events-none">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white">
          <BadgeCheck className="w-3.5 h-3.5 text-sky-400" />
          <span>
            {identity.profiles.length > 1
              ? `${identity.profiles.length} verified profiles`
              : "Verified key owner"}
          </span>
        </span>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/45 backdrop-blur-md border border-white/15 font-mono-code text-[10px] text-white/85">
          <KeyRound className="w-3 h-3 text-white/70" />
          <span>{identity.publicKey.slice(0, 10)}…</span>
        </span>
      </div>

      {isHighlightsSlide ? (
        <div className="absolute inset-0 z-10 flex flex-col justify-between pt-16 pb-5 px-5 bg-gradient-to-b from-black/30 via-black/45 to-black/90 text-white">
          <div className="space-y-2.5 overflow-y-auto pr-0.5">
            {highlights.slice(0, 3).map((item, idx) => (
              <div
                key={idx}
                onPointerDown={(e) => e.stopPropagation()}
                className="rounded-2xl bg-white/12 backdrop-blur-md border border-white/15 p-3 space-y-1.5"
              >
                <p className="text-xs leading-snug text-white/95 whitespace-pre-line">
                  {item.text}
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
                  <span className="inline-flex items-center gap-1">
                    <PlatformIcon
                      platform={item.platform}
                      className="w-3 h-3"
                    />
                    <span>{PLATFORM_META[item.platform].label}</span>
                  </span>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      <span>View</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div
            className="flex flex-wrap gap-2 pt-3"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {identity.profiles.map((p) => (
              <a
                key={`${p.platform}-${p.handle}`}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/20 text-xs font-medium text-white transition-all"
              >
                <PlatformIcon platform={p.platform} className="w-3.5 h-3.5" />
                <span className="max-w-[160px] truncate">{p.display}</span>
                <ArrowUpRight className="w-3 h-3 opacity-80" />
              </a>
            ))}
          </div>
        </div>
      ) : (
        <div className="absolute inset-x-0 bottom-0 pt-24 pb-5 px-5 bg-gradient-to-t from-black/95 via-black/72 to-transparent text-white flex flex-col gap-3 z-10">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h3 className="text-2xl leading-tight font-semibold tracking-tight truncate">
                {displayName}
              </h3>
              <BadgeCheck className="w-5 h-5 text-sky-400 shrink-0" />
            </div>

            {identity.bios.length === 1 ? (
              <p className="text-xs text-white/85 leading-snug line-clamp-2">
                {identity.bios[0].text}
              </p>
            ) : identity.bios.length > 1 ? (
              <div className="space-y-1">
                {identity.bios.slice(0, 3).map((b) => (
                  <div
                    key={b.platform}
                    className="flex items-start gap-1.5 text-xs text-white/85 leading-snug"
                  >
                    <PlatformIcon
                      platform={b.platform}
                      className="w-3 h-3 mt-0.5 shrink-0 text-white/60"
                    />
                    <span className="line-clamp-2">{b.text}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {hasHighlights && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setSlide(highlightsSlideIndex)}
              className="text-left rounded-2xl bg-white/12 hover:bg-white/18 backdrop-blur-md border border-white/18 px-3 py-2 space-y-1 transition-colors cursor-pointer"
            >
              <p className="text-xs text-white/95 leading-snug line-clamp-2">
                &ldquo;{highlights[0].text}&rdquo;
              </p>
              <div className="flex items-center gap-1 text-[11px] text-white/65">
                <PlatformIcon
                  platform={primaryHighlightPlatform}
                  className="w-3 h-3"
                />
                <span>Tap to read {highlights.length} highlights →</span>
              </div>
            </button>
          )}

          <div
            className="flex flex-wrap gap-2"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {identity.profiles.map((p) => (
              <a
                key={`${p.platform}-${p.handle}`}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 backdrop-blur-md border border-white/20 text-xs font-medium text-white transition-all"
              >
                <PlatformIcon platform={p.platform} className="w-3.5 h-3.5" />
                <span className="max-w-[160px] truncate">{p.display}</span>
                <ArrowUpRight className="w-3 h-3 opacity-80" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
