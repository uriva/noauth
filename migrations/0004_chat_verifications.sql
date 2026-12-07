-- Peer-to-peer chat identity verification requests & self-issued proof links
CREATE TABLE IF NOT EXISTS chat_verifications (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('request', 'proof')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified')),
  expected_platform TEXT CHECK (expected_platform IN ('instagram', 'twitter', 'facebook', 'linkedin')),
  expected_handle TEXT,
  context TEXT,
  challenge TEXT NOT NULL,
  verified_public_key TEXT,
  verified_algorithm TEXT,
  verified_platform TEXT CHECK (verified_platform IN ('instagram', 'twitter', 'facebook', 'linkedin')),
  verified_handle TEXT,
  verified_profiles_json TEXT,
  signature TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  verified_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_chat_verifications_expires_at ON chat_verifications(expires_at);
