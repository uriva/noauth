import {
  base64UrlEncode,
  extractBioKeysFromText,
  formatBioTag,
  generateApiKey,
  isValidEd25519PublicKey,
  normalizePublicKeyInput,
  sha256Hex,
  textContainsPublicKey,
  verifyFullPublicKeyMatchesKeyId,
  verifyNoAuthSignature,
} from "./crypto";
import { fetchPublicProfileMeta, fetchSocialPost } from "./socialFetcher";
import {
  base32Decode,
  decryptVaultSecret,
  encryptVaultSecret,
  verifyTotpCode,
} from "./totp";
import {
  buildProfileUrl,
  formatHandleDisplay,
  isLikelyPostUrl,
  validateDeveloperEmail,
  validateHandle,
} from "./validators";
import type {
  ApiKeyRow,
  AuthenticatorVaultRow,
  ChatVerificationRow,
  IdentityRow,
  KeyAlgorithm,
  Platform,
  PublicChatVerification,
  PublicIdentityResponse,
  PublicLinkedProfile,
  UnifiedKeyIdentityResponse,
  VerificationSource,
} from "../types";

const BIO_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const SIGNED_ACTION_MAX_SKEW_MS = 5 * 60 * 1000; // 5 minutes
const TOTP_MAX_FAILED_ATTEMPTS = 5;
const TOTP_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const CHAT_REQUEST_TTL_MS = 30 * 60 * 1000; // 30 minutes
const CHAT_PROOF_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const normalizeAlgorithm = (raw: string | null | undefined): KeyAlgorithm =>
  raw === "ed25519" ? "ed25519" : "ml-dsa-65+ed25519";

const rowToPublicLinkedProfile = (row: IdentityRow): PublicLinkedProfile => ({
  platform: row.platform,
  handle: row.handle,
  display: formatHandleDisplay(row.platform, row.handle),
  url: buildProfileUrl(row.platform, row.handle),
  source: row.source,
  verifiedAt: row.verified_at,
  lastCheckedAt: row.last_checked_at,
});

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
    now?: number;
  },
): Promise<IdentityRow> => {
  const now = params.now ?? Date.now();

  await db
    .prepare(
      `INSERT INTO identities (
         platform, handle, public_key, algorithm, full_public_key, source, source_ref,
         display_name, bio, avatar_url, avatar_data, highlights_json,
         verified_at, last_checked_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?)
       ON CONFLICT(platform, handle) DO UPDATE SET
         public_key = excluded.public_key,
         algorithm = excluded.algorithm,
         full_public_key = COALESCE(excluded.full_public_key, identities.full_public_key),
         source = excluded.source,
         source_ref = COALESCE(excluded.source_ref, identities.source_ref),
         display_name = NULL,
         bio = NULL,
         avatar_url = NULL,
         avatar_data = NULL,
         highlights_json = NULL,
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
  _origin?: string,
  vault?: AuthenticatorVaultRow | null,
): UnifiedKeyIdentityResponse => {
  const profiles = rows.map(rowToPublicLinkedProfile);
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
    authenticated: rows.length > 0,
    publicKey,
    fullPublicKey,
    algorithm,
    postQuantum: algorithm === "ml-dsa-65+ed25519",
    bioTag: formatBioTag(publicKey, algorithm),
    hasAuthenticator: Boolean(vault),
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
    proxyFetcher?: typeof fetch;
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

  // Smart auto-routing: users can paste a username/profile URL OR a post link in either mode.
  const rawPostInput = params.postUrl?.trim() ?? "";
  const rawHandleInput = params.handle?.trim() ?? "";
  let effectivePostUrl = rawPostInput;
  let effectiveHandle = rawHandleInput;

  if (effectivePostUrl && !isLikelyPostUrl(params.platform, effectivePostUrl)) {
    const asHandle = validateHandle(params.platform, effectivePostUrl);
    if (asHandle.valid) {
      effectiveHandle = effectivePostUrl;
      effectivePostUrl = "";
    }
  } else if (
    !effectivePostUrl &&
    effectiveHandle &&
    isLikelyPostUrl(params.platform, effectiveHandle)
  ) {
    effectivePostUrl = effectiveHandle;
    effectiveHandle = "";
  }

  // Mode A: Public post or comment verification (recommended for FB & LinkedIn, optional for IG & X)
  if (effectivePostUrl) {
    const post = await fetchSocialPost(
      params.platform,
      effectivePostUrl,
      fetcher,
      {
        scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
        proxyFetcher: params.proxyFetcher,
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

    const row = await upsertIdentityRow(db, {
      platform: params.platform,
      handle: post.authorHandle,
      publicKey: normalizedKey,
      algorithm,
      fullPublicKey: validatedFullPublicKey,
      source: "post",
      sourceRef: post.postRef,
      now,
    });

    const allRows = await loadRowsByPublicKey(db, normalizedKey);
    const vault = await loadVaultByPublicKey(db, normalizedKey);
    const linkedProfiles = allRows.map(rowToPublicLinkedProfile);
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
        authenticated: true,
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
        linkedProfiles,
      },
      unified,
    };
  }

  // Mode B: Direct bio / username verification (also checks author-owned recent public posts on LinkedIn & Facebook)
  if (!effectiveHandle) {
    return {
      ok: false,
      reason: "invalid_handle",
      error: `Please enter your ${params.platform} username or profile link.`,
    };
  }

  const handleCheck = validateHandle(params.platform, effectiveHandle);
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
    {
      scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
      proxyFetcher: params.proxyFetcher,
      expectedPublicKey: normalizedKey,
    },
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
            ? `Couldn't read ${handleCheck.display}'s public bio (${params.platform === "facebook" ? "Facebook hides personal profile bios from logged-out readers" : "LinkedIn often hides bios from logged-out readers"}). Switch to the "Public post" tab above — it takes 10 seconds and you can delete the post right after.`
            : `Couldn't read ${handleCheck.display} right now. Make sure your account is public and try again — or switch to the "Public post" tab above.`,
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
    now,
  });

  const allRows = await loadRowsByPublicKey(db, normalizedKey);
  const vault = await loadVaultByPublicKey(db, normalizedKey);
  const linkedProfiles = allRows.map(rowToPublicLinkedProfile);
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
      authenticated: true,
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
      authenticated: false;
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
    authenticated: true,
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
    linkedProfiles: allRows.map(rowToPublicLinkedProfile),
  };
};

export const resolveIdentity = async (
  db: D1Database,
  params: {
    platform: Platform;
    rawHandle: string;
    refresh?: boolean;
    // When set, a cached DB binding for this exact key is trusted without a
    // live bio re-scrape. Used by chat proof flows, which verify a fresh
    // signature from that key anyway; public lookups keep the short TTL.
    preferCachedKey?: string;
    origin: string;
    scrapeCreatorsApiKey?: string;
    proxyFetcher?: typeof fetch;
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
      now - existing.last_checked_at < BIO_CACHE_TTL_MS ||
      (params.preferCachedKey !== undefined &&
        existing.public_key === params.preferCachedKey));

  if (isFreshCache && existing) {
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return identityRowToResponse(existing, allRows, true);
  }

  const fetcher = params.fetcher ?? fetch;
  const meta = await fetchPublicProfileMeta(
    params.platform,
    handleCheck.value,
    fetcher,
    {
      scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
      proxyFetcher: params.proxyFetcher,
    },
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
      now,
    });
    const allRows = await loadRowsByPublicKey(db, saved.public_key);
    return identityRowToResponse(saved, allRows, false);
  }

  if (existing && existing.source === "bio" && meta.reachedProfile) {
    await db
      .prepare(`DELETE FROM identities WHERE platform = ? AND handle = ?`)
      .bind(params.platform, handleCheck.value)
      .run();
  } else if (existing && existing.source === "post") {
    const allRows = await loadRowsByPublicKey(db, existing.public_key);
    return identityRowToResponse(existing, allRows, true);
  }

  return {
    ok: true,
    found: false,
    authenticated: false,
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
    proxyFetcher?: typeof fetch;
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
      proxyFetcher: params.proxyFetcher,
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

// =============================================================================
// Peer-to-Peer Chat Identity Verification (WhatsApp / DM Anti-Impersonation)
// =============================================================================

const generateChatVerificationId = (): string => {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
};

// Uniform 6-digit spoken code (000000–999999) for live voice/video calls.
const generateShortCode = (): string => {
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return String(buf[0] % 1_000_000).padStart(6, "0");
    }
  }
};

export const normalizeShortCode = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const cleaned = raw.replace(/[\s-]+/g, "").trim();
  return /^\d{6}$/.test(cleaned) ? cleaned : null;
};

export const sanitizeChatContext = (
  raw: string | null | undefined,
): string | null => {
  if (!raw) return null;
  const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 120);
  return cleaned || null;
};

export const buildChatRequestChallenge = (params: {
  id: string;
  platform: Platform | null;
  handle: string | null;
  expectedPublicKey?: string | null;
  context: string | null;
  issuedAt: number;
}): string => {
  const lines = ["NoAuth chat verification", `id: ${params.id}`];
  if (params.platform && params.handle) {
    lines.push(`profile: ${params.platform}:${params.handle}`);
  } else if (params.expectedPublicKey) {
    lines.push(`key: ${params.expectedPublicKey}`);
  } else {
    lines.push("profile: any");
  }
  if (params.context) {
    lines.push(`requester: ${params.context}`);
  }
  lines.push(`issuedAt: ${new Date(params.issuedAt).toISOString()}`);
  return lines.join("\n");
};

export const buildChatProofChallenge = (params: {
  platform: Platform;
  handle: string;
  context: string | null;
  timestamp: number;
}): string => {
  const lines = [
    "NoAuth identity proof",
    `profile: ${params.platform}:${params.handle}`,
  ];
  if (params.context) {
    lines.push(`note: ${params.context}`);
  }
  lines.push(`timestamp: ${params.timestamp}`);
  return lines.join("\n");
};

const parseVerifiedProfilesJson = (
  raw: string | null | undefined,
): PublicLinkedProfile[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PublicLinkedProfile[]) : [];
  } catch {
    return [];
  }
};

const lookupExpectedProfileHints = async (
  db: D1Database,
  platform: Platform | null,
  handle: string | null,
  expectedPublicKey?: string | null,
): Promise<{ alreadyOnNoAuth: boolean; hasAuthenticator: boolean }> => {
  if (platform && handle) {
    const existing = await db
      .prepare(`SELECT * FROM identities WHERE platform = ? AND handle = ?`)
      .bind(platform, handle)
      .first<IdentityRow>();
    if (!existing) {
      return { alreadyOnNoAuth: false, hasAuthenticator: false };
    }
    const vault = await loadVaultByPublicKey(db, existing.public_key);
    return { alreadyOnNoAuth: true, hasAuthenticator: Boolean(vault) };
  }
  if (expectedPublicKey) {
    const [vault, rows] = await Promise.all([
      loadVaultByPublicKey(db, expectedPublicKey),
      loadRowsByPublicKey(db, expectedPublicKey),
    ]);
    return {
      alreadyOnNoAuth: Boolean(vault) || rows.length > 0,
      hasAuthenticator: Boolean(vault),
    };
  }
  return { alreadyOnNoAuth: false, hasAuthenticator: false };
};

const chatRowToPublic = (
  row: ChatVerificationRow,
  origin: string,
  hints: { alreadyOnNoAuth: boolean; hasAuthenticator: boolean },
  now: number,
): PublicChatVerification => {
  const isExpiredRequest =
    row.mode === "request" && row.status === "pending" && now > row.expires_at;
  const effectiveStatus = isExpiredRequest ? "expired" : row.status;
  const verifiedAlgorithm = row.verified_algorithm
    ? normalizeAlgorithm(row.verified_algorithm)
    : null;
  // Privacy: a public proof/check page may only ever expose the single
  // profile that was actually proven, never the owner's other linked
  // profiles. Filter here so even rows stored before this fix are safe.
  const allVerifiedProfiles = parseVerifiedProfilesJson(
    row.verified_profiles_json,
  );
  const verifiedProfiles =
    row.verified_platform && row.verified_handle
      ? allVerifiedProfiles.filter(
          (p) =>
            p.platform === row.verified_platform &&
            p.handle.toLowerCase() === row.verified_handle?.toLowerCase(),
        )
      : [];

  return {
    id: row.id,
    mode: row.mode,
    status: effectiveStatus,
    shareUrl: `${origin}/v/${row.id}`,
    shortCode: effectiveStatus === "pending" ? (row.short_code ?? null) : null,
    expectedPlatform: row.expected_platform,
    expectedHandle: row.expected_handle,
    expectedDisplay:
      row.expected_platform && row.expected_handle
        ? formatHandleDisplay(row.expected_platform, row.expected_handle)
        : null,
    expectedUrl:
      row.expected_platform && row.expected_handle
        ? buildProfileUrl(row.expected_platform, row.expected_handle)
        : null,
    expectedPublicKey: row.expected_public_key ?? null,
    context: row.context,
    challenge: row.challenge,
    profileAlreadyOnNoAuth: hints.alreadyOnNoAuth,
    profileHasAuthenticator: hints.hasAuthenticator,
    verifiedPublicKey: row.verified_public_key,
    verifiedAlgorithm,
    postQuantum: verifiedAlgorithm === "ml-dsa-65+ed25519",
    verifiedPlatform: row.verified_platform,
    verifiedHandle: row.verified_handle,
    verifiedDisplay:
      row.verified_platform && row.verified_handle
        ? formatHandleDisplay(row.verified_platform, row.verified_handle)
        : null,
    verifiedUrl:
      row.verified_platform && row.verified_handle
        ? buildProfileUrl(row.verified_platform, row.verified_handle)
        : null,
    verifiedProfiles,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    verifiedAt: row.verified_at,
    isStaleProof: row.mode === "proof" && now > row.expires_at,
  };
};

const allocateUniqueShortCode = async (
  db: D1Database,
  now: number,
): Promise<string> => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateShortCode();
    const existing = await db
      .prepare(
        `SELECT id FROM chat_verifications
         WHERE short_code = ? AND mode = 'request' AND status = 'pending' AND expires_at > ?
         LIMIT 1`,
      )
      .bind(candidate, now)
      .first<{ id: string }>();
    if (!existing) return candidate;
  }
  return generateShortCode();
};

export const createChatVerificationRequest = async (
  db: D1Database,
  params: {
    platform?: Platform;
    handle?: string;
    expectedPublicKey?: string;
    context?: string;
    origin: string;
  },
): Promise<
  | { ok: true; check: PublicChatVerification }
  | { ok: false; error: string }
> => {
  let expectedPlatform: Platform | null = null;
  let expectedHandle: string | null = null;
  let expectedPublicKey: string | null = null;

  if (params.handle && params.handle.trim()) {
    if (!params.platform) {
      return {
        ok: false,
        error: "Choose Instagram, X, Facebook, or LinkedIn for that profile.",
      };
    }
    const check = validateHandle(params.platform, params.handle);
    if (!check.valid) {
      return { ok: false, error: check.error };
    }
    expectedPlatform = check.platform;
    expectedHandle = check.value;
  }

  if (params.expectedPublicKey && params.expectedPublicKey.trim()) {
    const normalizedExpected = normalizePublicKeyInput(params.expectedPublicKey);
    if (!normalizedExpected) {
      return {
        ok: false,
        error:
          "Invalid NoAuth key. Paste their noauth:pq1:... tag or 43-character key.",
      };
    }
    expectedPublicKey = normalizedExpected;
  }

  const context = sanitizeChatContext(params.context);
  const now = Date.now();
  const expiresAt = now + CHAT_REQUEST_TTL_MS;
  const id = generateChatVerificationId();
  const shortCode = await allocateUniqueShortCode(db, now);
  const challenge = buildChatRequestChallenge({
    id,
    platform: expectedPlatform,
    handle: expectedHandle,
    expectedPublicKey,
    context,
    issuedAt: now,
  });

  await db
    .prepare(
      `INSERT INTO chat_verifications (
         id, mode, status, short_code, expected_platform, expected_handle, expected_public_key, context, challenge,
         verified_public_key, verified_algorithm, verified_platform, verified_handle,
         verified_profiles_json, signature, created_at, expires_at, verified_at
       ) VALUES (?, 'request', 'pending', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
    )
    .bind(
      id,
      shortCode,
      expectedPlatform,
      expectedHandle,
      expectedPublicKey,
      context,
      challenge,
      now,
      expiresAt,
    )
    .run();

  const row: ChatVerificationRow = {
    id,
    mode: "request",
    status: "pending",
    short_code: shortCode,
    expected_platform: expectedPlatform,
    expected_handle: expectedHandle,
    expected_public_key: expectedPublicKey,
    context,
    challenge,
    verified_public_key: null,
    verified_algorithm: null,
    verified_platform: null,
    verified_handle: null,
    verified_profiles_json: null,
    signature: null,
    created_at: now,
    expires_at: expiresAt,
    verified_at: null,
  };

  const hints = await lookupExpectedProfileHints(
    db,
    expectedPlatform,
    expectedHandle,
    expectedPublicKey,
  );
  return {
    ok: true,
    check: chatRowToPublic(row, params.origin, hints, now),
  };
};

export const getChatVerificationIdByShortCode = async (
  db: D1Database,
  params: { code: string },
): Promise<
  | { ok: true; id: string }
  | { ok: false; error: string; status: 400 | 404 }
> => {
  const code = normalizeShortCode(params.code);
  if (!code) {
    return {
      ok: false,
      error: "Enter the 6-digit verification code.",
      status: 400,
    };
  }

  const row = await db
    .prepare(
      `SELECT id, expires_at FROM chat_verifications
       WHERE short_code = ? AND mode = 'request' AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(code)
    .first<{ id: string; expires_at: number }>();

  if (!row || Date.now() > row.expires_at) {
    return {
      ok: false,
      error: "Code not found or expired. Ask them for a fresh code.",
      status: 404,
    };
  }

  return { ok: true, id: row.id };
};

export const getChatVerificationById = async (
  db: D1Database,
  params: { id: string; origin: string },
): Promise<
  | { ok: true; check: PublicChatVerification }
  | { ok: false; error: string; status: 400 | 404 }
> => {
  const id = params.id.trim();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
    return { ok: false, error: "Invalid verification link.", status: 400 };
  }

  const row = await db
    .prepare(`SELECT * FROM chat_verifications WHERE id = ?`)
    .bind(id)
    .first<ChatVerificationRow>();

  if (!row) {
    return {
      ok: false,
      error: "Verification link not found or expired.",
      status: 404,
    };
  }

  const hints = await lookupExpectedProfileHints(
    db,
    row.expected_platform,
    row.expected_handle,
    row.expected_public_key,
  );
  return {
    ok: true,
    check: chatRowToPublic(row, params.origin, hints, Date.now()),
  };
};

export const proveChatVerificationRequest = async (
  db: D1Database,
  params: {
    id: string;
    publicKey: string;
    fullPublicKey?: string;
    platform?: Platform;
    handle?: string;
    signature: string;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<
  | { ok: true; check: PublicChatVerification }
  | { ok: false; error: string; status: 400 | 404 | 409 | 410 }
> => {
  const id = params.id.trim();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) {
    return { ok: false, error: "Invalid verification link.", status: 400 };
  }

  const row = await db
    .prepare(`SELECT * FROM chat_verifications WHERE id = ?`)
    .bind(id)
    .first<ChatVerificationRow>();

  if (!row || row.mode !== "request") {
    return {
      ok: false,
      error: "Verification request not found.",
      status: 404,
    };
  }

  const now = Date.now();
  if (row.status === "verified") {
    return {
      ok: false,
      error: "This verification request has already been completed.",
      status: 409,
    };
  }
  if (now > row.expires_at) {
    return {
      ok: false,
      error:
        "This verification link has expired. Ask the person you're chatting with to create a fresh one.",
      status: 410,
    };
  }

  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) {
    return { ok: false, error: "Invalid public key.", status: 400 };
  }

  const keyRows = await loadRowsByPublicKey(db, normalizedKey);
  const vault = await loadVaultByPublicKey(db, normalizedKey);
  const storedFullKey =
    keyRows.find((r) => r.full_public_key)?.full_public_key ??
    vault?.full_public_key ??
    null;

  const isHybridSig = params.signature.trim().startsWith("pq1:");
  const algorithm: KeyAlgorithm =
    (keyRows[0] ? normalizeAlgorithm(keyRows[0].algorithm) : undefined) ??
    (isHybridSig || params.fullPublicKey ? "ml-dsa-65+ed25519" : "ed25519");
  const effectiveFullKey = params.fullPublicKey?.trim() || storedFullKey;

  const sigOk = await verifyNoAuthSignature({
    publicKey: normalizedKey,
    algorithm,
    fullPublicKey: effectiveFullKey,
    message: row.challenge,
    signature: params.signature,
  });
  if (!sigOk) {
    return {
      ok: false,
      error: "Cryptographic signature verification failed.",
      status: 400,
    };
  }

  let verifiedPlatform: Platform | null;
  let verifiedHandle: string | null;
  let linkedProfiles: PublicLinkedProfile[];

  if (row.expected_public_key) {
    if (normalizedKey !== row.expected_public_key) {
      return {
        ok: false,
        error:
          "This device's key doesn't match the person being verified. Unlock your key with your Authenticator app or import your backup on this device.",
        status: 400,
      };
    }
    verifiedPlatform = null;
    verifiedHandle = null;
    linkedProfiles = [];
  } else if (row.expected_platform && row.expected_handle) {
    const resolved = await resolveIdentity(db, {
      platform: row.expected_platform,
      rawHandle: row.expected_handle,
      refresh: false,
      preferCachedKey: normalizedKey,
      origin: params.origin,
      scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
      fetcher: params.fetcher,
    });
    const expectedDisplay = formatHandleDisplay(
      row.expected_platform,
      row.expected_handle,
    );
    if (!resolved.ok || !resolved.found) {
      return {
        ok: false,
        error: `We couldn't find a verified NoAuth link for ${expectedDisplay} yet. Add your tag to ${expectedDisplay}'s bio or a quick post first, then confirm.`,
        status: 400,
      };
    }
    if (resolved.publicKey !== normalizedKey) {
      return {
        ok: false,
        error: `This device's key doesn't match ${expectedDisplay}. Unlock ${expectedDisplay} with your Authenticator app or verify ${expectedDisplay} on this device first.`,
        status: 400,
      };
    }
    verifiedPlatform = resolved.platform;
    verifiedHandle = resolved.handle;
    // Privacy: store only the proven profile, not every linked profile.
    linkedProfiles = resolved.linkedProfiles.filter(
      (p) =>
        p.platform === resolved.platform &&
        p.handle.toLowerCase() === resolved.handle.toLowerCase(),
    );
  } else {
    if (keyRows.length === 0) {
      return {
        ok: false,
        error:
          "Verify at least one social profile on this device before confirming.",
        status: 400,
      };
    }
    let chosen = keyRows[0];
    if (params.platform && params.handle) {
      const check = validateHandle(params.platform, params.handle);
      if (check.valid) {
        const match = keyRows.find(
          (r) => r.platform === check.platform && r.handle === check.value,
        );
        if (match) chosen = match;
      }
    }
    verifiedPlatform = chosen.platform;
    verifiedHandle = chosen.handle;
    // Privacy: store only the proven profile, not every linked profile.
    linkedProfiles = [rowToPublicLinkedProfile(chosen)];
  }

  const profilesJson = JSON.stringify(linkedProfiles);
  await db
    .prepare(
      `UPDATE chat_verifications
       SET status = 'verified',
           short_code = NULL,
           verified_public_key = ?,
           verified_algorithm = ?,
           verified_platform = ?,
           verified_handle = ?,
           verified_profiles_json = ?,
           signature = ?,
           verified_at = ?
       WHERE id = ? AND status = 'pending'`,
    )
    .bind(
      normalizedKey,
      algorithm,
      verifiedPlatform,
      verifiedHandle,
      profilesJson,
      params.signature.trim(),
      now,
      id,
    )
    .run();

  const updated: ChatVerificationRow = {
    ...row,
    status: "verified",
    short_code: null,
    verified_public_key: normalizedKey,
    verified_algorithm: algorithm,
    verified_platform: verifiedPlatform,
    verified_handle: verifiedHandle,
    verified_profiles_json: profilesJson,
    signature: params.signature.trim(),
    verified_at: now,
  };

  return {
    ok: true,
    check: chatRowToPublic(
      updated,
      params.origin,
      { alreadyOnNoAuth: true, hasAuthenticator: Boolean(vault) },
      now,
    ),
  };
};

export const createChatProofLink = async (
  db: D1Database,
  params: {
    publicKey: string;
    fullPublicKey?: string;
    platform: Platform;
    handle: string;
    context?: string;
    timestamp: number;
    signature: string;
    origin: string;
    scrapeCreatorsApiKey?: string;
    fetcher?: typeof fetch;
  },
): Promise<
  | { ok: true; check: PublicChatVerification }
  | { ok: false; error: string }
> => {
  const normalizedKey = normalizePublicKeyInput(params.publicKey);
  if (!normalizedKey) {
    return { ok: false, error: "Invalid public key." };
  }

  const handleCheck = validateHandle(params.platform, params.handle);
  if (!handleCheck.valid) {
    return { ok: false, error: handleCheck.error };
  }

  const now = Date.now();
  if (
    !Number.isFinite(params.timestamp) ||
    Math.abs(now - params.timestamp) > SIGNED_ACTION_MAX_SKEW_MS
  ) {
    return { ok: false, error: "Proof timestamp expired. Please try again." };
  }

  const context = sanitizeChatContext(params.context);
  const challenge = buildChatProofChallenge({
    platform: handleCheck.platform,
    handle: handleCheck.value,
    context,
    timestamp: params.timestamp,
  });

  const resolved = await resolveIdentity(db, {
    platform: handleCheck.platform,
    rawHandle: handleCheck.value,
    refresh: false,
    preferCachedKey: normalizedKey,
    origin: params.origin,
    scrapeCreatorsApiKey: params.scrapeCreatorsApiKey,
    fetcher: params.fetcher,
  });
  if (!resolved.ok || !resolved.found || resolved.publicKey !== normalizedKey) {
    return {
      ok: false,
      error: `Your key isn't verified for ${handleCheck.display} yet. Verify your profile first.`,
    };
  }

  const vault = await loadVaultByPublicKey(db, normalizedKey);
  const effectiveFullKey =
    params.fullPublicKey?.trim() ||
    resolved.fullPublicKey ||
    vault?.full_public_key ||
    null;

  const sigOk = await verifyNoAuthSignature({
    publicKey: normalizedKey,
    algorithm: resolved.algorithm,
    fullPublicKey: effectiveFullKey,
    message: challenge,
    signature: params.signature,
  });
  if (!sigOk) {
    return { ok: false, error: "Invalid signature for identity proof." };
  }

  const id = generateChatVerificationId();
  const expiresAt = now + CHAT_PROOF_TTL_MS;
  // Privacy: store only the proven profile, not every linked profile.
  const profilesJson = JSON.stringify(
    resolved.linkedProfiles.filter(
      (p) =>
        p.platform === resolved.platform &&
        p.handle.toLowerCase() === resolved.handle.toLowerCase(),
    ),
  );

  await db
    .prepare(
      `INSERT INTO chat_verifications (
         id, mode, status, expected_platform, expected_handle, context, challenge,
         verified_public_key, verified_algorithm, verified_platform, verified_handle,
         verified_profiles_json, signature, created_at, expires_at, verified_at
       ) VALUES (?, 'proof', 'verified', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      resolved.platform,
      resolved.handle,
      context,
      challenge,
      normalizedKey,
      resolved.algorithm,
      resolved.platform,
      resolved.handle,
      profilesJson,
      params.signature.trim(),
      now,
      expiresAt,
      now,
    )
    .run();

  const row: ChatVerificationRow = {
    id,
    mode: "proof",
    status: "verified",
    expected_platform: resolved.platform,
    expected_handle: resolved.handle,
    context,
    challenge,
    verified_public_key: normalizedKey,
    verified_algorithm: resolved.algorithm,
    verified_platform: resolved.platform,
    verified_handle: resolved.handle,
    verified_profiles_json: profilesJson,
    signature: params.signature.trim(),
    created_at: now,
    expires_at: expiresAt,
    verified_at: now,
  };

  return {
    ok: true,
    check: chatRowToPublic(
      row,
      params.origin,
      { alreadyOnNoAuth: true, hasAuthenticator: Boolean(vault) },
      now,
    ),
  };
};
