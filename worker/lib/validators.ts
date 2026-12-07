import type { Platform } from "../types";

export type HandleValidationResult =
  | {
      valid: true;
      platform: Platform;
      value: string;
      display: string;
      url: string;
    }
  | {
      valid: false;
      error: string;
    };

const INSTAGRAM_RESERVED = new Set([
  "about",
  "accounts",
  "api",
  "challenge",
  "developer",
  "direct",
  "directory",
  "explore",
  "legal",
  "login",
  "p",
  "privacy",
  "reel",
  "reels",
  "s",
  "stories",
  "tv",
  "web",
]);

const TWITTER_RESERVED = new Set([
  "about",
  "compose",
  "explore",
  "hashtag",
  "home",
  "i",
  "intent",
  "jobs",
  "login",
  "logout",
  "messages",
  "notifications",
  "privacy",
  "search",
  "settings",
  "share",
  "signup",
  "tos",
]);

const LINKEDIN_RESERVED = new Set([
  "company",
  "feed",
  "groups",
  "jobs",
  "learning",
  "login",
  "messaging",
  "mynetwork",
  "notifications",
  "posts",
  "pulse",
  "sales",
  "school",
  "search",
  "settings",
  "signup",
]);

const FACEBOOK_RESERVED = new Set([
  "about",
  "ads",
  "bookmarks",
  "business",
  "developers",
  "events",
  "friends",
  "gaming",
  "groups",
  "hashtag",
  "help",
  "home",
  "legal",
  "login",
  "marketplace",
  "messages",
  "notifications",
  "pages",
  "photo",
  "photos",
  "policies",
  "privacy",
  "reel",
  "reels",
  "saved",
  "search",
  "settings",
  "share",
  "sharer",
  "stories",
  "video",
  "watch",
]);

export const parsePlatform = (raw: string): Platform | null => {
  const p = raw.trim().toLowerCase();
  if (p === "instagram" || p === "ig") return "instagram";
  if (p === "twitter" || p === "x") return "twitter";
  if (p === "facebook" || p === "fb") return "facebook";
  if (p === "linkedin" || p === "in" || p === "li") return "linkedin";
  return null;
};

export const buildProfileUrl = (platform: Platform, handle: string): string => {
  if (platform === "instagram") {
    return `https://www.instagram.com/${encodeURIComponent(handle)}/`;
  }
  if (platform === "linkedin") {
    return `https://www.linkedin.com/in/${encodeURIComponent(handle)}/`;
  }
  if (platform === "twitter") {
    return `https://x.com/${encodeURIComponent(handle)}`;
  }
  if (handle.startsWith("id:")) {
    return `https://www.facebook.com/profile.php?id=${encodeURIComponent(handle.slice(3))}`;
  }
  return `https://www.facebook.com/${encodeURIComponent(handle)}`;
};

export const formatHandleDisplay = (
  platform: Platform,
  handle: string,
): string => {
  if (platform === "instagram" || platform === "twitter") return `@${handle}`;
  if (platform === "linkedin") return `in/${handle}`;
  if (handle.startsWith("id:")) return `fb.com/profile`;
  return `fb.com/${handle}`;
};

export const validateInstagram = (raw: string): HandleValidationResult => {
  const trimmed = raw.trim();
  let handle = "";

  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|m\.)?(?:instagram\.com|instagr\.am)\/([^/?#]+)/i,
  );
  if (urlMatch) {
    handle = urlMatch[1];
  } else if (trimmed.startsWith("@")) {
    handle = trimmed.slice(1);
  } else if (/^[a-zA-Z0-9._]{1,30}$/.test(trimmed)) {
    handle = trimmed;
  } else {
    return {
      valid: false,
      error:
        "Invalid Instagram profile. Use an @username or instagram.com/username link.",
    };
  }

  handle = handle.toLowerCase().trim();

  if (
    !handle ||
    handle.length > 30 ||
    !/^[a-z0-9._]+$/.test(handle) ||
    handle.startsWith(".") ||
    handle.endsWith(".") ||
    handle.includes("..") ||
    INSTAGRAM_RESERVED.has(handle)
  ) {
    return {
      valid: false,
      error: `Invalid Instagram handle "${raw}". Usernames must be 1–30 characters using letters, numbers, periods, or underscores.`,
    };
  }

  return {
    valid: true,
    platform: "instagram",
    value: handle,
    display: formatHandleDisplay("instagram", handle),
    url: buildProfileUrl("instagram", handle),
  };
};

export const validateTwitter = (raw: string): HandleValidationResult => {
  const trimmed = raw.trim();
  let handle = "";

  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/([^/?#]+)/i,
  );
  if (urlMatch) {
    handle = urlMatch[1];
  } else if (trimmed.startsWith("@")) {
    handle = trimmed.slice(1);
  } else if (/^[a-zA-Z0-9_]{1,15}$/.test(trimmed)) {
    handle = trimmed;
  } else {
    return {
      valid: false,
      error:
        "Invalid X/Twitter profile. Use an x.com/username link, twitter.com/username link, or @handle.",
    };
  }

  handle = handle.toLowerCase().trim();

  if (
    !handle ||
    handle.length > 15 ||
    !/^[a-z0-9_]+$/.test(handle) ||
    TWITTER_RESERVED.has(handle)
  ) {
    return {
      valid: false,
      error: `Invalid X/Twitter handle "${raw}". Handles must be 1–15 characters using letters, numbers, or underscores.`,
    };
  }

  return {
    valid: true,
    platform: "twitter",
    value: handle,
    display: formatHandleDisplay("twitter", handle),
    url: buildProfileUrl("twitter", handle),
  };
};

export const validateLinkedIn = (raw: string): HandleValidationResult => {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let slug = "";

  const inUrlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.|m\.)?linkedin\.com\/in\/([^/?#]+)/i,
  );
  if (inUrlMatch) {
    try {
      slug = decodeURIComponent(inUrlMatch[1]);
    } catch {
      slug = inUrlMatch[1];
    }
  } else if (/^in\/([a-zA-Z0-9-]{3,100})$/i.test(trimmed)) {
    slug = trimmed.slice(3);
  } else if (/^@([a-zA-Z0-9-]{3,100})$/.test(trimmed)) {
    slug = trimmed.slice(1);
  } else if (/^[a-zA-Z0-9-]{3,100}$/.test(trimmed)) {
    slug = trimmed;
  } else {
    return {
      valid: false,
      error:
        "Invalid LinkedIn profile. Use your username (e.g. your-name) or linkedin.com/in/your-name link.",
    };
  }

  slug = slug.toLowerCase().trim().replace(/\/+$/, "");

  if (
    slug.length < 3 ||
    slug.length > 100 ||
    !/^[a-z0-9-]+$/.test(slug) ||
    slug.startsWith("-") ||
    slug.endsWith("-") ||
    slug.includes("--") ||
    LINKEDIN_RESERVED.has(slug)
  ) {
    return {
      valid: false,
      error: `Invalid LinkedIn profile "${raw}". Use your username (e.g. your-name) or linkedin.com/in/your-name link.`,
    };
  }

  return {
    valid: true,
    platform: "linkedin",
    value: slug,
    display: formatHandleDisplay("linkedin", slug),
    url: buildProfileUrl("linkedin", slug),
  };
};

export const validateFacebook = (raw: string): HandleValidationResult => {
  const trimmed = raw.trim().replace(/\/+$/, "");
  let identifier = "";

  if (/^id:\d{1,25}$/i.test(trimmed)) {
    identifier = `id:${trimmed.slice(3)}`;
    return {
      valid: true,
      platform: "facebook",
      value: identifier,
      display: formatHandleDisplay("facebook", identifier),
      url: buildProfileUrl("facebook", identifier),
    };
  }

  const profileIdMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|m\.|mbasic\.|web\.|mobile\.)?(?:facebook\.com|fb\.com)\/profile\.php\?[^#]*\bid=(\d{1,25})/i,
  );
  if (profileIdMatch) {
    identifier = `id:${profileIdMatch[1]}`;
    return {
      valid: true,
      platform: "facebook",
      value: identifier,
      display: formatHandleDisplay("facebook", identifier),
      url: buildProfileUrl("facebook", identifier),
    };
  }

  const peopleIdMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|m\.|mbasic\.|web\.|mobile\.)?(?:facebook\.com|fb\.com)\/people\/[^/?#]+\/(\d{1,25})(?:\/|$|\?|#)/i,
  );
  if (peopleIdMatch) {
    identifier = `id:${peopleIdMatch[1]}`;
    return {
      valid: true,
      platform: "facebook",
      value: identifier,
      display: formatHandleDisplay("facebook", identifier),
      url: buildProfileUrl("facebook", identifier),
    };
  }

  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|m\.|mbasic\.|web\.|mobile\.)?(?:facebook\.com|fb\.com)\/([^/?#]+)/i,
  );
  if (urlMatch) {
    identifier = urlMatch[1];
  } else if (/^fb\/([a-zA-Z0-9.]{3,50})$/i.test(trimmed)) {
    identifier = trimmed.slice(3);
  } else if (/^@([a-zA-Z0-9.]{3,50})$/.test(trimmed)) {
    identifier = trimmed.slice(1);
  } else if (/^[a-zA-Z0-9.]{3,50}$/.test(trimmed)) {
    identifier = trimmed;
  } else {
    return {
      valid: false,
      error:
        "Invalid Facebook profile. Use your username (e.g. your.name) or facebook.com/username link.",
    };
  }

  identifier = identifier.toLowerCase().trim();

  if (
    identifier.length < 3 ||
    identifier.length > 50 ||
    !/^[a-z0-9.]+$/.test(identifier) ||
    identifier.startsWith(".") ||
    identifier.endsWith(".") ||
    identifier.includes("..") ||
    FACEBOOK_RESERVED.has(identifier)
  ) {
    return {
      valid: false,
      error: `Invalid Facebook profile "${raw}". Use your username (e.g. your.name) or facebook.com/username link.`,
    };
  }

  return {
    valid: true,
    platform: "facebook",
    value: identifier,
    display: formatHandleDisplay("facebook", identifier),
    url: buildProfileUrl("facebook", identifier),
  };
};

export const isLikelyPostUrl = (platform: Platform, raw: string): boolean => {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (platform === "linkedin") {
    return /(?:lnkd\.in\/|linkedin\.com\/(?:posts|feed\/update|pulse)\/)/i.test(
      trimmed,
    );
  }
  if (platform === "facebook") {
    return /(?:fb\.watch\/|(?:facebook\.com|fb\.com)\/(?:share\/|permalink\.php|story\.php|reel\/|watch\/|photo\/|[^/?#]+\/(?:posts|photos|videos)\/))/i.test(
      trimmed,
    );
  }
  if (platform === "twitter") {
    return /(?:x\.com|twitter\.com)\/[^/?#]+\/status(?:es)?\/\d+/i.test(trimmed);
  }
  return /(?:instagram\.com|instagr\.am)\/(?:(?:p|reel|reels|tv)\/|[^/?#]+\/(?:p|reel|reels|tv)\/)/i.test(
    trimmed,
  );
};

export const validateHandle = (
  platform: Platform,
  raw: string,
): HandleValidationResult => {
  if (platform === "instagram") return validateInstagram(raw);
  if (platform === "twitter") return validateTwitter(raw);
  if (platform === "facebook") return validateFacebook(raw);
  return validateLinkedIn(raw);
};

export const validateDeveloperEmail = (
  raw: string,
): { valid: true; email: string } | { valid: false; error: string } => {
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254) {
    return { valid: false, error: "Please enter a valid email address." };
  }
  const emailRe = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
  if (!emailRe.test(email)) {
    return { valid: false, error: "That doesn't look like a valid email address." };
  }
  return { valid: true, email };
};
