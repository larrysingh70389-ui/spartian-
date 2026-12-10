# Amenity feature-parity scope

Reference catalog: Amenity's public command catalog (generated 2026-10-20), 106 entries across 11 categories:
https://raw.githubusercontent.com/xevfx/Amenity/main/docs/commands.json

Spartian independently implements the user-facing functionality, not Amenity's source code, branding, or assets.

## Included scope

The 97 entries below exclude Amenity's entire Server category (8 entries) and `checkusers` (1 server/member-scanning utility), in accordance with the project requirement to omit server-management and moderation features.

### AI (3)
- [ ] `/ai`
- [ ] `/fix-grammar`
- [ ] `/image-gen`

### Crypto (16)
- [ ] `/addy get`, `/addy set`
- [ ] `/balance eth`, `/balance ltc`, `/balance sol`, `/balance usdt-bep20`
- [ ] `/convert`, `/price`
- [ ] `/txid btc`, `/txid eth`, `/txid ltc`, `/txid sol`, `/txid usdt-bep20`

### Feedback (2)
- [ ] `/report`
- [ ] `/suggestion`

### Fun (13)
- [ ] `/cat-fact`, `/dad-joke`, `/dark-joke`, `/dictionary`, `/dog-fact`, `/fact`, `/faker`, `/gay-rate`, `/joke`
- [ ] `/meme rip`, `/meme waiting`, `/meme whiteboard`

### Games (6)
- [ ] `/bj`, `/blackjack`, `/coinflip`, `/mines`, `/tic-tac-toe`, `/ttt`

### GitHub (4)
- [ ] `/github pull-request`, `/github repo`, `/github user`

### Reminders (5)
- [ ] `/reminder create`, `/reminder delete`, `/reminder list`, `/reminder nuke`

### Templates (7)
- [ ] `/template create`, `/template delete`, `/template edit`, `/template list`, `/template nuke`, `/template send`

### Tools (28; checkusers excluded)
- [x] `/2fa`, `/binary`, `/decrypt`, `/encrypt`
- [x] `/enlarge` (resize-based enlargement; not AI super-resolution)
- [x] `/figlet`
- [ ] `/image add-stroke`
- [x] `/image invert`, `/image rotate-down`, `/image rotate-left`, `/image rotate-right`, `/image rotate-up`
- [ ] `/instagram`, `/query-link`, `/replace`, `/search`, `/thumbnail`, `/tiktok`, `/tinyurl`, `/translate`, `/twitter`, `/wikipedia`
- [x] `/math`, `/sanitize-url`
- [ ] `/say in-embed`, `/say message`

### Utility (13)
- [x] `/avatar`, `/banner`, `/ping`, `/userinfo`
- [ ] `/deco`, `/deco-search`
- [x] `/qr crypto`, `/qr esewa`, `/qr paypal`, `/qr text`, `/qr upi`, `/qr url`

## Implemented
- [x] `/avatar`, `/banner`, `/userinfo`
- [x] `/binary`
- [x] `/math` (safe parser; no eval)
- [x] `/sanitize-url`
- [x] `/encrypt` and `/decrypt` (AES-256-GCM with PBKDF2-SHA256; no password storage)
- [x] `/2fa` (local RFC 6238 TOTP generation; no secret storage or logging)
- [x] `/figlet` (bounded local 5×7 ASCII font)
- [x] `/qr` (text, URL, UPI, public crypto address, eSewa and PayPal link payloads; QR rendering uses a third-party service)
- [x] `/enlarge`, `/image invert` and `/image rotate-*` (Discord-hosted uploads transformed by wsrv.nl; third-party processing disclosure shown)
- [x] `/coinflip` (cryptographically random result)
- [x] `/dad-joke`, `/joke`, `/cat-fact`, `/dog-fact`, `/fact`, `/dictionary` (public API-backed, with timeouts and response validation)

## Explicitly excluded
- All 8 entries in Amenity's Server category: channel/member/role/server info and their command groups.
- `/checkusers` (member/account-age scanning).
- All moderation and server-management functionality.

## Implementation requirements
- Use Discord slash-command groups/subcommands where appropriate.
- Keep top-level application-command count below Discord's 100-command limit.
- Crypto features accept public addresses only. Never request or store seed phrases/private keys.
- `/2fa` computes TOTP locally and never logs or transmits the secret.
- `/math` uses a safe expression parser; never use `eval()`.
- `/gay-rate` is a fictional random joke only; do not infer or label a real person's sexual orientation.
- External integrations must fail gracefully when credentials, APIs, or providers are unavailable.
- Every command must have validation, user-friendly errors, cooldown/rate limiting where needed, and tests.
