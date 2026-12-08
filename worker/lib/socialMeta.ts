import type { Platform, PublicChatVerification } from "../types";

export interface SocialMeta {
  title: string;
  description: string;
  url: string;
  image: string;
  imageAlt: string;
  robots?: string;
}

const PLATFORM_LABELS: Record<Platform, string> = {
  instagram: "Instagram",
  twitter: "X",
  facebook: "Facebook",
  linkedin: "LinkedIn",
};

export const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const cleanSnippet = (value: string | null | undefined, maxLen: number): string | null => {
  if (!value) return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
};

const normalizePublicOrigin = (origin: string): string => {
  const trimmed = origin.replace(/\/+$/, "");
  try {
    const u = new URL(trimmed);
    if (
      u.protocol === "http:" &&
      u.hostname !== "localhost" &&
      u.hostname !== "127.0.0.1"
    ) {
      u.protocol = "https:";
      return u.origin;
    }
    return u.origin;
  } catch {
    return trimmed;
  }
};

export const buildVerifyPageMeta = (origin: string): SocialMeta => {
  const base = normalizePublicOrigin(origin);
  return {
    title: "Verify who you're talking to — NoAuth",
    description:
      "Send a one-time link on WhatsApp or DMs to confirm someone actually owns the Instagram, X, Facebook, or LinkedIn profile they claim.",
    url: `${base}/verify`,
    image: `${base}/og-verify.png`,
    imageAlt: "NoAuth Verify — Confirm who you're talking to on WhatsApp or DMs",
  };
};

export const buildAuthPageMeta = (
  origin: string,
  appNameRaw?: string | null,
): SocialMeta => {
  const base = normalizePublicOrigin(origin);
  const appName = cleanSnippet(appNameRaw, 40);
  return {
    title: appName ? `Sign in to ${appName} — NoAuth` : "Sign in with NoAuth",
    description:
      "Passwordless, post-quantum sign-in powered by your social profile. No passwords or OAuth apps required.",
    url: `${base}/auth`,
    image: `${base}/og-image.png`,
    imageAlt: "NoAuth — Put a public key in your bio. Sign in everywhere.",
    robots: "noindex, nofollow",
  };
};

export const buildDocsPageMeta = (origin: string): SocialMeta => {
  const base = normalizePublicOrigin(origin);
  return {
    title: "Developer docs — NoAuth",
    description:
      "Add proof-of-profile sign-in to your app: redirect or popup flow, lookup and verify API endpoints, free API keys, and self-hosting.",
    url: `${base}/docs`,
    image: `${base}/og-image.png`,
    imageAlt: "NoAuth — Put a tag in your bio. Prove it's you everywhere.",
  };
};

export const buildChatCheckMeta = (
  origin: string,
  id: string,
  check: PublicChatVerification | null,
): SocialMeta => {
  const base = normalizePublicOrigin(origin);
  const url = `${base}/v/${encodeURIComponent(id)}`;
  const image = `${base}/og-verify.png`;
  const imageAlt =
    "NoAuth Verify — Confirm who you're talking to on WhatsApp or DMs";

  if (!check || check.status === "expired") {
    return {
      title: "Verification link expired — NoAuth",
      description:
        "This one-time NoAuth verification link has expired. Ask the person you're chatting with to send a fresh one.",
      url,
      image,
      imageAlt,
      robots: "noindex, nofollow",
    };
  }

  const context = cleanSnippet(check.context, 80);

  if (check.status === "verified") {
    const display = check.verifiedDisplay ?? "this profile";
    const platformLabel = check.verifiedPlatform
      ? PLATFORM_LABELS[check.verifiedPlatform]
      : "social media";
    const description =
      check.mode === "proof" && context
        ? `"${context}" — Verified owner of ${display} on ${platformLabel}.`
        : check.mode === "proof"
          ? `Verified owner of ${display} on ${platformLabel}. Tap to view cryptographic proof.`
          : `Confirmed — the person you're chatting with owns ${display} on ${platformLabel}.`;

    return {
      title: `Verified: ${display} — NoAuth`,
      description,
      url,
      image,
      imageAlt: `Verified owner of ${display} on NoAuth`,
      robots: "noindex, nofollow",
    };
  }

  // Pending request
  if (check.expectedDisplay) {
    const platformLabel = check.expectedPlatform
      ? PLATFORM_LABELS[check.expectedPlatform]
      : "social media";
    const description = context
      ? `${context} wants to confirm you own ${check.expectedDisplay} on ${platformLabel}. Tap to confirm in 30 seconds.`
      : `Tap to confirm you own ${check.expectedDisplay} on ${platformLabel}. Takes 30 seconds — link expires in 30 minutes.`;

    return {
      title: `Confirm you own ${check.expectedDisplay} — NoAuth`,
      description,
      url,
      image,
      imageAlt: `Confirm ownership of ${check.expectedDisplay} on NoAuth`,
      robots: "noindex, nofollow",
    };
  }

  return {
    title: "Confirm your social profile — NoAuth",
    description: context
      ? `${context} wants to confirm your social profile on NoAuth. Tap to confirm in 30 seconds.`
      : "Someone wants to confirm your social profile on NoAuth. Tap to confirm in 30 seconds.",
    url,
    image,
    imageAlt,
    robots: "noindex, nofollow",
  };
};

const replaceMetaContent = (
  html: string,
  attr: "name" | "property",
  key: string,
  value: string,
): string => {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedValue = escapeHtml(value);
  const pattern = new RegExp(
    `<meta\\s+[^>]*${attr}="${escapedKey}"[^>]*>`,
    "i",
  );
  if (pattern.test(html)) {
    return html.replace(
      pattern,
      `<meta ${attr}="${key}" content="${escapedValue}" />`,
    );
  }
  return html.replace(
    /<\/head>/i,
    `    <meta ${attr}="${key}" content="${escapedValue}" />\n  </head>`,
  );
};

export const applySocialMetaToHtml = (html: string, meta: SocialMeta): string => {
  let out = html;

  out = out.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${escapeHtml(meta.title)}</title>`,
  );

  const canonicalPattern = /<link\s+[^>]*rel="canonical"[^>]*>/i;
  const canonicalTag = `<link rel="canonical" href="${escapeHtml(meta.url)}" />`;
  out = canonicalPattern.test(out)
    ? out.replace(canonicalPattern, canonicalTag)
    : out.replace(/<\/head>/i, `    ${canonicalTag}\n  </head>`);

  out = replaceMetaContent(out, "name", "description", meta.description);
  out = replaceMetaContent(out, "property", "og:url", meta.url);
  out = replaceMetaContent(out, "property", "og:title", meta.title);
  out = replaceMetaContent(out, "property", "og:description", meta.description);
  out = replaceMetaContent(out, "property", "og:image", meta.image);
  out = replaceMetaContent(out, "property", "og:image:secure_url", meta.image);
  out = replaceMetaContent(out, "property", "og:image:alt", meta.imageAlt);
  out = replaceMetaContent(out, "name", "twitter:url", meta.url);
  out = replaceMetaContent(out, "name", "twitter:title", meta.title);
  out = replaceMetaContent(out, "name", "twitter:description", meta.description);
  out = replaceMetaContent(out, "name", "twitter:image", meta.image);
  out = replaceMetaContent(out, "name", "twitter:image:alt", meta.imageAlt);

  if (meta.robots) {
    out = replaceMetaContent(out, "name", "robots", meta.robots);
  }

  return out;
};
