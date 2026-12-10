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
- [x] `/cat-fact`, `/dad-joke`, `/dictionary`, `/dog-fact`, `/fact`, `/joke`
- [ ] `/dark-joke`, `/faker`, `/gay-rate`, `/meme rip`, `/meme waiting`, `/meme whiteboard`

### Games (6)
- [x] `/coinflip`
- [ ] `/bj`, `/blackjack`, `/mines`, `/tic-tac-toe`, `/ttt`

### GitHub (4)
- [ ] `/github pull-request`, `/github repo`, `/github user`

### Reminders (5)
- [x] `/reminder create`, `/reminder delete`, `/reminder list`, `/reminder nuke` (four operations grouped under one slash command)

### Templates (7)
- [x] `/template create`, `/template delete`, `/template edit`, `/template list`, `/template nuke`, `/template send` (six operations grouped under one slash command)

### Tools (28; checkusers excluded)
- [x] `/2fa`, `/binary`, `/decrypt`, `/encrypt`, `/enlarge`, `/figlet`
- [ ] `/image add-stroke`
- [x] `/image invert`, `/image rotate-down`, `/image rotate-left`, `/image rotate-right`, `/image rotate-up`
- [x] `/query-link`, `/replace`, `/translate`, `/tinyurl`, `/wikipedia`
- [ ] `/instagram`, `/search`, `/thumbnail`, `/tiktok`, `/twitter`
- [x] `/math`, `/sanitize-url`
- [ ] `/say in-embed`, `/say message`

### Utility (13)
- [x] `/avatar`, `/banner`, `/ping`, `/userinfo`
- [ ] `/deco`, `/deco-search`
- [x] `/qr crypto`, `/qr esewa`, `/qr paypal`, `/qr text`, `/qr upi`, `/qr url`

## Implemented
- [x] User profile utilities: `/avatar`, `/banner`, `/userinfo`
- [x] Text/security tools: `/binary`, `/math` (safe parser), `/sanitize-url`, `/encrypt`, `/decrypt`, `/2fa` (local TOTP)
- [x] Visual tools: `/figlet`, `/qr`, `/enlarge`, `/image invert`, `/image rotate-*`
- [x] Fun: `/coinflip`, `/dad-joke`, `/joke`, `/cat-fact`, `/dog-fact`, `/fact`, `/dictionary`
- [x] Other tools: `/query-link`, `/replace`, `/tinyurl`, `/translate`, `/wikipedia`
- [x] Persistent reminders: SQLite storage, DM delivery, restart recovery, retries and per-user ownership checks.
- [x] Persistent templates: create, edit, list, send, delete and clear; 25 per user, case-insensitive names, private storage and mention-safe sending.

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
