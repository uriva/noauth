# NoAuth

**Put a post-quantum public key in your bio. Sign in everywhere.**

Live at [https://noauth.uriv.me](https://noauth.uriv.me) — open source (MIT) and free forever for users and developers.

## What it does

NoAuth turns your existing **Instagram, X/Twitter, Facebook, or LinkedIn** bio (or a public post) into a verifiable, post-quantum identity—no OAuth apps, passwords, or vendor lock-in.

- **Post-quantum hybrid cryptography (`ML-DSA-65` + `Ed25519`):** Derives a hybrid NIST FIPS 204 ML-DSA-65 + Ed25519 keypair locally in the browser and binds it via a compact 54-character bio tag (`noauth:pq1:<43-char-sha256>`). Both signatures must verify.
- **Stateless Passkey (WebAuthn PRF) key protection + encrypted QR fallback:** By default, private seeds are **never stored in `localStorage`** and never touch the server. Instead, the browser creates a discoverable WebAuthn passkey with the `PRF` extension, derives the ML-DSA-65 + Ed25519 seeds on demand via `HKDF-SHA-256` after Face ID / Touch ID / hardware verification, signs in memory, and wipes the ephemeral buffers. Passkeys sync automatically via iCloud Keychain / Google Password Manager and survive browser storage eviction. For browsers without PRF or cross-ecosystem/self-hosted migration, NoAuth falls back to local storage and generates a locally `AES-256-GCM` (`PBKDF2-SHA-256`, 600k iterations) encrypted QR inside a URL fragment (`#import=noauth_pq_enc1:...`). *(Security note: while PRF eliminates plaintext keys at rest and requires biometric approval, JS-side ML-DSA-65 signing still runs inside the origin's JS execution context—mitigated with strict `script-src 'self'` CSP—until WebAuthn authenticators natively ship ML-DSA.)*
- **Drop-in `/auth` sign-in:** Redirect or open a popup to `https://noauth.uriv.me/auth` with a challenge and verify the returned signature + social identity in one API call.
- **Auth only — zero profile data:** NoAuth returns only cryptographic authentication status (`authenticated`, `publicKey`, `algorithm`, `postQuantum`, and verified `(platform, handle)` bindings). It never stores or exposes scraped bios, names, photos, or posts.

## Use cases

- **Prove it's really you — beat voice cloning & deepfakes:** AI can clone a familiar voice from seconds of audio, spoof caller ID, or deepfake a video call. Open [https://noauth.uriv.me](https://noauth.uriv.me), create a one-time check, and either send the link or read the 6-digit code aloud on the call. Only the real person holding their local cryptographic key can confirm—either via their linked social profile or, for family and friends without social media, directly against a saved personal `noauth:pq1:...` key.
- **Verify who you're talking to on WhatsApp or DMs:** Anyone (zero technical knowledge needed) can open [https://noauth.uriv.me](https://noauth.uriv.me) and send a one-time verification link (`/v/:id`). Only the real owner of the Instagram, X, Facebook, or LinkedIn profile can confirm it, and the checker's screen updates live.
- **Prevent abuse of freemium services:** Give users a free tier or free quota without getting abused by fake and disposable emails. Tying accounts to real social profiles (Instagram, X/Twitter, Facebook, or LinkedIn) makes farming free quotas far harder than spinning up throwaway email addresses—without requiring credit cards or phone numbers.
- **Verify social handles without OAuth gatekeepers:** Let users prove they own an Instagram, X, Facebook, or LinkedIn profile (for apps like [Crush](https://crush.uriv.me), creator tools, or peer-to-peer networks) without applying for OAuth apps, paying for API tiers, or relying on centralized login providers.
- **Portable, passwordless sign-in:** Users link one or more social handles under a single post-quantum key and sign in anywhere with one click—no passwords, vendor lock-in, server-side key custody, or stored profile data.

## API

Get an instant free API key at [https://noauth.uriv.me/docs](https://noauth.uriv.me/docs) or via `POST /api/developers/register` (email only, used for API change notices):

```bash
# Register for an instant API key
curl -X POST https://noauth.uriv.me/api/developers/register \
  -H "Content-Type: application/json" \
  -d '{"email":"you@yourapp.com","appName":"Your App"}'

# Look up a social handle's public key and linked profiles
curl https://noauth.uriv.me/api/identity/twitter/uriv \
  -H "X-API-Key: na_live_YOUR_API_KEY"

# Look up all linked profiles for a public key
curl https://noauth.uriv.me/api/key/<43-char-publicKey> \
  -H "X-API-Key: na_live_YOUR_API_KEY"

# Verify a post-quantum signature + social identity ownership
curl -X POST https://noauth.uriv.me/api/verify \
  -H "Content-Type: application/json" \
  -H "X-API-Key: na_live_YOUR_API_KEY" \
  -d '{"platform":"twitter","handle":"uriv","message":"...","signature":"pq1:..."}'
```

## Self-hosting (Cloudflare Workers + D1)

```bash
bun install
bun run typecheck
bun run test
```

1. Create a Cloudflare D1 database and update `wrangler.jsonc`.
2. Apply migrations:
   ```bash
   bun run db:migrate:remote
   ```
3. (Optional) Set `SCRAPECREATORS_API_KEY` for higher Instagram/Facebook/LinkedIn scrape reliability:
   ```bash
   bunx wrangler secret put SCRAPECREATORS_API_KEY
   ```
4. Deploy:
   ```bash
   bun run deploy
   ```

## License

[MIT](./LICENSE)
