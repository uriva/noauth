import { extractPublicKeysFromText, textContainsPublicKey } from "./crypto";
import {
  buildProfileUrl,
  validateFacebook,
  validateInstagram,
  validateLinkedIn,
  validateTwitter,
} from "./validators";
import type { Platform, ProfileHighlight } from "../types";

const MAX_REDIRECTS = 5;
const MAX_AVATAR_BYTES = 350 * 1024; // 350 KB max stored in D1
const SCRAPECREATORS_API_BASE = "https://api.scrapecreators.com/v1";

const CRAWLER_USER_AGENTS = [
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "WhatsApp/2.23.20.0",
  "Twitterbot/1.0",
];

const ALLOWED_IG_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);

const ALLOWED_FB_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
  "fb.com",
  "www.fb.com",
  "fb.watch",
  "www.fb.watch",
]);

const ALLOWED_TWITTER_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

const isAllowedLinkedInHost = (host: string): boolean => {
  const h = host.toLowerCase();
  return (
    h === "linkedin.com" ||
    h === "www.linkedin.com" ||
    h === "m.linkedin.com" ||
    /^[a-z]{2,3}\.linkedin\.com$/.test(h)
  );
};

const isLinkedInShortHost = (host: string): boolean => {
  const h = host.toLowerCase();
  return h === "lnkd.in" || h === "www.lnkd.in";
};

const isAllowedHostForPlatform = (
  urlStr: string,
  platform: Platform,
): boolean => {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (platform === "instagram") return ALLOWED_IG_HOSTS.has(h);
    if (platform === "facebook") return ALLOWED_FB_HOSTS.has(h);
    if (platform === "twitter") return ALLOWED_TWITTER_HOSTS.has(h);
    return isAllowedLinkedInHost(h) || isLinkedInShortHost(h);
  } catch {
    return false;
  }
};

const isAllowedAvatarHost = (urlStr: string, platform: Platform): boolean => {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();

    if (
      path.includes("rsrc.php") ||
      path.includes("fb_icon") ||
      path.includes("/static/images/") ||
      path.includes("instagram-logo") ||
      path.includes("linkedin-logo") ||
      path.includes("default_profile") ||
      h === "static.licdn.com" ||
      h.endsWith(".static.licdn.com")
    ) {
      return false;
    }

    if (platform === "instagram") {
      return (
        h === "cdninstagram.com" ||
        h.endsWith(".cdninstagram.com") ||
        h === "fbcdn.net" ||
        h.endsWith(".fbcdn.net") ||
        ALLOWED_IG_HOSTS.has(h)
      );
    }
    if (platform === "facebook") {
      return (
        h === "fbcdn.net" ||
        h.endsWith(".fbcdn.net") ||
        h === "fbsbx.com" ||
        h.endsWith(".fbsbx.com") ||
        ALLOWED_FB_HOSTS.has(h)
      );
    }
    if (platform === "twitter") {
      return (
        h === "pbs.twimg.com" ||
        h.endsWith(".twimg.com") ||
        ALLOWED_TWITTER_HOSTS.has(h)
      );
    }
    return (
      h === "media.licdn.com" ||
      h.endsWith(".licdn.com") ||
      isAllowedLinkedInHost(h)
    );
  } catch {
    return false;
  }
};

const isTinyAvatarThumbnail = (url: string | null | undefined): boolean => {
  if (!url) return true;
  return /[/_-][sp](?:32x32|40x40|48x48|50x50|60x60|64x64|80x80)(?:[&_./-]|$)/i.test(
    url,
  );
};

export const decodeHtmlEntities = (input: string): string =>
  input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) =>
      String.fromCodePoint(parseInt(dec, 10)),
    );

const extractMetaContent = (html: string, key: string): string | null => {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content="([^"]*)"[^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content='([^']*)'[^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content="([^"]*)"[^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content='([^']*)'[^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      "i",
    ),
  ];

  for (const re of patterns) {
    const match = html.match(re);
    if (match && match[1]) {
      return decodeHtmlEntities(match[1]);
    }
  }
  return null;
};

const extractJsonLdBlocks = (html: string): Record<string, unknown>[] => {
  const blocks: Record<string, unknown>[] = [];
  const re =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === "object") {
            blocks.push(item as Record<string, unknown>);
          }
        }
      } else if (parsed && typeof parsed === "object") {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj["@graph"])) {
          for (const g of obj["@graph"]) {
            if (g && typeof g === "object") {
              blocks.push(g as Record<string, unknown>);
            }
          }
        }
        blocks.push(obj);
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return blocks;
};

const extractImageUrlFromJsonLdValue = (val: unknown): string | null => {
  if (typeof val === "string" && val.startsWith("https://")) return val;
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (typeof obj.url === "string" && obj.url.startsWith("https://")) {
      return obj.url;
    }
    if (
      typeof obj.contentUrl === "string" &&
      obj.contentUrl.startsWith("https://")
    ) {
      return obj.contentUrl;
    }
  }
  return null;
};

const fetchWithSafePlatformRedirects = async (
  initialUrl: string,
  platform: Platform,
  userAgent: string,
  fetcher: typeof fetch,
): Promise<{ response: Response; finalUrl: string }> => {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedHostForPlatform(currentUrl, platform)) {
      throw new Error(`Blocked redirect to non-${platform} host`);
    }

    const response = await fetcher(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": userAgent,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get("location")
    ) {
      const location = response.headers.get("location")!;
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  throw new Error(`Too many redirects while fetching ${platform} URL`);
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

export const downloadProfileAvatarDataUrl = async (
  _imageUrl: string | null | undefined,
  _platform: Platform,
  _fetcher: typeof fetch = fetch,
): Promise<string | null> => null;

export const upgradeTwitterAvatarUrl = (
  url: string | null | undefined,
): string | null => {
  if (!url) return null;
  return url.replace(/_normal(\.[a-z0-9]+)(\?.*)?$/i, "_400x400$1$2");
};

const isLinkedInPostAuthoredByHandle = (
  urlOrLink: string | null | undefined,
  authorUrl: string | null | undefined,
  expectedHandle: string,
): boolean => {
  const normalizedHandle = expectedHandle.toLowerCase();
  if (authorUrl) {
    const checked = validateLinkedIn(authorUrl);
    if (checked.valid && checked.value === normalizedHandle) return true;
  }
  if (urlOrLink) {
    const lower = urlOrLink.toLowerCase();
    const encoded = encodeURIComponent(normalizedHandle).toLowerCase();
    if (
      lower.includes(`/posts/${normalizedHandle}_`) ||
      lower.includes(`/posts/${encoded}_`)
    ) {
      return true;
    }
  }
  return false;
};

const isAuthWallHtml = (
  platform: Platform,
  html: string,
  finalUrl: string,
): boolean => {
  const lowerUrl = finalUrl.toLowerCase();
  if (
    /\/(authwall|login|uas\/login|checkpoint|challenge|recover)\b/i.test(
      lowerUrl,
    )
  ) {
    return true;
  }
  const title =
    extractMetaContent(html, "og:title") ??
    extractMetaContent(html, "twitter:title") ??
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ??
    "";
  const cleanTitle = decodeHtmlEntities(title).trim();
  if (
    platform === "linkedin" &&
    /^(?:sign up|sign in|join linkedin|linkedin login|security verification|linkedin\b)/i.test(
      cleanTitle,
    )
  ) {
    return true;
  }
  if (
    platform === "facebook" &&
    /^(?:log in(?:to)? facebook|facebook\s*[-–|]?\s*log in|sign up for facebook)/i.test(
      cleanTitle,
    )
  ) {
    return true;
  }
  return false;
};

const extractRawProfileText = (
  html: string,
  options?: { platform?: Platform; expectedHandle?: string },
): string | null => {
  const parts: string[] = [];
  for (const key of [
    "og:title",
    "twitter:title",
    "og:description",
    "description",
    "twitter:description",
  ]) {
    const val = extractMetaContent(html, key);
    if (val) parts.push(val);
  }
  for (const block of extractJsonLdBlocks(html)) {
    const t = block["@type"];
    const isPostBlock =
      t === "DiscussionForumPosting" ||
      t === "SocialMediaPosting" ||
      (Array.isArray(t) &&
        (t.includes("DiscussionForumPosting") ||
          t.includes("SocialMediaPosting")));

    if (
      isPostBlock &&
      options?.platform === "linkedin" &&
      options.expectedHandle
    ) {
      const author = block.author as Record<string, unknown> | undefined;
      const authorUrl =
        author && typeof author.url === "string" ? author.url : null;
      const postUrl =
        typeof block.mainEntityOfPage === "string"
          ? block.mainEntityOfPage
          : typeof block.url === "string"
            ? block.url
            : null;
      if (
        !isLinkedInPostAuthoredByHandle(
          postUrl,
          authorUrl,
          options.expectedHandle,
        )
      ) {
        continue;
      }
    }

    for (const field of [
      "name",
      "headline",
      "description",
      "about",
      "jobTitle",
      "text",
      "articleBody",
    ]) {
      const val = block[field];
      if (typeof val === "string") {
        parts.push(val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string") parts.push(item);
        }
      }
    }
  }
  const combined = parts.join("\n").trim();
  return combined || null;
};

const cleanTweetText = (raw: string): string =>
  decodeHtmlEntities(raw)
    .replace(/https:\/\/t\.co\/[A-Za-z0-9]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

export interface ExtractedPublicProfile {
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  avatarDataUrl: string | null;
  highlights: ProfileHighlight[];
  rawProfileText: string | null;
  reachedProfile: boolean;
  isPrivateProfile?: boolean;
}

export interface FetchPublicProfileOptions {
  authorName?: string | null;
  authorAvatarUrl?: string | null;
  scrapeCreatorsApiKey?: string;
  proxyFetcher?: typeof fetch;
  expectedPublicKey?: string;
}

interface ScrapeCreatorsProfileResult {
  reachedProfile: boolean;
  isPrivateProfile?: boolean;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  rawTextParts: string[];
  highlights?: ProfileHighlight[];
}

// =============================================================================
// Twitter / X Profile Fetching
// =============================================================================

const extractTwitterSyndicationProfile = (
  html: string,
  expectedHandle: string,
): {
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  highlights: ProfileHighlight[];
} => {
  const nextDataMatch = html.match(
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!nextDataMatch) {
    return { displayName: null, bio: null, avatarUrl: null, highlights: [] };
  }

  try {
    const parsed = JSON.parse(nextDataMatch[1]) as {
      props?: {
        pageProps?: {
          timeline?: {
            entries?: Array<{
              content?: {
                tweet?: {
                  id_str?: string;
                  full_text?: string;
                  text?: string;
                  created_at?: string;
                  retweeted_status?: unknown;
                  in_reply_to_screen_name?: string | null;
                  user?: {
                    screen_name?: string;
                    name?: string;
                    description?: string;
                    profile_image_url_https?: string;
                  };
                };
              };
            }>;
          };
          user?: {
            screen_name?: string;
            name?: string;
            description?: string;
            profile_image_url_https?: string;
          };
        };
      };
    };

    const pageProps = parsed.props?.pageProps;
    const entries = pageProps?.timeline?.entries ?? [];
    let displayName: string | null = pageProps?.user?.name?.trim() || null;
    let bio: string | null = pageProps?.user?.description?.trim() || null;
    let avatarUrl: string | null = upgradeTwitterAvatarUrl(
      pageProps?.user?.profile_image_url_https,
    );

    const highlights: ProfileHighlight[] = [];
    const seenTexts = new Set<string>();

    for (const entry of entries) {
      const tweet = entry?.content?.tweet;
      if (!tweet) continue;

      const tweetUser = tweet.user;
      if (
        tweetUser?.screen_name &&
        tweetUser.screen_name.toLowerCase() === expectedHandle.toLowerCase()
      ) {
        if (!displayName && tweetUser.name) displayName = tweetUser.name.trim();
        if (!bio && tweetUser.description) bio = tweetUser.description.trim();
        if (!avatarUrl && tweetUser.profile_image_url_https) {
          avatarUrl = upgradeTwitterAvatarUrl(
            tweetUser.profile_image_url_https,
          );
        }
      }

      if (tweet.retweeted_status || tweet.in_reply_to_screen_name) continue;
      if (
        tweetUser?.screen_name &&
        tweetUser.screen_name.toLowerCase() !== expectedHandle.toLowerCase()
      ) {
        continue;
      }

      const rawText = tweet.full_text ?? tweet.text ?? "";
      if (/^RT\s+@/i.test(rawText.trim()) || rawText.trim().startsWith("@")) {
        continue;
      }

      const cleaned = cleanTweetText(rawText);
      if (cleaned.length < 12 || seenTexts.has(cleaned)) continue;
      seenTexts.add(cleaned);

      highlights.push({
        platform: "twitter",
        text: cleaned.slice(0, 280),
        ...(tweet.id_str
          ? {
              url: `https://x.com/${encodeURIComponent(expectedHandle)}/status/${tweet.id_str}`,
            }
          : {}),
        ...(tweet.created_at ? { createdAt: tweet.created_at } : {}),
      });

      if (highlights.length >= 4) break;
    }

    return {
      displayName,
      bio: bio ? bio.slice(0, 320) : null,
      avatarUrl:
        avatarUrl && isAllowedAvatarHost(avatarUrl, "twitter")
          ? avatarUrl
          : null,
      highlights,
    };
  } catch {
    return { displayName: null, bio: null, avatarUrl: null, highlights: [] };
  }
};

const fetchTwitterProfileViaScrapeCreators = async (
  handle: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<ScrapeCreatorsProfileResult | null> => {
  try {
    const res = await fetcher(
      `${SCRAPECREATORS_API_BASE}/twitter/profile?handle=${encodeURIComponent(handle)}`,
      {
        method: "GET",
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      core?: { name?: string };
      avatar?: { image_url?: string };
      legacy?: {
        name?: string;
        description?: string;
        profile_image_url_https?: string;
      };
    };
    const displayName =
      json.core?.name?.trim() || json.legacy?.name?.trim() || null;
    const bio = json.legacy?.description?.trim() || null;
    const rawAvatar =
      json.avatar?.image_url || json.legacy?.profile_image_url_https || null;
    const upgraded = upgradeTwitterAvatarUrl(rawAvatar);
    const avatarUrl =
      upgraded && isAllowedAvatarHost(upgraded, "twitter") ? upgraded : null;

    if (!displayName && !bio && !avatarUrl) return null;
    const rawTextParts: string[] = [];
    if (displayName) rawTextParts.push(displayName);
    if (bio) rawTextParts.push(bio);

    return {
      reachedProfile: true,
      displayName,
      bio: bio ? bio.slice(0, 320) : null,
      avatarUrl,
      rawTextParts,
    };
  } catch {
    return null;
  }
};

const fetchTwitterProfileMeta = async (
  handle: string,
  fetcher: typeof fetch,
  fallback?: FetchPublicProfileOptions,
): Promise<ExtractedPublicProfile> => {
  let displayName: string | null = fallback?.authorName ?? null;
  let bio: string | null = null;
  let avatarUrl: string | null = upgradeTwitterAvatarUrl(
    fallback?.authorAvatarUrl,
  );
  let highlights: ProfileHighlight[] = [];
  const rawTextParts: string[] = [];
  let reachedProfile = false;

  // 1. fxtwitter user API gives crisp, always-up-to-date bio + name + high-res avatar
  try {
    const fxRes = await fetcher(
      `https://api.fxtwitter.com/${encodeURIComponent(handle)}`,
      {
        method: "GET",
        headers: {
          "User-Agent": "NoAuthBot/1.0 (+https://noauth.uriv.me)",
          Accept: "application/json",
        },
      },
    );
    if (fxRes.ok) {
      reachedProfile = true;
      const data = (await fxRes.json()) as {
        user?: {
          name?: string;
          description?: string;
          avatar_url?: string;
          website?: { url?: string; display_url?: string } | null;
        };
      };
      if (data.user?.name) {
        displayName = displayName ?? data.user.name.trim();
        rawTextParts.push(data.user.name);
      }
      if (data.user?.description) {
        bio = data.user.description.trim().slice(0, 320);
        rawTextParts.push(data.user.description);
      }
      if (data.user?.website?.url) rawTextParts.push(data.user.website.url);
      if (data.user?.website?.display_url) {
        rawTextParts.push(data.user.website.display_url);
      }
      if (data.user?.avatar_url) {
        const upgraded = upgradeTwitterAvatarUrl(data.user.avatar_url);
        if (upgraded && isAllowedAvatarHost(upgraded, "twitter")) {
          avatarUrl = avatarUrl ?? upgraded;
        }
      }
    }
  } catch {
    // Fall through to syndication
  }

  // 2. Syndication timeline gives profile bio + curated original tweets
  try {
    const synRes = await fetcher(
      `https://syndication.twitter.com/srv/timeline-profile/screen-name/${encodeURIComponent(handle)}`,
      {
        method: "GET",
        headers: {
          "User-Agent": CRAWLER_USER_AGENTS[0],
          Accept: "text/html,application/xhtml+xml",
        },
      },
    );
    if (synRes.ok) {
      reachedProfile = true;
      const html = await synRes.text();
      const parsed = extractTwitterSyndicationProfile(html, handle);
      if (parsed.displayName && !displayName) displayName = parsed.displayName;
      if (parsed.bio) {
        if (!bio) bio = parsed.bio;
        rawTextParts.push(parsed.bio);
      }
      if (parsed.displayName) rawTextParts.push(parsed.displayName);
      if (parsed.avatarUrl && !avatarUrl) avatarUrl = parsed.avatarUrl;
      if (parsed.highlights.length > 0) highlights = parsed.highlights;
    }
  } catch {
    // Fall through
  }

  // 3. ScrapeCreators fallback if needed
  if (!bio && fallback?.scrapeCreatorsApiKey) {
    const sc = await fetchTwitterProfileViaScrapeCreators(
      handle,
      fallback.scrapeCreatorsApiKey,
      fetcher,
    );
    if (sc?.reachedProfile) {
      reachedProfile = true;
      if (sc.displayName && !displayName) displayName = sc.displayName;
      if (sc.bio) bio = sc.bio;
      if (sc.avatarUrl && !avatarUrl) avatarUrl = sc.avatarUrl;
      rawTextParts.push(...sc.rawTextParts);
    }
  }

  // 4. Direct x.com OG tags fallback
  if (!bio && !displayName) {
    for (const ua of CRAWLER_USER_AGENTS) {
      try {
        const { response } = await fetchWithSafePlatformRedirects(
          buildProfileUrl("twitter", handle),
          "twitter",
          ua,
          fetcher,
        );
        if (!response.ok) continue;
        reachedProfile = true;
        const html = await response.text();
        const rawText = extractRawProfileText(html);
        if (rawText) rawTextParts.push(rawText);
        const ogTitle = extractMetaContent(html, "og:title");
        const ogDesc =
          extractMetaContent(html, "og:description") ??
          extractMetaContent(html, "description");
        const ogImage = extractMetaContent(html, "og:image");
        if (ogTitle && !displayName) {
          const m = ogTitle.match(/^(.+?)\s*\(@[a-zA-Z0-9_]+\)/);
          if (m) displayName = m[1].trim();
        }
        if (ogDesc && !bio) bio = ogDesc.trim().slice(0, 320);
        if (ogImage && !avatarUrl) {
          const upgraded = upgradeTwitterAvatarUrl(ogImage);
          if (upgraded && isAllowedAvatarHost(upgraded, "twitter")) {
            avatarUrl = upgraded;
          }
        }
        if (displayName || bio) break;
      } catch {
        // continue
      }
    }
  }

  const avatarDataUrl = await downloadProfileAvatarDataUrl(
    avatarUrl,
    "twitter",
    fetcher,
  );

  return {
    displayName,
    bio,
    avatarUrl,
    avatarDataUrl,
    highlights,
    rawProfileText: rawTextParts.join("\n").trim() || null,
    reachedProfile,
  };
};

// =============================================================================
// Instagram Profile Fetching
// =============================================================================

const parseInstagramProfileHtml = (
  html: string,
): { displayName: string | null; bio: string | null; avatarUrl: string | null } => {
  const ogTitle =
    extractMetaContent(html, "og:title") ??
    extractMetaContent(html, "twitter:title");
  const metaDescription = extractMetaContent(html, "description");
  const ogDescription = extractMetaContent(html, "og:description");
  const ogImage =
    extractMetaContent(html, "og:image") ??
    extractMetaContent(html, "twitter:image");

  let displayName: string | null = null;
  if (ogTitle) {
    const nameMatch = ogTitle.match(/^(.+?)\s*\(@[a-zA-Z0-9._]+\)/);
    if (nameMatch) {
      const cleaned = nameMatch[1].trim();
      if (cleaned && cleaned.toLowerCase() !== "instagram") {
        displayName = cleaned;
      }
    }
  }

  let bio: string | null = null;
  for (const desc of [metaDescription, ogDescription]) {
    if (!desc) continue;
    const onIgQuoted = desc.match(/on\s+Instagram:\s*["“]([\s\S]+?)["”]\s*$/i);
    if (onIgQuoted && onIgQuoted[1].trim()) {
      bio = onIgQuoted[1].trim().slice(0, 320);
      break;
    }
    const afterColon = desc.match(
      /(?:from\s+[^:]+:\s*["“]?([\s\S]+?)["”]?\s*$)/i,
    );
    if (afterColon && afterColon[1].trim()) {
      bio = afterColon[1].trim().slice(0, 320);
      break;
    }
    if (
      !/^\s*[\d.,KMB]+\s+Followers/i.test(desc) &&
      !/See Instagram photos and videos/i.test(desc) &&
      !/Create an account or log in to Instagram/i.test(desc)
    ) {
      bio = desc.trim().slice(0, 320) || null;
      if (bio) break;
    }
  }

  const avatarUrl =
    ogImage && isAllowedAvatarHost(ogImage, "instagram") ? ogImage : null;

  return { displayName, bio, avatarUrl };
};

const parseInstagramEmbedHtml = (
  html: string,
): {
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  recentCaptions: string[];
} => {
  const m = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
  if (!m) {
    return { username: null, displayName: null, avatarUrl: null, recentCaptions: [] };
  }
  try {
    const unescaped = JSON.parse(`"${m[1]}"`) as string;
    const parsed = JSON.parse(unescaped) as {
      context?: {
        username?: string;
        full_name?: string;
        profile_pic_url?: string;
        graphql_media?: Array<{
          shortcode_media?: {
            edge_media_to_caption?: {
              edges?: Array<{ node?: { text?: string } }>;
            };
          };
        }>;
      };
    };
    const ctx = parsed.context;
    if (!ctx) {
      return { username: null, displayName: null, avatarUrl: null, recentCaptions: [] };
    }
    const recentCaptions: string[] = [];
    for (const item of ctx.graphql_media ?? []) {
      const text =
        item?.shortcode_media?.edge_media_to_caption?.edges?.[0]?.node?.text?.trim();
      if (text) recentCaptions.push(text);
    }
    const rawAvatar = ctx.profile_pic_url || null;
    return {
      username: ctx.username?.toLowerCase().trim() || null,
      displayName: ctx.full_name?.trim() || null,
      avatarUrl:
        rawAvatar && isAllowedAvatarHost(rawAvatar, "instagram")
          ? rawAvatar
          : null,
      recentCaptions,
    };
  } catch {
    return { username: null, displayName: null, avatarUrl: null, recentCaptions: [] };
  }
};

const fetchInstagramProfileViaScrapeCreators = async (
  handle: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<ScrapeCreatorsProfileResult | null> => {
  try {
    const res = await fetcher(
      `${SCRAPECREATORS_API_BASE}/instagram/profile?handle=${encodeURIComponent(handle)}`,
      {
        method: "GET",
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      error?: string;
      data?: {
        user?: {
          full_name?: string;
          biography?: string;
          external_url?: string;
          profile_pic_url_hd?: string;
          profile_pic_url?: string;
          edge_owner_to_timeline_media?: {
            edges?: Array<{
              node?: {
                edge_media_to_caption?: {
                  edges?: Array<{ node?: { text?: string } }>;
                };
              };
            }>;
          };
        };
      };
      user?: {
        full_name?: string;
        biography?: string;
        external_url?: string;
        profile_pic_url_hd?: string;
        profile_pic_url?: string;
      };
    };
    if (json.error === "not_found") return null;
    const user = json.data?.user ?? json.user;
    if (!user) return null;

    const rawTextParts: string[] = [];
    const displayName = user.full_name?.trim() || null;
    const bio = user.biography?.trim() || null;
    if (displayName) rawTextParts.push(displayName);
    if (bio) rawTextParts.push(bio);
    if (user.external_url) rawTextParts.push(user.external_url);

    const edges =
      (user as {
        edge_owner_to_timeline_media?: {
          edges?: Array<{
            node?: {
              edge_media_to_caption?: {
                edges?: Array<{ node?: { text?: string } }>;
              };
            };
          }>;
        };
      }).edge_owner_to_timeline_media?.edges ?? [];
    for (const edge of edges.slice(0, 6)) {
      const cap =
        edge?.node?.edge_media_to_caption?.edges?.[0]?.node?.text?.trim();
      if (cap) rawTextParts.push(cap);
    }

    const rawAvatar = user.profile_pic_url_hd || user.profile_pic_url || null;
    return {
      reachedProfile: true,
      displayName,
      bio: bio ? bio.slice(0, 320) : null,
      avatarUrl:
        rawAvatar && isAllowedAvatarHost(rawAvatar, "instagram")
          ? rawAvatar
          : null,
      rawTextParts,
    };
  } catch {
    return null;
  }
};

const fetchInstagramProfileMeta = async (
  handle: string,
  fetcher: typeof fetch,
  fallback?: FetchPublicProfileOptions,
): Promise<ExtractedPublicProfile> => {
  let displayName: string | null = fallback?.authorName ?? null;
  let bio: string | null = null;
  let avatarUrl: string | null = fallback?.authorAvatarUrl ?? null;
  const rawTextParts: string[] = [];
  let reachedProfile = false;

  if (fallback?.scrapeCreatorsApiKey) {
    const sc = await fetchInstagramProfileViaScrapeCreators(
      handle,
      fallback.scrapeCreatorsApiKey,
      fetcher,
    );
    if (sc?.reachedProfile) {
      reachedProfile = true;
      if (sc.displayName) displayName = sc.displayName;
      if (sc.bio) bio = sc.bio;
      if (sc.avatarUrl) avatarUrl = sc.avatarUrl;
      rawTextParts.push(...sc.rawTextParts);
      const avatarDataUrl = await downloadProfileAvatarDataUrl(
        avatarUrl,
        "instagram",
        fetcher,
      );
      return {
        displayName,
        bio,
        avatarUrl,
        avatarDataUrl,
        highlights: [],
        rawProfileText: rawTextParts.join("\n").trim() || null,
        reachedProfile,
      };
    }
  }

  // 1. /embed/ works reliably without login-wall redirects
  const embedUrl = `https://www.instagram.com/${encodeURIComponent(handle)}/embed/`;
  for (const ua of ["facebookexternalhit/1.1", "WhatsApp/2.23.20.0", "curl/8.0.0"]) {
    try {
      const res = await fetcher(embedUrl, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": ua },
      });
      if (!res.ok) continue;
      const html = await res.text();
      const embed = parseInstagramEmbedHtml(html);
      if (embed.username || embed.displayName || embed.avatarUrl) {
        reachedProfile = true;
        if (embed.displayName) {
          displayName = embed.displayName;
          rawTextParts.push(embed.displayName);
        }
        if (embed.avatarUrl) avatarUrl = embed.avatarUrl;
        for (const cap of embed.recentCaptions) rawTextParts.push(cap);
        break;
      }
    } catch {
      // try next UA
    }
  }

  // 2. Direct instagram.com/<handle>/ gives <meta name="description"> bio
  const profileUrl = buildProfileUrl("instagram", handle);
  for (const ua of CRAWLER_USER_AGENTS) {
    try {
      const { response, finalUrl } = await fetchWithSafePlatformRedirects(
        profileUrl,
        "instagram",
        ua,
        fetcher,
      );
      if (!response.ok || /\/accounts\/login\b/i.test(finalUrl)) continue;
      const html = await response.text();
      const parsed = parseInstagramProfileHtml(html);
      const rawText = extractRawProfileText(html);
      if (parsed.displayName || parsed.bio || parsed.avatarUrl) {
        reachedProfile = true;
      }
      if (rawText) rawTextParts.push(rawText);
      if (parsed.displayName && !displayName) displayName = parsed.displayName;
      if (parsed.bio) bio = parsed.bio;
      if (parsed.avatarUrl && !avatarUrl) avatarUrl = parsed.avatarUrl;
      if (parsed.bio) break;
    } catch {
      // continue
    }
  }

  // 3. Threads fallback (often syncs bio!)
  try {
    const threadsRes = await fetcher(
      `https://www.threads.com/@${encodeURIComponent(handle)}`,
      {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "facebookexternalhit/1.1" },
      },
    );
    if (threadsRes.ok) {
      const html = await threadsRes.text();
      const rawText = extractRawProfileText(html);
      const ogTitle = extractMetaContent(html, "og:title");
      const ogDesc = extractMetaContent(html, "og:description");
      const ogImage = extractMetaContent(html, "og:image");
      if (ogTitle && ogTitle.toLowerCase().includes(`@${handle.toLowerCase()}`)) {
        reachedProfile = true;
        if (rawText) rawTextParts.push(rawText);
        if (!displayName) {
          const m = ogTitle.match(/^(.+?)\s*\(@[a-zA-Z0-9._]+\)/);
          if (m) displayName = m[1].trim();
        }
        if (!bio && ogDesc) {
          const cleaned = ogDesc
            .replace(
              /^[\d.,KMB]+\s+Followers\s*[•·]\s*[\d.,KMB]+\s+Threads\s*[•·]\s*/i,
              "",
            )
            .replace(/\s*See the latest conversations with\s+@[^\s.]+\.?\s*$/i, "")
            .trim();
          if (cleaned) bio = cleaned.slice(0, 320);
        }
        if (!avatarUrl && ogImage && isAllowedAvatarHost(ogImage, "instagram")) {
          avatarUrl = ogImage;
        }
      }
    }
  } catch {
    // non-fatal
  }

  const avatarDataUrl = await downloadProfileAvatarDataUrl(
    avatarUrl,
    "instagram",
    fetcher,
  );

  return {
    displayName,
    bio,
    avatarUrl,
    avatarDataUrl,
    highlights: [],
    rawProfileText: rawTextParts.join("\n").trim() || null,
    reachedProfile,
  };
};

// =============================================================================
// Facebook & LinkedIn Profile Fetching
// =============================================================================

const parseFacebookProfileHtml = (
  html: string,
): { displayName: string | null; bio: string | null; avatarUrl: string | null } => {
  const ogTitle =
    extractMetaContent(html, "og:title") ??
    extractMetaContent(html, "twitter:title");
  const ogDescription =
    extractMetaContent(html, "og:description") ??
    extractMetaContent(html, "description");
  const ogImage =
    extractMetaContent(html, "og:image") ??
    extractMetaContent(html, "twitter:image");

  let displayName: string | null = null;
  if (ogTitle) {
    const cleaned = ogTitle
      .replace(/\s*\|\s*Facebook\s*$/i, "")
      .replace(/\s+-\s+Facebook\s*$/i, "")
      .trim();
    if (cleaned && !/^(facebook|log in|sign up)/i.test(cleaned)) {
      displayName = cleaned.slice(0, 80);
    }
  }

  let bio: string | null = null;
  if (ogDescription) {
    const cleaned = ogDescription
      .replace(
        /^[^.]+is on Facebook\.\s*Join Facebook to connect with[^.]+\.?\s*/i,
        "",
      )
      .replace(/Facebook gives people the power to share.*$/i, "")
      .trim();
    if (cleaned && cleaned.length >= 4) {
      bio = cleaned.slice(0, 320);
    }
  }

  return {
    displayName,
    bio,
    avatarUrl:
      ogImage && isAllowedAvatarHost(ogImage, "facebook") ? ogImage : null,
  };
};

const parseLinkedInProfileHtml = (
  html: string,
): {
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  highlights: ProfileHighlight[];
} => {
  const ogTitle =
    extractMetaContent(html, "og:title") ??
    extractMetaContent(html, "twitter:title");
  const ogDescription =
    extractMetaContent(html, "og:description") ??
    extractMetaContent(html, "description");
  const ogImage =
    extractMetaContent(html, "og:image") ??
    extractMetaContent(html, "twitter:image");

  let displayName: string | null = null;
  let bio: string | null = null;
  let avatarUrl: string | null = null;
  const highlights: ProfileHighlight[] = [];

  for (const block of extractJsonLdBlocks(html)) {
    const t = block["@type"];
    if (t === "Person" || (Array.isArray(t) && t.includes("Person"))) {
      if (typeof block.name === "string" && !displayName) {
        displayName = block.name.trim().slice(0, 80);
      }
      if (
        typeof block.description === "string" &&
        block.description.trim() &&
        !bio
      ) {
        bio = block.description.trim().slice(0, 320);
      }
      if (typeof block.jobTitle === "string" && !bio) {
        bio = block.jobTitle.trim().slice(0, 320);
      } else if (
        Array.isArray(block.jobTitle) &&
        typeof block.jobTitle[0] === "string" &&
        !bio
      ) {
        bio = block.jobTitle[0].trim().slice(0, 320);
      }
      if (!avatarUrl) {
        const img = extractImageUrlFromJsonLdValue(block.image);
        if (img && isAllowedAvatarHost(img, "linkedin")) {
          avatarUrl = img;
        }
      }
    } else if (
      (t === "DiscussionForumPosting" || t === "SocialMediaPosting") &&
      highlights.length < 2
    ) {
      const rawText =
        typeof block.text === "string"
          ? block.text
          : typeof block.articleBody === "string"
            ? block.articleBody
            : "";
      const snippet = rawText.replace(/\s+/g, " ").trim();
      if (snippet.length >= 25) {
        const postUrl =
          typeof block.mainEntityOfPage === "string" &&
          block.mainEntityOfPage.startsWith("https://")
            ? block.mainEntityOfPage
            : typeof block.url === "string" && block.url.startsWith("https://")
              ? block.url
              : undefined;
        highlights.push({
          platform: "linkedin",
          text: snippet.length > 220 ? `${snippet.slice(0, 217)}…` : snippet,
          ...(postUrl ? { url: postUrl } : {}),
        });
      }
    }
  }

  if (ogTitle) {
    const withoutBrand = ogTitle.replace(/\s*\|\s*LinkedIn\s*$/i, "").trim();
    const parts = withoutBrand.split(/\s+[-–—]\s+/);
    if (!displayName && parts[0] && !/^(linkedin|sign in|join)/i.test(parts[0])) {
      displayName = parts[0].trim().slice(0, 80);
    }
    if (!bio && parts.length > 1) {
      const headline = parts.slice(1).join(" · ").trim();
      if (headline && headline.toLowerCase() !== "linkedin") {
        bio = headline.slice(0, 320);
      }
    }
  }

  if (!bio && ogDescription) {
    const cleaned = ogDescription
      .replace(/^View .+?['’]s profile on LinkedIn.*$/i, "")
      .trim();
    if (cleaned.length >= 6) {
      bio = cleaned.slice(0, 320);
    }
  }

  if (!avatarUrl && ogImage && isAllowedAvatarHost(ogImage, "linkedin")) {
    avatarUrl = ogImage;
  }

  return { displayName, bio, avatarUrl, highlights };
};

const fetchFacebookProfileViaScrapeCreators = async (
  handle: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<ScrapeCreatorsProfileResult | null> => {
  try {
    const profileUrl = buildProfileUrl("facebook", handle);
    const res = await fetcher(
      `${SCRAPECREATORS_API_BASE}/facebook/profile?url=${encodeURIComponent(profileUrl)}`,
      {
        method: "GET",
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      isPrivate?: boolean;
      account_status?: string;
      name?: string;
      pageIntro?: string;
      intro?: string;
      bio?: string;
      about?: string;
      description?: string;
      biography?: string;
      category?: string;
      website?: string;
      links?: unknown[];
      profilePicLarge?: string;
      profilePicMedium?: string;
      profilePicSmall?: string;
    };
    if (json.isPrivate || json.account_status === "private") {
      return {
        reachedProfile: false,
        isPrivateProfile: true,
        displayName: null,
        bio: null,
        avatarUrl: null,
        rawTextParts: [],
      };
    }
    if (
      !json.name &&
      !json.pageIntro &&
      !json.intro &&
      !json.bio &&
      !json.about &&
      !json.description
    ) {
      return null;
    }

    const rawTextParts: string[] = [];
    const displayName = json.name?.trim() || null;
    const bioSource =
      json.pageIntro?.trim() ||
      json.intro?.trim() ||
      json.bio?.trim() ||
      json.about?.trim() ||
      json.description?.trim() ||
      json.biography?.trim() ||
      null;
    if (displayName) rawTextParts.push(displayName);
    for (const part of [
      json.pageIntro,
      json.intro,
      json.bio,
      json.about,
      json.description,
      json.biography,
      json.category,
      json.website,
    ]) {
      if (typeof part === "string" && part.trim()) rawTextParts.push(part.trim());
    }
    if (Array.isArray(json.links)) {
      for (const link of json.links) {
        if (typeof link === "string" && link.trim()) {
          rawTextParts.push(link.trim());
        } else if (link && typeof link === "object") {
          for (const val of Object.values(link as Record<string, unknown>)) {
            if (typeof val === "string" && val.trim()) {
              rawTextParts.push(val.trim());
            }
          }
        }
      }
    }

    const rawAvatar =
      json.profilePicLarge ||
      json.profilePicMedium ||
      json.profilePicSmall ||
      null;

    return {
      reachedProfile: true,
      displayName,
      bio: bioSource ? bioSource.slice(0, 320) : null,
      avatarUrl:
        rawAvatar && isAllowedAvatarHost(rawAvatar, "facebook")
          ? rawAvatar
          : null,
      rawTextParts,
    };
  } catch {
    return null;
  }
};

const fetchFacebookProfilePostsTextViaScrapeCreators = async (
  handle: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<string[]> => {
  try {
    const profileUrl = buildProfileUrl("facebook", handle);
    const res = await fetcher(
      `${SCRAPECREATORS_API_BASE}/facebook/profile/posts?url=${encodeURIComponent(profileUrl)}`,
      {
        method: "GET",
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      isPrivate?: boolean;
      account_status?: string;
      posts?: Array<{
        text?: string | null;
        description?: string | null;
        url?: string | null;
        permalink?: string | null;
        author?: { id?: string | null; name?: string | null } | null;
      }>;
    };
    if (json.isPrivate || json.account_status === "private") return [];
    const texts: string[] = [];
    for (const post of (json.posts ?? []).slice(0, 5)) {
      const postText = (post?.text ?? post?.description ?? "").trim();
      if (!postText) continue;
      // Ensure post belongs to this profile when URL carries a vanity slug
      const postUrl = post.url || post.permalink || "";
      const slugMatch = postUrl.match(
        /facebook\.com\/([a-zA-Z0-9.]{3,50})\/(?:posts|photos|videos)\//i,
      );
      if (
        slugMatch &&
        !handle.startsWith("id:") &&
        slugMatch[1].toLowerCase() !== handle.toLowerCase()
      ) {
        continue;
      }
      texts.push(postText);
    }
    return texts;
  } catch {
    return [];
  }
};

const fetchLinkedInProfileViaScrapeCreators = async (
  handle: string,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<ScrapeCreatorsProfileResult | null> => {
  try {
    const profileUrl = buildProfileUrl("linkedin", handle);
    const res = await fetcher(
      `${SCRAPECREATORS_API_BASE}/linkedin/profile?url=${encodeURIComponent(profileUrl)}`,
      {
        method: "GET",
        headers: { "x-api-key": apiKey, Accept: "application/json" },
      },
    );
    if (res.status === 404) {
      return {
        reachedProfile: false,
        isPrivateProfile: true,
        displayName: null,
        bio: null,
        avatarUrl: null,
        rawTextParts: [],
      };
    }
    if (!res.ok) return null;
    const json = (await res.json()) as {
      error?: string;
      name?: string;
      headline?: string;
      about?: string;
      image?: string;
      recentPosts?: Array<{
        title?: string;
        text?: string;
        url?: string;
        link?: string;
        activityType?: string;
      }>;
      activity?: Array<{
        title?: string;
        text?: string;
        url?: string;
        link?: string;
        activityType?: string;
      }>;
      projects?: Array<{ name?: string; description?: string }>;
      articles?: Array<{ headline?: string; articleBody?: string }>;
      experience?: Array<{
        name?: string;
        member?: { description?: string };
      }>;
    };
    if (json.error === "not_found") {
      return {
        reachedProfile: false,
        isPrivateProfile: true,
        displayName: null,
        bio: null,
        avatarUrl: null,
        rawTextParts: [],
      };
    }
    if (!json.name && !json.about && !json.headline) return null;

    const rawTextParts: string[] = [];
    const displayName = json.name?.trim() || null;
    const bioSource = json.headline?.trim() || json.about?.trim() || null;
    if (displayName) rawTextParts.push(displayName);
    if (json.headline?.trim()) rawTextParts.push(json.headline.trim());
    if (json.about?.trim()) rawTextParts.push(json.about.trim());

    for (const proj of (json.projects ?? []).slice(0, 6)) {
      if (proj?.name?.trim()) rawTextParts.push(proj.name.trim());
      if (proj?.description?.trim()) rawTextParts.push(proj.description.trim());
    }
    for (const art of (json.articles ?? []).slice(0, 4)) {
      if (art?.headline?.trim()) rawTextParts.push(art.headline.trim());
      if (art?.articleBody?.trim()) rawTextParts.push(art.articleBody.trim());
    }
    for (const exp of (json.experience ?? []).slice(0, 4)) {
      if (exp?.member?.description?.trim()) {
        rawTextParts.push(exp.member.description.trim());
      }
    }

    const highlights: ProfileHighlight[] = [];
    for (const post of [
      ...(json.recentPosts ?? []),
      ...(json.activity ?? []),
    ].slice(0, 8)) {
      const postLink = post?.url || post?.link || "";
      const isOwnPost = isLinkedInPostAuthoredByHandle(postLink, null, handle);
      if (isOwnPost) {
        if (post?.title?.trim()) rawTextParts.push(post.title.trim());
        if (post?.text?.trim()) rawTextParts.push(post.text.trim());
      }
      const snippet = (post?.text || post?.title || "")
        .replace(/\s+/g, " ")
        .trim();
      if (snippet.length >= 25 && highlights.length < 2) {
        const postUrl = postLink.startsWith("https://") ? postLink : undefined;
        if (!highlights.some((h) => h.text === snippet)) {
          highlights.push({
            platform: "linkedin",
            text: snippet.length > 220 ? `${snippet.slice(0, 217)}…` : snippet,
            ...(postUrl ? { url: postUrl } : {}),
          });
        }
      }
    }

    const rawAvatar = json.image || null;
    return {
      reachedProfile: true,
      displayName,
      bio: bioSource ? bioSource.slice(0, 320) : null,
      avatarUrl:
        rawAvatar && isAllowedAvatarHost(rawAvatar, "linkedin")
          ? rawAvatar
          : null,
      rawTextParts,
      highlights,
    };
  } catch {
    return null;
  }
};

export const fetchPublicProfileMeta = async (
  platform: Platform,
  handle: string,
  fetcher: typeof fetch = fetch,
  fallback?: FetchPublicProfileOptions,
): Promise<ExtractedPublicProfile> => {
  if (platform === "twitter") {
    return fetchTwitterProfileMeta(handle, fetcher, fallback);
  }
  if (platform === "instagram") {
    return fetchInstagramProfileMeta(handle, fetcher, fallback);
  }

  const profileUrl = buildProfileUrl(platform, handle);
  let displayName: string | null = fallback?.authorName ?? null;
  let bio: string | null = null;
  let avatarUrl: string | null = fallback?.authorAvatarUrl ?? null;
  let highlights: ProfileHighlight[] = [];
  let isPrivateProfile = false;
  const rawTextParts: string[] = [];
  let reachedProfile = false;

  if (fallback?.scrapeCreatorsApiKey) {
    const sc =
      platform === "facebook"
        ? await fetchFacebookProfileViaScrapeCreators(
            handle,
            fallback.scrapeCreatorsApiKey,
            fetcher,
          )
        : await fetchLinkedInProfileViaScrapeCreators(
            handle,
            fallback.scrapeCreatorsApiKey,
            fetcher,
          );
    if (sc?.isPrivateProfile) isPrivateProfile = true;
    if (sc?.reachedProfile) {
      reachedProfile = true;
      if (sc.displayName) displayName = sc.displayName;
      if (sc.bio) bio = sc.bio;
      if (sc.avatarUrl) avatarUrl = sc.avatarUrl;
      rawTextParts.push(...sc.rawTextParts);

      // For public Facebook profiles/pages, also check their recent public posts
      // when verifying a specific key that wasn't in the bio itself.
      if (
        platform === "facebook" &&
        fallback.expectedPublicKey &&
        !textContainsPublicKey(rawTextParts.join("\n"), fallback.expectedPublicKey)
      ) {
        const postTexts = await fetchFacebookProfilePostsTextViaScrapeCreators(
          handle,
          fallback.scrapeCreatorsApiKey,
          fetcher,
        );
        if (postTexts.length > 0) {
          rawTextParts.push(...postTexts);
        }
      }

      const avatarDataUrl = await downloadProfileAvatarDataUrl(
        avatarUrl,
        platform,
        fetcher,
      );
      return {
        displayName,
        bio,
        avatarUrl,
        avatarDataUrl,
        highlights: sc.highlights ?? [],
        rawProfileText: rawTextParts.join("\n").trim() || null,
        reachedProfile,
        isPrivateProfile: false,
      };
    }
  }

  const crawlProfileUrl =
    platform === "linkedin" ? profileUrl.replace(/\/+$/, "") : profileUrl;

  const tryCrawlerFetch = async (
    activeFetcher: typeof fetch,
    userAgents: string[],
  ): Promise<void> => {
    for (const ua of userAgents) {
      try {
        const { response, finalUrl } = await fetchWithSafePlatformRedirects(
          crawlProfileUrl,
          platform,
          ua,
          activeFetcher,
        );
        if (!response.ok) continue;

        const html = await response.text();
        if (isAuthWallHtml(platform, html, finalUrl)) continue;

        const rawText = extractRawProfileText(html, {
          platform,
          expectedHandle: handle,
        });
        if (rawText) rawTextParts.push(rawText);

        if (platform === "facebook") {
          const parsed = parseFacebookProfileHtml(html);
          // Facebook often returns a logged-out stub with only og:title (name)
          // and generic "X is on Facebook. Join Facebook..." boilerplate while
          // hiding the user's actual bio. Only mark reachedProfile when an actual
          // bio was exposed (rawTextParts is still preserved in case the tag appears).
          if (parsed.bio) {
            reachedProfile = true;
          }
          if (parsed.displayName) displayName = parsed.displayName;
          if (parsed.bio) bio = parsed.bio;
          if (parsed.avatarUrl) avatarUrl = parsed.avatarUrl;
        } else {
          const parsed = parseLinkedInProfileHtml(html);
          if (parsed.displayName || parsed.bio || parsed.avatarUrl) {
            reachedProfile = true;
          }
          if (parsed.displayName) displayName = parsed.displayName;
          if (parsed.bio) bio = parsed.bio;
          if (parsed.avatarUrl) avatarUrl = parsed.avatarUrl;
          if (parsed.highlights.length > 0 && highlights.length === 0) {
            highlights = parsed.highlights;
          }
        }

        if (reachedProfile && (bio || rawText)) break;
      } catch {
        // continue
      }
    }
  };

  await tryCrawlerFetch(fetcher, CRAWLER_USER_AGENTS);

  if (!reachedProfile && fallback?.proxyFetcher) {
    await tryCrawlerFetch(fallback.proxyFetcher, CRAWLER_USER_AGENTS);
  }

  const avatarDataUrl = await downloadProfileAvatarDataUrl(
    avatarUrl,
    platform,
    fetcher,
  );

  return {
    displayName,
    bio,
    avatarUrl,
    avatarDataUrl,
    highlights,
    rawProfileText: rawTextParts.join("\n").trim() || null,
    reachedProfile,
    isPrivateProfile: !reachedProfile && isPrivateProfile,
  };
};

// =============================================================================
// Public Post / Comment Fetching (fallback for Facebook, LinkedIn, X, Instagram)
// =============================================================================

export type FetchSocialPostResult =
  | {
      ok: true;
      platform: Platform;
      authorHandle: string;
      authorName: string | null;
      authorAvatarUrl: string | null;
      postRef: string;
      text: string | null;
      postHighlight?: ProfileHighlight | null;
    }
  | {
      ok: false;
      reason: "invalid_url" | "private_or_unavailable" | "fetch_failed";
      error: string;
    };

export interface FetchSocialPostOptions {
  scrapeCreatorsApiKey?: string;
  expectedPublicKey?: string;
  proxyFetcher?: typeof fetch;
}

const resolveLinkedInShortUrl = async (
  shortUrl: string,
  fetcher: typeof fetch,
): Promise<string> => {
  let currentUrl = shortUrl;
  try {
    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      const parsed = new URL(currentUrl);
      if (!isLinkedInShortHost(parsed.hostname)) return currentUrl;
      const res = await fetcher(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": CRAWLER_USER_AGENTS[0],
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) break;
        const nextUrl = new URL(location, currentUrl).toString();
        if (!isAllowedHostForPlatform(nextUrl, "linkedin")) break;
        currentUrl = nextUrl;
        continue;
      }
      break;
    }
  } catch {
    // keep original
  }
  return currentUrl;
};

const isFacebookShareOrShortUrl = (urlStr: string): boolean => {
  try {
    const u = new URL(urlStr);
    const h = u.hostname.toLowerCase();
    return (
      h === "fb.watch" ||
      h === "www.fb.watch" ||
      /^\/share\//i.test(u.pathname)
    );
  } catch {
    return false;
  }
};

const resolveFacebookShareUrl = async (
  shareUrl: string,
  fetcher: typeof fetch,
  proxyFetcher?: typeof fetch,
): Promise<string> => {
  const attempt = async (activeFetcher: typeof fetch): Promise<string> => {
    let currentUrl = shareUrl;
    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      const res = await activeFetcher(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": CRAWLER_USER_AGENTS[0],
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) break;
        const nextUrl = new URL(location, currentUrl).toString();
        if (!isAllowedHostForPlatform(nextUrl, "facebook")) break;
        // If Facebook bounced to /login/?next=..., unwrap the destination URL
        const nextParsed = new URL(nextUrl);
        if (/^\/login\b/i.test(nextParsed.pathname)) {
          const unwrapped = nextParsed.searchParams.get("next");
          if (unwrapped && isAllowedHostForPlatform(unwrapped, "facebook")) {
            return unwrapped;
          }
          break;
        }
        currentUrl = nextUrl;
        if (!isFacebookShareOrShortUrl(currentUrl)) return currentUrl;
        continue;
      }
      break;
    }
    return currentUrl;
  };

  try {
    const resolved = await attempt(fetcher);
    if (resolved !== shareUrl) return resolved;
  } catch {
    // fall through
  }
  if (proxyFetcher) {
    try {
      const resolved = await attempt(proxyFetcher);
      if (resolved !== shareUrl) return resolved;
    } catch {
      // keep original
    }
  }
  return shareUrl;
};

const extractFacebookHandleFromUrlOrHandle = (
  raw: string | null | undefined,
): string | null => {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();

  // Direct handle or profile URL (facebook.com/<user>, profile.php?id=..., people/.../<id>)
  const direct = validateFacebook(trimmed);
  if (direct.valid) return direct.value;

  // Post/photo/video/permalink URLs
  try {
    const u = new URL(
      /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`,
    );
    const idParam = u.searchParams.get("id");
    if (idParam && /^\d{1,25}$/.test(idParam)) {
      return `id:${idParam}`;
    }
    const postMatch = u.pathname.match(
      /^\/([a-zA-Z0-9.]{3,50})\/(?:posts|photos|videos)\//i,
    );
    if (postMatch) {
      const checked = validateFacebook(postMatch[1]);
      if (checked.valid) return checked.value;
    }
  } catch {
    // ignore
  }
  return null;
};

const fetchTwitterPost = async (
  rawUrl: string,
  fetcher: typeof fetch,
): Promise<FetchSocialPostResult> => {
  const m = rawUrl.match(
    /(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([a-zA-Z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/i,
  );
  if (!m) {
    return {
      ok: false,
      reason: "invalid_url",
      error:
        "Please paste a valid X/Twitter post link (https://x.com/username/status/...).",
    };
  }
  const hintUser = m[1].toLowerCase();
  const tweetId = m[2];
  let authorHandle: string | null = null;
  let authorName: string | null = null;
  let authorAvatarUrl: string | null = null;
  let text: string | null = null;

  try {
    const fxRes = await fetcher(
      `https://api.fxtwitter.com/${encodeURIComponent(hintUser)}/status/${encodeURIComponent(tweetId)}`,
      {
        method: "GET",
        headers: {
          "User-Agent": "NoAuthBot/1.0 (+https://noauth.uriv.me)",
          Accept: "application/json",
        },
      },
    );
    if (fxRes.ok) {
      const data = (await fxRes.json()) as {
        tweet?: {
          text?: string;
          author?: { screen_name?: string; name?: string; avatar_url?: string };
        };
      };
      if (data.tweet?.author?.screen_name) {
        const checked = validateTwitter(data.tweet.author.screen_name);
        if (checked.valid) authorHandle = checked.value;
      }
      if (data.tweet?.author?.name) authorName = data.tweet.author.name.trim();
      if (data.tweet?.author?.avatar_url) {
        authorAvatarUrl = upgradeTwitterAvatarUrl(data.tweet.author.avatar_url);
      }
      if (data.tweet?.text) text = data.tweet.text;
    }
  } catch {
    // fall through
  }

  if (!authorHandle || !text) {
    try {
      const synRes = await fetcher(
        `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(tweetId)}&token=a`,
        { method: "GET", headers: { Accept: "application/json" } },
      );
      if (synRes.ok) {
        const data = (await synRes.json()) as {
          text?: string;
          user?: {
            screen_name?: string;
            name?: string;
            profile_image_url_https?: string;
          };
        };
        if (!authorHandle && data.user?.screen_name) {
          const checked = validateTwitter(data.user.screen_name);
          if (checked.valid) authorHandle = checked.value;
        }
        if (!authorName && data.user?.name) authorName = data.user.name.trim();
        if (!authorAvatarUrl && data.user?.profile_image_url_https) {
          authorAvatarUrl = upgradeTwitterAvatarUrl(
            data.user.profile_image_url_https,
          );
        }
        if (!text && data.text) text = data.text;
      }
    } catch {
      // ignore
    }
  }

  const finalHandle =
    authorHandle ?? (hintUser !== "i" ? hintUser : null);
  if (!finalHandle || !text) {
    return {
      ok: false,
      reason: "private_or_unavailable",
      error:
        "Couldn't read that X/Twitter post. Make sure your account is public — or put your noauth key directly in your X bio.",
    };
  }

  return {
    ok: true,
    platform: "twitter",
    authorHandle: finalHandle,
    authorName,
    authorAvatarUrl,
    postRef: `tweet:${tweetId}`,
    text,
  };
};

const fetchInstagramPost = async (
  rawUrl: string,
  fetcher: typeof fetch,
  apiKey?: string,
): Promise<FetchSocialPostResult> => {
  const urlMatch = rawUrl.match(
    /(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/[^\s<>"')]+/i,
  );
  const candidate = urlMatch ? urlMatch[0] : rawUrl.trim();
  const normalizedUrl = /^https?:\/\//i.test(candidate)
    ? candidate
    : `https://${candidate}`;

  if (!isAllowedHostForPlatform(normalizedUrl, "instagram")) {
    return {
      ok: false,
      reason: "invalid_url",
      error:
        "Please paste a valid Instagram post link (https://www.instagram.com/p/...).",
    };
  }

  if (apiKey) {
    try {
      const res = await fetcher(
        `${SCRAPECREATORS_API_BASE}/instagram/post?url=${encodeURIComponent(normalizedUrl)}`,
        {
          method: "GET",
          headers: { "x-api-key": apiKey, Accept: "application/json" },
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            xdt_shortcode_media?: {
              shortcode?: string;
              owner?: {
                username?: string;
                full_name?: string;
                profile_pic_url?: string;
              };
              edge_media_to_caption?: {
                edges?: Array<{ node?: { text?: string } }>;
              };
            };
          };
        };
        const media = json.data?.xdt_shortcode_media;
        const username = media?.owner?.username?.trim();
        if (media && username) {
          const checked = validateInstagram(username);
          if (checked.valid) {
            return {
              ok: true,
              platform: "instagram",
              authorHandle: checked.value,
              authorName: media.owner?.full_name?.trim() || null,
              authorAvatarUrl:
                media.owner?.profile_pic_url &&
                isAllowedAvatarHost(media.owner.profile_pic_url, "instagram")
                  ? media.owner.profile_pic_url
                  : null,
              postRef: media.shortcode || `ig:${checked.value}`,
              text:
                media.edge_media_to_caption?.edges?.[0]?.node?.text?.trim() ??
                null,
            };
          }
        }
      }
    } catch {
      // fall back
    }
  }

  for (const ua of CRAWLER_USER_AGENTS) {
    try {
      const { response, finalUrl } = await fetchWithSafePlatformRedirects(
        normalizedUrl,
        "instagram",
        ua,
        fetcher,
      );
      if (!response.ok) continue;
      const html = await response.text();
      const ogUrl = extractMetaContent(html, "og:url") ?? finalUrl;
      const ogTitle =
        extractMetaContent(html, "twitter:title") ??
        extractMetaContent(html, "og:title");
      const ogDesc =
        extractMetaContent(html, "og:description") ??
        extractMetaContent(html, "description");

      let authorHandle: string | null = null;
      const urlUserMatch = ogUrl.match(
        /instagram\.com\/([a-zA-Z0-9._]+)\/p\/([A-Za-z0-9_-]+)/i,
      );
      if (urlUserMatch) {
        const checked = validateInstagram(urlUserMatch[1]);
        if (checked.valid) authorHandle = checked.value;
      }
      if (!authorHandle && ogTitle) {
        const m = ogTitle.match(/\(@([a-zA-Z0-9._]{1,30})\)/);
        if (m) {
          const checked = validateInstagram(m[1]);
          if (checked.valid) authorHandle = checked.value;
        }
      }
      if (authorHandle && (ogDesc || ogTitle)) {
        return {
          ok: true,
          platform: "instagram",
          authorHandle,
          authorName: null,
          authorAvatarUrl: null,
          postRef: urlUserMatch?.[2] ?? `ig:${authorHandle}`,
          text: [ogTitle, ogDesc].filter(Boolean).join("\n"),
        };
      }
    } catch {
      // try next UA
    }
  }

  return {
    ok: false,
    reason: "private_or_unavailable",
    error:
      "Couldn't read that Instagram post. Make sure your account is public — or put your noauth key directly in your Instagram bio.",
  };
};

export const fetchSocialPost = async (
  platform: Platform,
  rawUrl: string,
  fetcher: typeof fetch = fetch,
  options?: FetchSocialPostOptions,
): Promise<FetchSocialPostResult> => {
  if (platform === "twitter") {
    return fetchTwitterPost(rawUrl, fetcher);
  }
  if (platform === "instagram") {
    return fetchInstagramPost(rawUrl, fetcher, options?.scrapeCreatorsApiKey);
  }

  const trimmed = rawUrl.trim();
  const urlCandidateMatch =
    platform === "facebook"
      ? trimmed.match(
          /(?:https?:\/\/)?(?:www\.|m\.|mbasic\.|web\.)?(?:facebook\.com|fb\.com|fb\.watch)\/[^\s<>"')]+/i,
        )
      : trimmed.match(
          /(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.|m\.)?(?:linkedin\.com|lnkd\.in)\/[^\s<>"')]+/i,
        );
  const candidate = urlCandidateMatch ? urlCandidateMatch[0] : trimmed;
  let normalizedUrl = /^https?:\/\//i.test(candidate)
    ? candidate
    : `https://${candidate}`;

  if (!isAllowedHostForPlatform(normalizedUrl, platform)) {
    return {
      ok: false,
      reason: "invalid_url",
      error:
        platform === "facebook"
          ? "Please paste a valid public Facebook post link (facebook.com/share/p/... or facebook.com/username/posts/...)."
          : "Please paste a valid public LinkedIn post link (linkedin.com/posts/... or lnkd.in/...).",
    };
  }

  const originalNormalizedUrl = normalizedUrl;

  if (platform === "linkedin") {
    const u = new URL(normalizedUrl);
    if (isLinkedInShortHost(u.hostname)) {
      normalizedUrl = await resolveLinkedInShortUrl(normalizedUrl, fetcher);
    }
  } else if (platform === "facebook" && isFacebookShareOrShortUrl(normalizedUrl)) {
    normalizedUrl = await resolveFacebookShareUrl(
      normalizedUrl,
      fetcher,
      options?.proxyFetcher,
    );
  }

  // Primary via ScrapeCreators when available
  if (options?.scrapeCreatorsApiKey) {
    if (platform === "linkedin") {
      try {
        const res = await fetcher(
          `${SCRAPECREATORS_API_BASE}/linkedin/post?url=${encodeURIComponent(normalizedUrl)}`,
          {
            method: "GET",
            headers: {
              "x-api-key": options.scrapeCreatorsApiKey,
              Accept: "application/json",
            },
          },
        );
        if (res.ok) {
          const json = (await res.json()) as {
            error?: string;
            activityUrn?: string | null;
            contentUrn?: string | null;
            url?: string | null;
            name?: string | null;
            headline?: string | null;
            description?: string | null;
            author?: { name?: string | null; url?: string | null; image?: string | null } | null;
            comments?: Array<{
              author?: string | null;
              text?: string | null;
              linkedinUrl?: string | null;
              id?: string | null;
              urn?: string | null;
            }>;
          };
          if (json.error !== "not_found") {
            const combinedPostText = [json.name, json.headline, json.description]
              .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
              .join("\n")
              .trim();
            let postAuthorHandle: string | null = null;
            if (json.author?.url) {
              const checked = validateLinkedIn(json.author.url);
              if (checked.valid) postAuthorHandle = checked.value;
            }
            const rawAvatar = json.author?.image ?? null;
            const authorAvatarUrl =
              rawAvatar && isAllowedAvatarHost(rawAvatar, "linkedin")
                ? rawAvatar
                : null;
            const postRef =
              json.activityUrn?.toLowerCase() ||
              json.contentUrn?.toLowerCase() ||
              `linkedin:${postAuthorHandle ?? "post"}`;

            const expectedKey = options.expectedPublicKey;
            const postBodyHasKey = expectedKey
              ? textContainsPublicKey(combinedPostText, expectedKey)
              : extractPublicKeysFromText(combinedPostText).length > 0;

            if (!postBodyHasKey && Array.isArray(json.comments)) {
              for (const comment of json.comments) {
                if (!comment?.text || !comment.linkedinUrl) continue;
                const matched = expectedKey
                  ? textContainsPublicKey(comment.text, expectedKey)
                  : extractPublicKeysFromText(comment.text).length > 0;
                if (!matched) continue;
                const commenterCheck = validateLinkedIn(comment.linkedinUrl);
                if (!commenterCheck.valid) continue;

                const ownHighlight: ProfileHighlight | null =
                  postAuthorHandle === commenterCheck.value &&
                  json.description &&
                  json.description.trim().length >= 25
                    ? {
                        platform: "linkedin",
                        text:
                          json.description.replace(/\s+/g, " ").trim().slice(0, 220),
                        url: json.url || normalizedUrl,
                      }
                    : null;

                return {
                  ok: true,
                  platform: "linkedin",
                  authorHandle: commenterCheck.value,
                  authorName:
                    comment.author?.trim() ||
                    (postAuthorHandle === commenterCheck.value
                      ? json.author?.name?.trim() || null
                      : null),
                  authorAvatarUrl:
                    postAuthorHandle === commenterCheck.value
                      ? authorAvatarUrl
                      : null,
                  postRef: comment.id
                    ? `li_comment:${comment.id}`
                    : `${postRef}:comment`,
                  text: comment.text,
                  postHighlight: ownHighlight,
                };
              }
            }

            if (postAuthorHandle && combinedPostText) {
              return {
                ok: true,
                platform: "linkedin",
                authorHandle: postAuthorHandle,
                authorName: json.author?.name?.trim() || null,
                authorAvatarUrl,
                postRef,
                text: combinedPostText,
              };
            }
          }
        }
      } catch {
        // fall through to direct HTML
      }
    } else if (platform === "facebook") {
      const fbPostUrls =
        normalizedUrl !== originalNormalizedUrl
          ? [normalizedUrl, originalNormalizedUrl]
          : [normalizedUrl];
      for (const targetPostUrl of fbPostUrls) {
        try {
          const res = await fetcher(
            `${SCRAPECREATORS_API_BASE}/facebook/post?url=${encodeURIComponent(targetPostUrl)}`,
            {
              method: "GET",
              headers: {
                "x-api-key": options.scrapeCreatorsApiKey,
                Accept: "application/json",
              },
            },
          );
          if (!res.ok) continue;
          const json = (await res.json()) as {
            error?: string;
            post_id?: string | null;
            url?: string | null;
            description?: string | null;
            text?: string | null;
            message?: string | null;
            link_attachment?: {
              title?: string | null;
              description?: string | null;
            } | null;
            author?: {
              id?: string | null;
              name?: string | null;
              handle?: string | null;
              url?: string | null;
              image?: string | null;
            } | null;
            comments?: Array<{
              id?: string | null;
              text?: string | null;
              author?: {
                id?: string | null;
                name?: string | null;
                handle?: string | null;
                url?: string | null;
              } | null;
            }>;
          };
          if (json.error === "not_found") continue;

          let authorHandle: string | null = null;
          for (const cand of [
            json.author?.handle,
            json.author?.url,
            json.url,
            normalizedUrl,
            originalNormalizedUrl,
          ]) {
            const extracted = extractFacebookHandleFromUrlOrHandle(cand);
            if (extracted) {
              authorHandle = extracted;
              break;
            }
          }
          if (
            !authorHandle &&
            json.author?.id &&
            /^\d{1,25}$/.test(String(json.author.id).trim())
          ) {
            authorHandle = `id:${String(json.author.id).trim()}`;
          }

          const combinedPostText = [
            json.description,
            json.text,
            json.message,
            json.link_attachment?.title,
            json.link_attachment?.description,
          ]
            .filter((s): s is string => typeof s === "string" && s.trim().length > 0)
            .join("\n")
            .trim();

          const expectedKey = options.expectedPublicKey;
          const postBodyHasKey = expectedKey
            ? textContainsPublicKey(combinedPostText, expectedKey)
            : extractPublicKeysFromText(combinedPostText).length > 0;

          if (!postBodyHasKey && Array.isArray(json.comments)) {
            for (const comment of json.comments) {
              if (!comment?.text) continue;
              const matched = expectedKey
                ? textContainsPublicKey(comment.text, expectedKey)
                : extractPublicKeysFromText(comment.text).length > 0;
              if (!matched) continue;
              let commenterHandle =
                extractFacebookHandleFromUrlOrHandle(comment.author?.handle) ??
                extractFacebookHandleFromUrlOrHandle(comment.author?.url);
              if (
                !commenterHandle &&
                comment.author?.id &&
                /^\d{1,25}$/.test(String(comment.author.id).trim())
              ) {
                commenterHandle = `id:${String(comment.author.id).trim()}`;
              }
              if (!commenterHandle) continue;
              return {
                ok: true,
                platform: "facebook",
                authorHandle: commenterHandle,
                authorName: comment.author?.name?.trim() || null,
                authorAvatarUrl: null,
                postRef: comment.id
                  ? `fb_comment:${comment.id}`
                  : `fb:${commenterHandle}:comment`,
                text: comment.text,
              };
            }
          }

          const rawImg = json.author?.image ?? null;
          const authorAvatarUrl =
            rawImg &&
            !isTinyAvatarThumbnail(rawImg) &&
            isAllowedAvatarHost(rawImg, "facebook")
              ? rawImg
              : null;
          if (authorHandle && combinedPostText) {
            return {
              ok: true,
              platform: "facebook",
              authorHandle,
              authorName: json.author?.name?.trim() || null,
              authorAvatarUrl,
              postRef: json.post_id
                ? `fb:${json.post_id}`
                : `fb:${authorHandle}`,
              text: combinedPostText,
            };
          }
        } catch {
          // try next candidate / fall through
        }
      }
    }
  }

  // Direct crawler fetch fallback (and optional residential proxy fallback) for LinkedIn & Facebook posts
  const tryDirectPostFetch = async (
    activeFetcher: typeof fetch,
    userAgents: string[],
  ): Promise<FetchSocialPostResult | null> => {
    for (const ua of userAgents) {
      try {
        const { response, finalUrl } = await fetchWithSafePlatformRedirects(
          normalizedUrl,
          platform,
          ua,
          activeFetcher,
        );
        if (!response.ok) continue;
        const html = await response.text();
        if (isAuthWallHtml(platform, html, finalUrl)) continue;

        const ogUrl = extractMetaContent(html, "og:url") ?? finalUrl;
        const ogTitle =
          extractMetaContent(html, "og:title") ??
          extractMetaContent(html, "twitter:title");
        const ogDesc =
          extractMetaContent(html, "og:description") ??
          extractMetaContent(html, "description") ??
          extractMetaContent(html, "twitter:description");

        let authorHandle: string | null = null;
        let authorName: string | null = null;
        let authorAvatarUrl: string | null = null;
        const textParts: string[] = [];

        if (platform === "linkedin") {
          for (const block of extractJsonLdBlocks(html)) {
            const author = block.author as Record<string, unknown> | undefined;
            if (author && typeof author === "object") {
              if (typeof author.url === "string" && !authorHandle) {
                const checked = validateLinkedIn(author.url);
                if (checked.valid) authorHandle = checked.value;
              }
              if (typeof author.name === "string" && !authorName) {
                authorName = author.name.trim() || null;
              }
              if (!authorAvatarUrl) {
                const img = extractImageUrlFromJsonLdValue(author.image);
                if (img && isAllowedAvatarHost(img, "linkedin")) {
                  authorAvatarUrl = img;
                }
              }
            }
            for (const field of ["articleBody", "text", "headline", "description"]) {
              if (typeof block[field] === "string") {
                textParts.push(block[field] as string);
              }
            }
          }
          if (!authorHandle) {
            for (const cand of [ogUrl, finalUrl, normalizedUrl]) {
              const postsMatch = cand.match(
                /linkedin\.com\/posts\/([a-zA-Z0-9-]+?)(?:_|-(?=activity-))/i,
              );
              if (postsMatch) {
                const checked = validateLinkedIn(postsMatch[1]);
                if (checked.valid) {
                  authorHandle = checked.value;
                  break;
                }
              }
            }
          }
          if (!authorName && ogTitle) {
            const m = ogTitle.match(/^(.+?)\s+on\s+LinkedIn\b/i);
            if (m) authorName = m[1].trim();
          }
        } else {
          for (const cand of [
            ogUrl,
            finalUrl,
            normalizedUrl,
            originalNormalizedUrl,
          ]) {
            const extracted = extractFacebookHandleFromUrlOrHandle(cand);
            if (extracted) {
              authorHandle = extracted;
              break;
            }
          }
          if (ogTitle) {
            const cleaned = ogTitle
              .replace(/\s*\|\s*Facebook\s*$/i, "")
              .replace(/\s+on\s+Facebook\s*$/i, "")
              .split(/\s+[-–—]\s+/)[0]
              .trim();
            if (cleaned && cleaned.toLowerCase() !== "facebook") {
              authorName = cleaned;
            }
          }
        }

        if (ogTitle) textParts.push(ogTitle);
        if (ogDesc) textParts.push(ogDesc);
        const text = textParts.join("\n").trim() || null;

        if (authorHandle && text) {
          return {
            ok: true,
            platform,
            authorHandle,
            authorName,
            authorAvatarUrl,
            postRef: `${platform}:${authorHandle}:${Date.now()}`,
            text,
          };
        }
      } catch {
        // try next UA
      }
    }
    return null;
  };

  const directPost = await tryDirectPostFetch(fetcher, CRAWLER_USER_AGENTS);
  if (directPost) return directPost;

  if (options?.proxyFetcher) {
    const proxiedPost = await tryDirectPostFetch(options.proxyFetcher, [
      CRAWLER_USER_AGENTS[0],
      CRAWLER_USER_AGENTS[1],
    ]);
    if (proxiedPost) return proxiedPost;
  }

  const label = platform === "facebook" ? "Facebook" : "LinkedIn";
  return {
    ok: false,
    reason: "private_or_unavailable",
    error: `Couldn't read that ${label} post. Make sure the post audience is set to Public and paste the direct post link — you can delete it right after verification.`,
  };
};
