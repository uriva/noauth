-- NoAuth is strictly cryptographic auth & identity verification only.
-- Clear any previously cached profile metadata (names, bios, avatars, highlights).
UPDATE identities
SET display_name = NULL,
    bio = NULL,
    avatar_url = NULL,
    avatar_data = NULL,
    highlights_json = NULL;
