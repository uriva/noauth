export type Platform = "instagram" | "twitter" | "facebook" | "linkedin";

export const ALL_PLATFORMS: Platform[] = [
  "instagram",
  "twitter",
  "facebook",
  "linkedin",
];

export type VerificationSource = "bio" | "post";

export type KeyAlgorithm = "ml-dsa-65+ed25519" | "ed25519";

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

export interface IdentityRow {
  platform: Platform;
  handle: string;
  public_key: string;
  algorithm: KeyAlgorithm;
  full_public_key: string | null;
  source: VerificationSource;
  source_ref: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  avatar_data: string | null;
  highlights_json: string | null;
  verified_at: number;
  last_checked_at: number;
}

export interface AuthenticatorVaultRow {
  public_key: string;
  algorithm: KeyAlgorithm;
  full_public_key: string;
  totp_secret_enc: string;
  secret_backup_enc: string;
  last_used_step: number | null;
  failed_attempts: number;
  locked_until: number | null;
  created_at: number;
  updated_at: number;
}

export interface ApiKeyRow {
  id: string;
  email: string;
  app_name: string | null;
  key_prefix: string;
  key_hash: string;
  created_at: number;
  last_used_at: number | null;
  request_count: number;
  revoked_at: number | null;
}

export interface PublicLinkedProfile {
  platform: Platform;
  handle: string;
  display: string;
  url: string;
  source: VerificationSource;
  verifiedAt: number;
  lastCheckedAt: number;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  highlights: ProfileHighlight[];
}

export interface PublicIdentityResponse {
  ok: true;
  found: true;
  platform: Platform;
  handle: string;
  display: string;
  url: string;
  publicKey: string;
  fullPublicKey: string | null;
  algorithm: KeyAlgorithm;
  postQuantum: boolean;
  bioTag: string;
  source: VerificationSource;
  verifiedAt: number;
  checkedAt: number;
  cached: boolean;
  profile: {
    displayName: string | null;
    bio: string | null;
    avatarUrl: string | null;
    highlights: ProfileHighlight[];
  };
  linkedProfiles: PublicLinkedProfile[];
}

export interface UnifiedKeyIdentityResponse {
  ok: true;
  found: boolean;
  publicKey: string;
  fullPublicKey: string | null;
  algorithm: KeyAlgorithm;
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

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  SCRAPECREATORS_API_KEY?: string;
  VAULT_ENCRYPTION_KEY?: string;
  PUBLIC_BASE_URL?: string;
}
