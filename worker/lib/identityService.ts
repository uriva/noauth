import {
  extractPublicKeysFromText,
  formatBioTag,
  generateApiKey,
  isValidEd25519PublicKey,
  normalizePublicKeyInput,
  sha256Hex,
  stripNoAuthTagFromBio,
  textContainsPublicKey,
  verifyEd25519Signature,
} from "./crypto";
import {
  downloadProfileAvatarDataUrl,
  fetchPublicProfileMeta,
  fetchSocialPost,
} from "./socialFetcher";
import {
  buildProfileUrl,
  formatHandleDisplay,
  validateDeveloperEmail,
  validateHandle,
} from "./validators";
import type {
  ApiKeyRow,
  IdentityRow,
  Platform,
  ProfileBioItem,
  ProfileHighlight,
  ProfilePhotoSlide,
  PublicIdentityResponse,
  PublicLinkedProfile,
  UnifiedKeyIdentityResponse,
  VerificationSource,
} from "../types";

const BIO_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const UNLINK_MAX_SKEW_MS = 5 * 60 * 1000; // 5 minutes

const NAME_PLATFORM_PRIORITY: Platform[] = [
  "linkedin",
  "facebook",
  "twitter",
  "instagram",
];

const PHOTO_PLATFORM_PRIORITY: Platform[] = [
  "instagram",
  "facebook",
  "linkedin",
  "twitter",
];

const BIO_PLATFORM_PRIORITY: Platform[] = [
  "instagram",
  "twitter",
  "facebook",
  "linkedin",
];

const HIGHLIGHT_PLATFORM_PRIORITY: Platform[] = [
  "twitter",
  "linkedin",
  "instagram",
  "facebook",
];

const parseHighlightsJson = (raw: string | null | undefined): ProfileHighlight[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ProfileHighlight =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as ProfileHighlight).text === "string" &&
          (item as ProfileHighlight).text.trim().length > 0,
      )
      .slice(0, 4);
  } catch {
    return [];
  }
};

const normalizeComparableText = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const prettyNameFromHandle = (handle: string): string => {
  const stripped = handle.replace(/^id:/i, "");
  const parts = stripped
    .split(/[._-]+/)
    .filter((p) => p.length > 0 && !/^\d+$/.test(p));
  if (parts.length === 0) return handle;
  return parts
    .slice(0, 3)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
};

const buildAvatarProxyUrl = (
  origin: string,
  platform: Platform,
  handle: string,
): string =>
  `${origin}/api/avatar/${encodeURIComponent(platform)}/${encodeURIComponent(handle)}`;

const rowToPublicLinkedProfile = (
  row: IdentityRow,
  origin: string,
): PublicLinkedProfile => ({
  platform: row.platform,
  handle: row.handle,
  display: formatHandleDisplay(row.platform, row.handle),
  url: buildProfileUrl(row.platform, row.handle),
  source: row.source,
  verifiedAt: row.verified_at,
  lastCheckedAt: row.last_checked_at,
  displayName: row.display_name,
  bio: row.bio,
  avatarUrl: row.avatar_data
    ? buildAvatarProxyUrl(origin, row.platform, row.handle)
    : row.avatar_url,
  highlights: parseHighlightsJson(row.highlights_json),
});

const pickBestDisplayName = (rows: IdentityRow[]): string | null => {
  const handles = new Set(rows.map((r) => r.handle.toLowerCase()));
  let best: string | null = null;
  let bestScore = -Infinity;

  for (const row of rows) {
    const candidate = row.display_name?.trim();
    if (!candidate) continue;
    const words = candidate.split(/\s+/).filter(Boolean);
    let score = words.length >= 2 && words.length <= 4 ? 50 : words.length === 1 ? 20 : 10;
    if (handles.has(candidate.toLowerCase().replace(/^@/, ""))) score -= 25;
    if (candidate.length >= 3 && candidate.length <= 40) score += 10;
    const prioIdx = NAME_PLATFORM_PRIORITY.indexOf(row.platform);
    if (prioIdx >= 0) score += (NAME_PLATFORM_PRIORITY.length - prioIdx) * 2;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }

  if (best) return best;
  if (rows.length > 0) return prettyNameFromHandle(rows[0].handle);
  return null;
};

const joinPlatformBios = (
  rows: IdentityRow[],
): { bios: ProfileBioItem[]; joinedBio: string | null } => {
  const byPlatform = new Map<Platform, IdentityRow>();
  for (const r of rows) {
    if (!byPlatform.has(r.platform)) byPlatform.set(r.platform, r);
  }

  const ordered: ProfileBioItem[] = [];
  for (const platform of BIO_PLATFORM_PRIORITY) {
    const row = byPlatform.get(platform);
    const cleaned = row?.bio?.replace(/\s+/g, " ").trim();
    if (cleaned) ordered.push({ platform, text: cleaned });
  }

  const deduped: ProfileBioItem[] = [];
  for (const item of ordered) {
    const norm = normalizeComparableText(item.text);
    if (!norm) continue;
    const idx = deduped.findIndex((prev) => {
      const prevNorm = normalizeComparableText(prev.text);
      return (
        prevNorm === norm || prevNorm.includes(norm) || norm.includes(prevNorm)
      );
    });
    if (idx === -1) {
      deduped.push(item);
    } else if (norm.length > normalizeComparableText(deduped[idx].text).length) {
      deduped[idx] = item;
    }
  }

  if (deduped.length === 0) return { bios: [], joinedBio: null };
  const joined = deduped.map((b) => b.text).join(" · ");
  return {
    bios: deduped,
    joinedBio: joined.length > 320 ? `${joined.slice(0, 317)}…` : joined,
  };
};

const avatarFingerprint = (dataUrl: string): string => {
  const len = dataUrl.length;
  return `${len}:${dataUrl.slice(0, 96)}:${dataUrl.slice(Math.max(0, len - 96))}`;
};

const joinPlatformPhotos = (
  rows: IdentityRow[],
  origin: string,
): ProfilePhotoSlide[] => {
  const byPlatform = new Map<Platform, IdentityRow>();
  for (const r of rows) {
    if (!byPlatform.has(r.platform)) byPlatform.set(r.platform, r);
  }

  const slides: ProfilePhotoSlide[] = [];
  const seen = new Set<string>();

  for (const platform of PHOTO_PLATFORM_PRIORITY) {
    const row = byPlatform.get(platform);
    if (!row) continue;
    if (row.avatar_data) {
      const fp = avatarFingerprint(row.avatar_data);
      if (seen.has(fp)) continue;
      seen.add(fp);
      slides.push({
        url: buildAvatarProxyUrl(origin, row.platform, row.handle),
        platform,
      });
    } else if (row.avatar_url && !seen.has(row.avatar_url)) {
      seen.add(row.avatar_url);
      slides.push({ url: row.avatar_url, platform });
    }
  }

  return slides;
};

const joinPlatformHighlights = (rows: IdentityRow[]): ProfileHighlight[] => {
  const byPlatform = new Map<Platform, IdentityRow>();
  for (const r of rows) {
    if (!byPlatform.has(r.platform)) byPlatform.set(r.platform, r);
  }

  const merged: ProfileHighlight[] = [];
  const seen = new Set<string>();

  for (const platform of HIGHLIGHT_PLATFORM_PRIORITY) {
    const row = byPlatform.get(platform);
    const items = parseHighlightsJson(row?.highlights_json);
    for (const item of items) {
      const norm = normalizeComparableText(item.text);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      merged.push({ ...item, platform: item.platform ?? platform });
      if (merged.length >= 4) return merged;
    }
  }
  return merged;
};

const upsertIdentityRow = async (
  db: D1Database,
  params: {
    platform: Platform;
    handle: string;
    publicKey: string;
    source: VerificationSource;
    sourceRef: string | null;
    displayName: string | null;
    bio: string | null;
    avatarUrl: string | null;
    avatarData: string | null;
    highlights: ProfileHighlight[];
    now?: number;
  },
): Promise<IdentityRow> => {
  const now = params.now ?? Date.now();
  const highlightsJson =
    params.highlights.length > 0
      ? JSON.stringify(params.highlights.slice(0, 4))
      : null;

  await db
    .prepare(
      `INSERT INTO identities (
         platform, handle, public_key, algorithm, source, source_ref,
         display_name, bio, avatar_url, avatar_data, highlights_json,
         verified_at, last_checked_at
       ) VALUES (?, ?, ?, 'ed25519', ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, handle) DO UPDATE SET
         public_key = excluded.public_key,
         algorithm = excluded.algorithm,
         source = excluded.source,
         source_ref = COALESCE(excluded.source_ref, identities.source_ref),
         display_name = COALESCE(excluded.display_name, identities.display_name),
         bio = COALESCE(excluded.bio, identities.bio),
         avatar_url = COALESCE(excluded.avatar_url, identities.avatar_url),
         avatar_data = COALESCE(excluded.avatar_data, identities.avatar_data),
         highlights_json = COALESCE(excluded.highlights_json, identities.highlights_json),
         verified_at = CASE
           WHEN identities.public_key != excluded.public_key THEN excluded.verified_at
           ELSE identities.verified_at
         END,
         last_checked_at = excluded.last_checked_at`,
    )
    .bind(
      params.platform,
      params.handle,
      params.publicKey,
      params.source,
      params.sourceRef,
      params.displayName,
      params.bio,
      params.avatarUrl,
      params.avatarData,
      highlightsJson,
      now,
      now,
    )
    .run();

  const saved = await db
    .prepare(`SELECT * FROM identities WHERE platform = ? AND handle = ?`)
    .bind(params.platform, params.handle)
    .first<IdentityRow>();

  return (
    saved ?? {
      platform: params.platform,
      handle: params.handle,
      public_key: params.publicKey,
      algorithm: "ed25519",
      source: params.source,
      source_ref: params.sourceRef,
      display_name: params.displayName,
      bio: params.bio,
      avatar_url: params.avatarUrl,
      avatar_data: params.avatarData,
      highlights_json: highlightsJson,
      verified_at: now,
      last_checked_at: now,
    }
  );
};

export const loadRowsByPublicKey = async (
  db: D1Database,
  publicKey: string,
): Promise<IdentityRow[]> => {
  const res = await db
    .prepare(
      `SELECT * FROM identities WHERE public_key = ? ORDER BY verified_at ASC`,
    )
    .bind(publicKey)
    .all<IdentityRow>();
  return res.results ?? [];
};

export const buildUnifiedKeyResponse = (
  publicKey: string,
  rows: IdentityRow[],
  origin: string,
): UnifiedKeyIdentityResponse => {
  const profiles = rows.map((r) => rowToPublicLinkedProfile(r, origin));
  const { bios, joinedBio } = joinPlatformBios(rows);
  const photos = joinPlatformPhotos(rows, origin);
  const highlights = joinPlatformHighlights(rows);
  const primaryPlatform = rows[0]?.platform ?? null;

  return {
    ok: true,
    found: rows.length > 0,
    publicKey,
    algorithm: "ed25519",
    bioTag: formatBioTag(publicKey),
    displayName: pickBestDisplayName(rows),
    bio: joinedBio,
    bios,
    avatarUrl: photos[0]?.url ?? null,
    photos,
    highlights,
    primaryPlatform,
    profiles,
  };
};

// =============================================================================
// Developer API Key Management
// =============================================================================

export const registerDeveloperApiKey = async (
  db: D1Database,
  params: { email: string; appName?: string | null },
): Promise<
  | {
      ok: true;
      apiKey: string;
      prefix: string;
      email: string;
      appName: string | null;
    }
  | { ok: false; error: string }
> => {
  const emailCheck = validateDeveloperEmail(params.email);
  if (!emailCheck.valid) {
    return { ok: false, error: emailCheck.error };
  }

  const appName = params.appName?.trim().slice(0, 80) || null;
  const { apiKey, prefix, id } = generateApiKey();
  const keyHash = await sha256Hex(apiKey);
  const now = Date.now();

  await db
    .prepare(
      `INSERT INTO api_keys (id, email, app_name, key_prefix, key_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, emailCheck.email, appName, prefix, keyHash, now)
    .run();

  return {
    ok: true,
    apiKey,
    prefix,
    email: emailCheck.email,
    appName,
  };
};

export const authenticateApiKey = async (
  db: D1Database,
  rawKey: string | null | undefined,
): Promise<ApiKeyRow | null> => {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith("na_live_") || trimmed.length < 20) return null;

  const keyHash = await sha256Hex(trimmed);
  const row = await db
    .prepare(`SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL`)
    .bind(keyHash)
    .first<ApiKeyRow>();

  if (!row) return null;

  const now = Date.now();
  await db
    .prepare(
      `UPDATE api_keys SET last_used_at = ?, request_count = request_count + 1 WHERE id = ?`,
    )
    .bind(now, row.id)
    .run();

  return row;
};

// =============================================================================
// Core Profile Verification (User Setup Flow)
// =============================================================================

export type VerifyProfileResult =
  | {
      ok: true;
      identity: PublicIdentityResponse;
      unified: UnifiedKeyIdentityResponse;
    }
  | {
      ok: false;
      error: string;
      reason:
        | "invalid_key"
        | "invalid_handle"
        | "invalid_url"
        | "key_not_found"
        | "private_or_unavailable"
        | "fetch_failed";
    };

export const verifyAndIndexProfile = async (
  db: D1Database,
  params: {
    platform: Platform;
    publicKey: string;
    handle?: string;
    postUrl?: string;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<VerifyProfileResult> => {
  const fetcher = params.fetcher ?? fetch;
  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey || !(await isValidEd25519PublicKey(normalizedKey))) {
    return {
      ok: false,
      reason: "invalid_key",
      error:
        "Invalid Ed25519 public key. Expected a 43-character base64url public key (e.g. noauth:...).",
    };
  }

  const bioTag = formatBioTag(normalizedKey);
  const now = Date.now();

  // Mode A: Public post or comment verification (recommended for FB & LinkedIn, optional for IG & X)
  if (params.postUrl && params.postUrl.trim()) {
    const post = await fetchSocialPost(
      params.platform,
      params.postUrl.trim(),
      fetcher,
      {
        scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
        expectedPublicKey: normalizedKey,
      },
    );
    if (!post.ok) {
      return {
        ok: false,
        reason: post.reason,
        error: post.error,
      };
    }

    if (!textContainsPublicKey(post.text, normalizedKey)) {
      return {
        ok: false,
        reason: "key_not_found",
        error: `We read your ${params.platform} post (${formatHandleDisplay(params.platform, post.authorHandle)}), but couldn't find ${bioTag} in it. Make sure you pasted the exact tag and try again.`,
      };
    }

    // Best-effort profile enrichment so the unified card gets avatar, bio, and highlights
    const meta = await fetchPublicProfileMeta(
      params.platform,
      post.authorHandle,
      fetcher,
      {
        authorName: post.authorName,
        authorAvatarUrl: post.authorAvatarUrl,
        scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
      },
    );

    const avatarData =
      meta.avatarDataUrl ??
      (await downloadProfileAvatarDataUrl(
        post.authorAvatarUrl,
        params.platform,
        fetcher,
      ));

    const highlights = [...meta.highlights];
    if (post.postHighlight) {
      highlights.unshift(post.postHighlight);
    }

    const row = await upsertIdentityRow(db, {
      platform: params.platform,
      handle: post.authorHandle,
      publicKey: normalizedKey,
      source: "post",
      sourceRef: post.postRef,
      displayName: meta.displayName ?? post.authorName,
      bio: stripNoAuthTagFromBio(meta.bio),
      avatarUrl: meta.avatarUrl ?? post.authorAvatarUrl,
      avatarData,
      highlights,
      now,
    });

    const allRows = await loadRowsByPublicKey(db, normalizedKey);
    const linkedProfiles = allRows.map((r) =>
      rowToPublicLinkedProfile(r, params.origin),
    );
    const unified = buildUnifiedKeyResponse(
      normalizedKey,
      allRows,
      params.origin,
    );

    return {
      ok: true,
      identity: {
        ok: true,
        found: true,
        platform: row.platform,
        handle: row.handle,
        display: formatHandleDisplay(row.platform, row.handle),
        url: buildProfileUrl(row.platform, row.handle),
        publicKey: normalizedKey,
        algorithm: "ed25519",
        bioTag,
        source: row.source,
        verifiedAt: row.verified_at,
        checkedAt: row.last_checked_at,
        cached: false,
        profile: {
          displayName: row.display_name,
          bio: row.bio,
          avatarUrl: row.avatar_data
            ? buildAvatarProxyUrl(params.origin, row.platform, row.handle)
            : row.avatar_url,
          highlights: parseHighlightsJson(row.highlights_json),
        },
        linkedProfiles,
      },
      unified,
    };
  }

  // Mode B: Direct bio verification
  if (!params.handle || !params.handle.trim()) {
    return {
      ok: false,
      reason: "invalid_handle",
      error: `Please enter your ${params.platform} profile handle or URL.`,
    };
  }

  const handleCheck = validateHandle(params.platform, params.handle);
  if (!handleCheck.valid) {
    return {
      ok: false,
      reason: "invalid_handle",
      error: handleCheck.error,
    };
  }

  const meta = await fetchPublicProfileMeta(
    params.platform,
    handleCheck.value,
    fetcher,
    { scrapeCreatorsApiKey: params.scrapeCreatorsApiKey },
  );

  const foundInBio =
    textContainsPublicKey(meta.bio, normalizedKey) ||
    textContainsPublicKey(meta.rawProfileText, normalizedKey);

  if (!foundInBio) {
    if (meta.isPrivateProfile || !meta.reachedProfile) {
      return {
        ok: false,
        reason: "private_or_unavailable",
        error:
          params.platform === "facebook" || params.platform === "linkedin"
            ? `Couldn't read ${handleCheck.display}'s public bio (${params.platform} often hides bios from logged-out readers). Switch to "Verify with a public post" below — it takes 10 seconds and you can delete the post right after.`
            : `Couldn't read ${handleCheck.display} right now. Make sure your account is public and try again — or use the public post option below.`,
      };
    }

    return {
      ok: false,
      reason: "key_not_found",
      error: `We reached ${handleCheck.display}, but didn't see ${bioTag} in the bio yet. Save your bio and try again (some platforms take a few seconds to update).`,
    };
  }

  const row = await upsertIdentityRow(db, {
    platform: params.platform,
    handle: handleCheck.value,
    publicKey: normalizedKey,
    source: "bio",
    sourceRef: handleCheck.url,
    displayName: meta.displayName,
    bio: stripNoAuthTagFromBio(meta.bio),
    avatarUrl: meta.avatarUrl,
    avatarData: meta.avatarDataUrl,
    highlights: meta.highlights,
    now,
  });

  const allRows = await loadRowsByPublicKey(db, normalizedKey);
  const linkedProfiles = allRows.map((r) =>
    rowToPublicLinkedProfile(r, params.origin),
  );
  const unified = buildUnifiedKeyResponse(
    normalizedKey,
    allRows,
    params.origin,
  );

  return {
    ok: true,
    identity: {
      ok: true,
      found: true,
      platform: row.platform,
      handle: row.handle,
      display: formatHandleDisplay(row.platform, row.handle),
      url: buildProfileUrl(row.platform, row.handle),
      publicKey: normalizedKey,
      algorithm: "ed25519",
      bioTag,
      source: row.source,
      verifiedAt: row.verified_at,
      checkedAt: row.last_checked_at,
      cached: false,
      profile: {
        displayName: row.display_name,
        bio: row.bio,
        avatarUrl: row.avatar_data
          ? buildAvatarProxyUrl(params.origin, row.platform, row.handle)
          : row.avatar_url,
        highlights: parseHighlightsJson(row.highlights_json),
      },
      linkedProfiles,
    },
    unified,
  };
};

// =============================================================================
// Public Identity Resolution (Developer API & Live Lookup)
// =============================================================================

export type ResolveIdentityResult =
  | PublicIdentityResponse
  | {
      ok: true;
      found: false;
      platform: Platform;
      handle: string;
      display: string;
      url: string;
      publicKey: null;
      reason: "no_public_key_in_bio" | "profile_private_or_unreachable";
    }
  | {
      ok: false;
      error: string;
    };

export const resolveIdentity = async (
  db: D1Database,
  params: {
    platform: Platform;
    rawHandle: string;
    refresh?: boolean;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<ResolveIdentityResult> => {
  const handleCheck = validateHandle(params.platform, params.rawHandle);
  if (!handleCheck.valid) {
    return { ok: false, error: handleCheck.error };
  }

  const now = Date.now();
  const existing = await db
    .prepare(`SELECT * FROM identities WHERE platform = ? AND handle = ?`)
    .bind(params.platform, handleCheck.value)
    .first<IdentityRow>();

  const isFreshCache =
    existing &&
    !params.refresh &&
    (existing.source === "post" || now - existing.last_checked_at < BIO_CACHE_TTL_MS);

  if (isFreshCache && existing) {
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return {
      ok: true,
      found: true,
      platform: existing.platform,
      handle: existing.handle,
      display: formatHandleDisplay(existing.platform, existing.handle),
      url: buildProfileUrl(existing.platform, existing.handle),
      publicKey: existing.public_key,
      algorithm: "ed25519",
      bioTag: formatBioTag(existing.public_key),
      source: existing.source,
      verifiedAt: existing.verified_at,
      checkedAt: existing.last_checked_at,
      cached: true,
      profile: {
        displayName: existing.display_name,
        bio: existing.bio,
        avatarUrl: existing.avatar_data
          ? buildAvatarProxyUrl(params.origin, existing.platform, existing.handle)
          : existing.avatar_url,
        highlights: parseHighlightsJson(existing.highlights_json),
      },
      linkedProfiles: allRows.map((r) =>
        rowToPublicLinkedProfile(r, params.origin),
      ),
    };
  }

  // Live check the public profile bio!
  const fetcher = params.fetcher ?? fetch;
  const meta = await fetchPublicProfileMeta(
    params.platform,
    handleCheck.value,
    fetcher,
    { scrapeCreatorsApiKey: params.scrapeCreatorsApiKey },
  );

  const candidates = [
    ...extractPublicKeysFromText(meta.bio),
    ...extractPublicKeysFromText(meta.rawProfileText),
  ];

  let liveKey: string | null = null;
  for (const candidate of candidates) {
    if (await isValidEd25519PublicKey(candidate)) {
      liveKey = candidate;
      break;
    }
  }

  if (liveKey) {
    const saved = await upsertIdentityRow(db, {
      platform: params.platform,
      handle: handleCheck.value,
      publicKey: liveKey,
      source: "bio",
      sourceRef: handleCheck.url,
      displayName: meta.displayName,
      bio: stripNoAuthTagFromBio(meta.bio),
      avatarUrl: meta.avatarUrl,
      avatarData: meta.avatarDataUrl,
      highlights: meta.highlights,
      now,
    });
    const allRows = await loadRowsByPublicKey(db, saved.public_key);
    return {
      ok: true,
      found: true,
      platform: saved.platform,
      handle: saved.handle,
      display: formatHandleDisplay(saved.platform, saved.handle),
      url: buildProfileUrl(saved.platform, saved.handle),
      publicKey: saved.public_key,
      algorithm: "ed25519",
      bioTag: formatBioTag(saved.public_key),
      source: saved.source,
      verifiedAt: saved.verified_at,
      checkedAt: saved.last_checked_at,
      cached: false,
      profile: {
        displayName: saved.display_name,
        bio: saved.bio,
        avatarUrl: saved.avatar_data
          ? buildAvatarProxyUrl(params.origin, saved.platform, saved.handle)
          : saved.avatar_url,
        highlights: parseHighlightsJson(saved.highlights_json),
      },
      linkedProfiles: allRows.map((r) =>
        rowToPublicLinkedProfile(r, params.origin),
      ),
    };
  }

  // If the user previously verified via bio and removed the tag from a reachable profile, revoke cached bio binding!
  if (existing && existing.source === "bio" && meta.reachedProfile) {
    await db
      .prepare(`DELETE FROM identities WHERE platform = ? AND handle = ?`)
      .bind(params.platform, handleCheck.value)
      .run();
  } else if (existing && existing.source === "post") {
    // Preserve post-attested bindings (e.g. Facebook/LinkedIn private bios)
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return {
      ok: true,
      found: true,
      platform: existing.platform,
      handle: existing.handle,
      display: formatHandleDisplay(existing.platform, existing.handle),
      url: buildProfileUrl(existing.platform, existing.handle),
      publicKey: existing.public_key,
      algorithm: "ed25519",
      bioTag: formatBioTag(existing.public_key),
      source: existing.source,
      verifiedAt: existing.verified_at,
      checkedAt: existing.last_checked_at,
      cached: true,
      profile: {
        displayName: existing.display_name,
        bio: existing.bio,
        avatarUrl: existing.avatar_data
          ? buildAvatarProxyUrl(params.origin, existing.platform, existing.handle)
          : existing.avatar_url,
        highlights: parseHighlightsJson(existing.highlights_json),
      },
      linkedProfiles: allRows.map((r) =>
        rowToPublicLinkedProfile(r, params.origin),
      ),
    };
  }

  return {
    ok: true,
    found: false,
    platform: params.platform,
    handle: handleCheck.value,
    display: handleCheck.display,
    url: handleCheck.url,
    publicKey: null,
    reason: meta.reachedProfile
      ? "no_public_key_in_bio"
      : "profile_private_or_unreachable",
  };
};

// =============================================================================
// Cryptographic Challenge Verification API
// =============================================================================

export const verifyChallengeSignature = async (
  db: D1Database,
  params: {
    message: string;
    signature: string;
    publicKey?: string;
    platform?: Platform;
    handle?: string;
    refresh?: boolean;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<
  | {
      ok: true;
      verified: true;
      publicKey: string;
      bioTag: string;
      identity: PublicIdentityResponse | null;
      unified: UnifiedKeyIdentityResponse;
    }
  | {
      ok: true;
      verified: false;
      reason: string;
    }
  | {
      ok: false;
      error: string;
    }
> => {
  if (!params.message || !params.signature) {
    return { ok: false, error: "Both message and signature are required." };
  }

  let targetKey = params.publicKey
    ? normalizePublicKeyInput(params.publicKey)
    : null;
  let resolvedIdentity: PublicIdentityResponse | null = null;

  if (params.platform && params.handle) {
    const resolved = await resolveIdentity(db, {
      platform: params.platform,
      rawHandle: params.handle,
      refresh: params.refresh,
      origin: params.origin,
      scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
      fetcher: params.fetcher,
    });
    if (!resolved.ok) {
      return { ok: false, error: resolved.error };
    }
    if (!resolved.found) {
      return { ok: true, verified: false, reason: resolved.reason };
    }
    if (targetKey && targetKey !== resolved.publicKey) {
      return {
        ok: true,
        verified: false,
        reason: "public_key_mismatch",
      };
    }
    targetKey = resolved.publicKey;
    resolvedIdentity = resolved;
  }

  if (!targetKey) {
    return {
      ok: false,
      error: "Provide either publicKey or both platform and handle.",
    };
  }

  const validSig = await verifyEd25519Signature({
    publicKey: targetKey,
    message: params.message,
    signature: params.signature,
  });

  if (!validSig) {
    return { ok: true, verified: false, reason: "invalid_signature" };
  }

  const rows = await loadRowsByPublicKey(db, targetKey);
  const unified = buildUnifiedKeyResponse(targetKey, rows, params.origin);

  return {
    ok: true,
    verified: true,
    publicKey: targetKey,
    bioTag: formatBioTag(targetKey),
    identity: resolvedIdentity,
    unified,
  };
};

export const unlinkSignedIdentity = async (
  db: D1Database,
  params: {
    platform: Platform;
    handle: string;
    publicKey: string;
    timestamp: number;
    signature: string;
  },
): Promise<{ ok: true; removed: boolean } | { ok: false; error: string }> => {
  const handleCheck = validateHandle(params.platform, params.handle);
  if (!handleCheck.valid) return { ok: false, error: handleCheck.error };

  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) return { ok: false, error: "Invalid public key." };

  const now = Date.now();
  if (
    !Number.isFinite(params.timestamp) ||
    Math.abs(now - params.timestamp) > UNLINK_MAX_SKEW_MS
  ) {
    return { ok: false, error: "Unlink request timestamp expired." };
  }

  const message = `noauth:unlink:${params.platform}:${handleCheck.value}:${params.timestamp}`;
  const valid = await verifyEd25519Signature({
    publicKey: normalizedKey,
    message,
    signature: params.signature,
  });

  if (!valid) {
    return { ok: false, error: "Invalid signature for unlink request." };
  }

  const res = await db
    .prepare(
      `DELETE FROM identities WHERE platform = ? AND handle = ? AND public_key = ?`,
    )
    .bind(params.platform, handleCheck.value, normalizedKey)
    .run();

  return { ok: true, removed: (res.meta?.changes ?? 0) > 0 };
};

export const getAvatarBytes = async (
  db: D1Database,
  platform: Platform,
  rawHandle: string,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string } | null> => {
  const handleCheck = validateHandle(platform, rawHandle);
  if (!handleCheck.valid) return null;

  const row = await db
    .prepare(
      `SELECT avatar_data FROM identities WHERE platform = ? AND handle = ?`,
    )
    .bind(platform, handleCheck.value)
    .first<{ avatar_data: string | null }>();

  const dataUrl = row?.avatar_data;
  if (!dataUrl || !dataUrl.startsWith("data:")) return null;

  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (!match) return null;

  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, contentType: match[1] };
  } catch {
    return null;
  }
};
