import {
  extractBioKeysFromText,
  formatBioTag,
  generateApiKey,
  isValidEd25519PublicKey,
  normalizePublicKeyInput,
  sha256Hex,
  stripNoAuthTagFromBio,
  textContainsPublicKey,
  verifyFullPublicKeyMatchesKeyId,
  verifyNoAuthSignature,
} from "./crypto";
import {
  downloadProfileAvatarDataUrl,
  fetchPublicProfileMeta,
  fetchSocialPost,
} from "./socialFetcher";
import {
  base32Decode,
  decryptVaultSecret,
  encryptVaultSecret,
  verifyTotpCode,
} from "./totp";
import {
  buildProfileUrl,
  formatHandleDisplay,
  validateDeveloperEmail,
  validateHandle,
} from "./validators";
import type {
  ApiKeyRow,
  AuthenticatorVaultRow,
  IdentityRow,
  KeyAlgorithm,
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
const SIGNED_ACTION_MAX_SKEW_MS = 5 * 60 * 1000; // 5 minutes
const TOTP_MAX_FAILED_ATTEMPTS = 5;
const TOTP_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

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

const normalizeAlgorithm = (raw: string | null | undefined): KeyAlgorithm =>
  raw === "ed25519" ? "ed25519" : "ml-dsa-65+ed25519";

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
    let score =
      words.length >= 2 && words.length <= 4 ? 50 : words.length === 1 ? 20 : 10;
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
    algorithm: KeyAlgorithm;
    fullPublicKey: string | null;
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
         platform, handle, public_key, algorithm, full_public_key, source, source_ref,
         display_name, bio, avatar_url, avatar_data, highlights_json,
         verified_at, last_checked_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(platform, handle) DO UPDATE SET
         public_key = excluded.public_key,
         algorithm = excluded.algorithm,
         full_public_key = COALESCE(excluded.full_public_key, identities.full_public_key),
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
      params.algorithm,
      params.fullPublicKey,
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
      algorithm: params.algorithm,
      full_public_key: params.fullPublicKey,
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

export const loadVaultByPublicKey = async (
  db: D1Database,
  publicKey: string,
): Promise<AuthenticatorVaultRow | null> =>
  db
    .prepare(`SELECT * FROM authenticator_vaults WHERE public_key = ?`)
    .bind(publicKey)
    .first<AuthenticatorVaultRow>();

export const buildUnifiedKeyResponse = (
  publicKey: string,
  rows: IdentityRow[],
  origin: string,
  vault?: AuthenticatorVaultRow | null,
): UnifiedKeyIdentityResponse => {
  const profiles = rows.map((r) => rowToPublicLinkedProfile(r, origin));
  const { bios, joinedBio } = joinPlatformBios(rows);
  const photos = joinPlatformPhotos(rows, origin);
  const highlights = joinPlatformHighlights(rows);
  const primaryPlatform = rows[0]?.platform ?? null;

  const fullPublicKey =
    rows.find((r) => r.full_public_key)?.full_public_key ??
    vault?.full_public_key ??
    null;
  const algorithm: KeyAlgorithm =
    rows.length > 0
      ? normalizeAlgorithm(rows[0].algorithm)
      : vault
        ? normalizeAlgorithm(vault.algorithm)
        : "ml-dsa-65+ed25519";

  return {
    ok: true,
    found: rows.length > 0,
    publicKey,
    fullPublicKey,
    algorithm,
    postQuantum: algorithm === "ml-dsa-65+ed25519",
    bioTag: formatBioTag(publicKey, algorithm),
    hasAuthenticator: Boolean(vault),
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
// Core Profile Verification (User Setup Flow — Post-Quantum Hybrid + Legacy)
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
    fullPublicKey?: string | null;
    handle?: string;
    postUrl?: string;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<VerifyProfileResult> => {
  const fetcher = params.fetcher ?? fetch;
  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) {
    return {
      ok: false,
      reason: "invalid_key",
      error:
        "Invalid public key identifier. Expected a 43-character base64url key (e.g. noauth:pq1:...).",
    };
  }

  let algorithm: KeyAlgorithm = "ed25519";
  let validatedFullPublicKey: string | null = null;

  if (params.fullPublicKey && params.fullPublicKey.trim()) {
    const parsedHybrid = await verifyFullPublicKeyMatchesKeyId(
      normalizedKey,
      params.fullPublicKey.trim(),
    );
    if (!parsedHybrid) {
      return {
        ok: false,
        reason: "invalid_key",
        error:
          "Post-quantum hybrid public key does not match the provided key fingerprint.",
      };
    }
    algorithm = "ml-dsa-65+ed25519";
    validatedFullPublicKey = parsedHybrid.encoded;
  } else {
    // Check if an existing row or vault already holds the PQ hybrid public key
    const existingRows = await loadRowsByPublicKey(db, normalizedKey);
    const existingFull =
      existingRows.find((r) => r.full_public_key)?.full_public_key ??
      (await loadVaultByPublicKey(db, normalizedKey))?.full_public_key ??
      null;
    if (existingFull) {
      algorithm = "ml-dsa-65+ed25519";
      validatedFullPublicKey = existingFull;
    } else if (!(await isValidEd25519PublicKey(normalizedKey))) {
      return {
        ok: false,
        reason: "invalid_key",
        error:
          "For post-quantum keys (noauth:pq1:...), include fullPublicKey when verifying.",
      };
    }
  }

  const bioTag = formatBioTag(normalizedKey, algorithm);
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
      algorithm,
      fullPublicKey: validatedFullPublicKey,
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
    const vault = await loadVaultByPublicKey(db, normalizedKey);
    const linkedProfiles = allRows.map((r) =>
      rowToPublicLinkedProfile(r, params.origin),
    );
    const unified = buildUnifiedKeyResponse(
      normalizedKey,
      allRows,
      params.origin,
      vault,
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
        fullPublicKey: row.full_public_key,
        algorithm,
        postQuantum: algorithm === "ml-dsa-65+ed25519",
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
    algorithm,
    fullPublicKey: validatedFullPublicKey,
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
  const vault = await loadVaultByPublicKey(db, normalizedKey);
  const linkedProfiles = allRows.map((r) =>
    rowToPublicLinkedProfile(r, params.origin),
  );
  const unified = buildUnifiedKeyResponse(
    normalizedKey,
    allRows,
    params.origin,
    vault,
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
      fullPublicKey: row.full_public_key,
      algorithm,
      postQuantum: algorithm === "ml-dsa-65+ed25519",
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

const identityRowToResponse = (
  row: IdentityRow,
  allRows: IdentityRow[],
  origin: string,
  cached: boolean,
): PublicIdentityResponse => {
  const algorithm = normalizeAlgorithm(row.algorithm);
  const fullPublicKey =
    row.full_public_key ??
    allRows.find((r) => r.full_public_key)?.full_public_key ??
    null;

  return {
    ok: true,
    found: true,
    platform: row.platform,
    handle: row.handle,
    display: formatHandleDisplay(row.platform, row.handle),
    url: buildProfileUrl(row.platform, row.handle),
    publicKey: row.public_key,
    fullPublicKey,
    algorithm,
    postQuantum: algorithm === "ml-dsa-65+ed25519",
    bioTag: formatBioTag(row.public_key, algorithm),
    source: row.source,
    verifiedAt: row.verified_at,
    checkedAt: row.last_checked_at,
    cached,
    profile: {
      displayName: row.display_name,
      bio: row.bio,
      avatarUrl: row.avatar_data
        ? buildAvatarProxyUrl(origin, row.platform, row.handle)
        : row.avatar_url,
      highlights: parseHighlightsJson(row.highlights_json),
    },
    linkedProfiles: allRows.map((r) => rowToPublicLinkedProfile(r, origin)),
  };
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
    (existing.source === "post" ||
      now - existing.last_checked_at < BIO_CACHE_TTL_MS);

  if (isFreshCache && existing) {
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return identityRowToResponse(existing, allRows, params.origin, true);
  }

  const fetcher = params.fetcher ?? fetch;
  const meta = await fetchPublicProfileMeta(
    params.platform,
    handleCheck.value,
    fetcher,
    { scrapeCreatorsApiKey: params.scrapeCreatorsApiKey },
  );

  const candidates = [
    ...extractBioKeysFromText(meta.bio),
    ...extractBioKeysFromText(meta.rawProfileText),
  ];

  let liveMatch: { publicKey: string; algorithm: KeyAlgorithm } | null = null;
  for (const cand of candidates) {
    if (cand.algorithm === "ml-dsa-65+ed25519") {
      liveMatch = cand;
      break;
    }
    if (await isValidEd25519PublicKey(cand.publicKey)) {
      liveMatch = cand;
      break;
    }
  }

  if (liveMatch) {
    // Preserve full_public_key if already indexed for this keyId
    const priorRows = await loadRowsByPublicKey(db, liveMatch.publicKey);
    const knownFullKey =
      priorRows.find((r) => r.full_public_key)?.full_public_key ??
      (await loadVaultByPublicKey(db, liveMatch.publicKey))?.full_public_key ??
      null;

    const saved = await upsertIdentityRow(db, {
      platform: params.platform,
      handle: handleCheck.value,
      publicKey: liveMatch.publicKey,
      algorithm: liveMatch.algorithm,
      fullPublicKey: knownFullKey,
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
    return identityRowToResponse(saved, allRows, params.origin, false);
  }

  if (existing && existing.source === "bio" && meta.reachedProfile) {
    await db
      .prepare(`DELETE FROM identities WHERE platform = ? AND handle = ?`)
      .bind(params.platform, handleCheck.value)
      .run();
  } else if (existing && existing.source === "post") {
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return identityRowToResponse(existing, allRows, params.origin, true);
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
// Cryptographic Challenge Verification API (Post-Quantum Hybrid + Legacy)
// =============================================================================

export const verifyChallengeSignature = async (
  db: D1Database,
  params: {
    message: string;
    signature: string;
    publicKey?: string;
    fullPublicKey?: string;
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
      algorithm: KeyAlgorithm;
      postQuantum: boolean;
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

  const rows = await loadRowsByPublicKey(db, targetKey);
  const vault = await loadVaultByPublicKey(db, targetKey);
  const storedFullKey =
    resolvedIdentity?.fullPublicKey ??
    rows.find((r) => r.full_public_key)?.full_public_key ??
    vault?.full_public_key ??
    null;

  const isHybridSig = params.signature.trim().startsWith("pq1:");
  const algorithm: KeyAlgorithm =
    resolvedIdentity?.algorithm ??
    (rows[0] ? normalizeAlgorithm(rows[0].algorithm) : undefined) ??
    (isHybridSig || params.fullPublicKey ? "ml-dsa-65+ed25519" : "ed25519");

  const effectiveFullKey = params.fullPublicKey?.trim() || storedFullKey;

  const validSig = await verifyNoAuthSignature({
    publicKey: targetKey,
    algorithm,
    fullPublicKey: effectiveFullKey,
    message: params.message,
    signature: params.signature,
  });

  if (!validSig) {
    return { ok: true, verified: false, reason: "invalid_signature" };
  }

  const unified = buildUnifiedKeyResponse(targetKey, rows, params.origin, vault);

  return {
    ok: true,
    verified: true,
    publicKey: targetKey,
    algorithm,
    postQuantum: algorithm === "ml-dsa-65+ed25519",
    bioTag: formatBioTag(targetKey, algorithm),
    identity: resolvedIdentity,
    unified,
  };
};

// =============================================================================
// Authenticator App (TOTP QR) Enrollment & Cross-Device PQ Key Unlock
// =============================================================================

export const enrollAuthenticatorVault = async (
  db: D1Database,
  params: {
    publicKey: string;
    fullPublicKey: string;
    secretBackup: string;
    totpSecretBase32: string;
    code: string;
    timestamp: number;
    signature: string;
    vaultEncryptionKey: string;
  },
): Promise<{ ok: true; paired: true } | { ok: false; error: string }> => {
  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) {
    return { ok: false, error: "Invalid public key." };
  }

  const parsedHybrid = await verifyFullPublicKeyMatchesKeyId(
    normalizedKey,
    params.fullPublicKey,
  );
  if (!parsedHybrid) {
    return {
      ok: false,
      error: "Full post-quantum public key does not match key fingerprint.",
    };
  }

  const now = Date.now();
  if (
    !Number.isFinite(params.timestamp) ||
    Math.abs(now - params.timestamp) > SIGNED_ACTION_MAX_SKEW_MS
  ) {
    return { ok: false, error: "Enrollment timestamp expired." };
  }

  const message = `noauth:totp:enroll:${normalizedKey}:${params.timestamp}`;
  const sigOk = await verifyNoAuthSignature({
    publicKey: normalizedKey,
    algorithm: "ml-dsa-65+ed25519",
    fullPublicKey: parsedHybrid.encoded,
    message,
    signature: params.signature,
  });
  if (!sigOk) {
    return {
      ok: false,
      error: "Invalid post-quantum signature for Authenticator pairing.",
    };
  }

  if (!base32Decode(params.totpSecretBase32)) {
    return { ok: false, error: "Invalid Authenticator Base32 secret." };
  }

  const totpCheck = await verifyTotpCode({
    secretBase32: params.totpSecretBase32,
    code: params.code,
    nowMs: now,
  });
  if (!totpCheck.valid) {
    return {
      ok: false,
      error:
        "That 6-digit code didn't match. Make sure you scanned the QR code above and enter the current 6 digits.",
    };
  }

  if (
    !params.secretBackup.trim().startsWith("noauth_pq_sk:") ||
    params.secretBackup.length > 512
  ) {
    return { ok: false, error: "Invalid post-quantum secret backup payload." };
  }

  const totpSecretEnc = await encryptVaultSecret(
    params.totpSecretBase32.trim().toUpperCase(),
    params.vaultEncryptionKey,
    `totp:${normalizedKey}`,
  );
  const secretBackupEnc = await encryptVaultSecret(
    params.secretBackup.trim(),
    params.vaultEncryptionKey,
    `backup:${normalizedKey}`,
  );

  await db
    .prepare(
      `INSERT INTO authenticator_vaults (
         public_key, algorithm, full_public_key, totp_secret_enc, secret_backup_enc,
         last_used_step, failed_attempts, locked_until, created_at, updated_at
       ) VALUES (?, 'ml-dsa-65+ed25519', ?, ?, ?, ?, 0, NULL, ?, ?)
       ON CONFLICT(public_key) DO UPDATE SET
         algorithm = 'ml-dsa-65+ed25519',
         full_public_key = excluded.full_public_key,
         totp_secret_enc = excluded.totp_secret_enc,
         secret_backup_enc = excluded.secret_backup_enc,
         last_used_step = excluded.last_used_step,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = excluded.updated_at`,
    )
    .bind(
      normalizedKey,
      parsedHybrid.encoded,
      totpSecretEnc,
      secretBackupEnc,
      totpCheck.step,
      now,
      now,
    )
    .run();

  return { ok: true, paired: true };
};

export const unlockWithAuthenticatorVault = async (
  db: D1Database,
  params: {
    platform?: Platform;
    handle?: string;
    publicKey?: string;
    code: string;
    origin: string;
    vaultEncryptionKey: string;
  },
): Promise<
  | {
      ok: true;
      publicKey: string;
      secretBackup: string;
      unified: UnifiedKeyIdentityResponse;
    }
  | { ok: false; error: string; status: 400 | 401 | 404 | 429 }
> => {
  let targetKey = params.publicKey
    ? normalizePublicKeyInput(params.publicKey)
    : null;

  if (!targetKey && params.platform && params.handle) {
    const handleCheck = validateHandle(params.platform, params.handle);
    if (!handleCheck.valid) {
      return { ok: false, error: handleCheck.error, status: 400 };
    }
    const row = await db
      .prepare(`SELECT public_key FROM identities WHERE platform = ? AND handle = ?`)
      .bind(params.platform, handleCheck.value)
      .first<{ public_key: string }>();
    if (!row) {
      return {
        ok: false,
        error: `No verified NoAuth identity found for ${handleCheck.display}.`,
        status: 404,
      };
    }
    targetKey = row.public_key;
  }

  if (!targetKey) {
    return {
      ok: false,
      error: "Provide your social platform + handle (or your NoAuth key ID).",
      status: 400,
    };
  }

  const vault = await loadVaultByPublicKey(db, targetKey);
  if (!vault) {
    return {
      ok: false,
      error:
        "No Authenticator app is paired with this NoAuth identity yet. Pair one from your original device first.",
      status: 404,
    };
  }

  const now = Date.now();
  if (vault.locked_until && now < vault.locked_until) {
    const minsLeft = Math.max(1, Math.ceil((vault.locked_until - now) / 60000));
    return {
      ok: false,
      error: `Too many failed Authenticator attempts. Try again in ${minsLeft} minute${minsLeft === 1 ? "" : "s"}.`,
      status: 429,
    };
  }

  const totpSecret = await decryptVaultSecret(
    vault.totp_secret_enc,
    params.vaultEncryptionKey,
    `totp:${targetKey}`,
  );
  if (!totpSecret) {
    return {
      ok: false,
      error: "Could not decrypt Authenticator vault.",
      status: 401,
    };
  }

  const totpCheck = await verifyTotpCode({
    secretBase32: totpSecret,
    code: params.code,
    nowMs: now,
    lastUsedStep: vault.last_used_step,
  });

  if (!totpCheck.valid) {
    const nextFailed = vault.failed_attempts + 1;
    const lockedUntil =
      nextFailed >= TOTP_MAX_FAILED_ATTEMPTS ? now + TOTP_LOCKOUT_MS : null;
    await db
      .prepare(
        `UPDATE authenticator_vaults
         SET failed_attempts = ?, locked_until = ?, updated_at = ?
         WHERE public_key = ?`,
      )
      .bind(nextFailed, lockedUntil, now, targetKey)
      .run();

    return {
      ok: false,
      error: lockedUntil
        ? "Too many invalid codes — Authenticator unlock is paused for 15 minutes."
        : "Invalid or already-used 6-digit Authenticator code. Wait for the next code and try again.",
      status: lockedUntil ? 429 : 401,
    };
  }

  const secretBackup = await decryptVaultSecret(
    vault.secret_backup_enc,
    params.vaultEncryptionKey,
    `backup:${targetKey}`,
  );
  if (!secretBackup) {
    return {
      ok: false,
      error: "Could not unlock post-quantum key backup.",
      status: 401,
    };
  }

  await db
    .prepare(
      `UPDATE authenticator_vaults
       SET last_used_step = ?, failed_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE public_key = ?`,
    )
    .bind(totpCheck.step, now, targetKey)
    .run();

  const rows = await loadRowsByPublicKey(db, targetKey);
  const unified = buildUnifiedKeyResponse(targetKey, rows, params.origin, vault);

  return {
    ok: true,
    publicKey: targetKey,
    secretBackup,
    unified,
  };
};

// =============================================================================
// Signed Unlink & Avatar Retrieval
// =============================================================================

export const unlinkSignedIdentity = async (
  db: D1Database,
  params: {
    platform: Platform;
    handle: string;
    publicKey: string;
    fullPublicKey?: string;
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
    Math.abs(now - params.timestamp) > SIGNED_ACTION_MAX_SKEW_MS
  ) {
    return { ok: false, error: "Unlink request timestamp expired." };
  }

  const existing = await db
    .prepare(`SELECT * FROM identities WHERE platform = ? AND handle = ?`)
    .bind(params.platform, handleCheck.value)
    .first<IdentityRow>();
  if (!existing || existing.public_key !== normalizedKey) {
    return { ok: true, removed: false };
  }

  const algorithm = normalizeAlgorithm(existing.algorithm);
  const message = `noauth:unlink:${params.platform}:${handleCheck.value}:${params.timestamp}`;
  const valid = await verifyNoAuthSignature({
    publicKey: normalizedKey,
    algorithm,
    fullPublicKey: params.fullPublicKey ?? existing.full_public_key,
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
