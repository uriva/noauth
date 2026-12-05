-- Upgrade identities to store full post-quantum hybrid public keys (ML-DSA-65 + Ed25519)
ALTER TABLE identities ADD COLUMN full_public_key TEXT;

-- Authenticator App (RFC 6238 TOTP) encrypted vaults for cross-device PQ key recovery & 2FA
CREATE TABLE IF NOT EXISTS authenticator_vaults (
  public_key TEXT PRIMARY KEY,
  algorithm TEXT NOT NULL DEFAULT 'ml-dsa-65+ed25519',
  full_public_key TEXT NOT NULL,
  totp_secret_enc TEXT NOT NULL,
  secret_backup_enc TEXT NOT NULL,
  last_used_step INTEGER,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
