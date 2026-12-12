-- Support spoken 6-digit codes for live phone/video calls and direct key-only checks (no social profile required)
ALTER TABLE chat_verifications ADD COLUMN short_code TEXT;
ALTER TABLE chat_verifications ADD COLUMN expected_public_key TEXT;

CREATE INDEX IF NOT EXISTS idx_chat_verifications_short_code
  ON chat_verifications(short_code);
