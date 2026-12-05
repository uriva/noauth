-- Verified public-key bindings across Instagram, X/Twitter, Facebook, and LinkedIn
CREATE TABLE IF NOT EXISTS identities (
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'twitter', 'facebook', 'linkedin')),
  handle TEXT NOT NULL,
  public_key TEXT NOT NULL,
  algorithm TEXT NOT NULL DEFAULT 'ed25519',
  source TEXT NOT NULL CHECK (source IN ('bio', 'post')),
  source_ref TEXT,
  display_name TEXT,
  bio TEXT,
  avatar_url TEXT,
  avatar_data TEXT,
  highlights_json TEXT,
  verified_at INTEGER NOT NULL,
  last_checked_at INTEGER NOT NULL,
  PRIMARY KEY (platform, handle)
);

CREATE INDEX IF NOT EXISTS idx_identities_public_key ON identities(public_key);
CREATE INDEX IF NOT EXISTS idx_identities_verified_at ON identities(verified_at DESC);

-- Developer API keys (email required so we can notify devs of URL/protocol changes)
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  app_name TEXT,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  request_count INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_api_keys_email ON api_keys(email);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
