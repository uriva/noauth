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

export interface IdentityRow {
  platform: Platform;
  handle: string;
  public_key: string;
  algorithm: KeyAlgorithm;
  full_public_key: string | null;
  source: VerificationSource;
  source_ref: string | null;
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
}

export interface PublicIdentityResponse {
  ok: true;
  found: true;
  authenticated: true;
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
  linkedProfiles: PublicLinkedProfile[];
}

export interface UnifiedKeyIdentityResponse {
  ok: true;
  found: boolean;
  authenticated: boolean;
  publicKey: string;
  fullPublicKey: string | null;
  algorithm: KeyAlgorithm;
  postQuantum: boolean;
  bioTag: string;
  hasAuthenticator: boolean;
  primaryPlatform: Platform | null;
  profiles: PublicLinkedProfile[];
}

export type ChatVerificationMode = "request" | "proof";
export type ChatVerificationStatus = "pending" | "verified" | "expired";

export interface ChatVerificationRow {
  id: string;
  mode: ChatVerificationMode;
  status: "pending" | "verified";
  short_code?: string | null;
  expected_platform: Platform | null;
  expected_handle: string | null;
  expected_public_key?: string | null;
  context: string | null;
  challenge: string;
  verified_public_key: string | null;
  verified_algorithm: KeyAlgorithm | null;
  verified_platform: Platform | null;
  verified_handle: string | null;
  verified_profiles_json: string | null;
  signature: string | null;
  created_at: number;
  expires_at: number;
  verified_at: number | null;
}

export interface PublicChatVerification {
  id: string;
  mode: ChatVerificationMode;
  status: ChatVerificationStatus;
  shareUrl: string;
  shortCode: string | null;
  expectedPlatform: Platform | null;
  expectedHandle: string | null;
  expectedDisplay: string | null;
  expectedUrl: string | null;
  expectedPublicKey: string | null;
  context: string | null;
  challenge: string;
  profileAlreadyOnNoAuth: boolean;
  profileHasAuthenticator: boolean;
  verifiedPublicKey: string | null;
  verifiedAlgorithm: KeyAlgorithm | null;
  postQuantum: boolean;
  verifiedPlatform: Platform | null;
  verifiedHandle: string | null;
  verifiedDisplay: string | null;
  verifiedUrl: string | null;
  verifiedProfiles: PublicLinkedProfile[];
  createdAt: number;
  expiresAt: number;
  verifiedAt: number | null;
  isStaleProof: boolean;
}

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  SCRAPECREATORS_API_KEY?: string;
  VAULT_ENCRYPTION_KEY?: string;
  PUBLIC_BASE_URL?: string;
  DATAIMPULSE_LOGIN?: string;
  DATAIMPULSE_PASSWORD?: string;
  DATAIMPULSE_DOMAIN?: string;
}
