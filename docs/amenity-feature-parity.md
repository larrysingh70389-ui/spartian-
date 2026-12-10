# Amenity feature-parity scope

Reference catalog: Amenity's public command catalog (generated 2026-10-20), 106 entries across 11 categories:
https://raw.githubusercontent.com/xevfx/Amenity/main/docs/commands.json

Spartian independently implements the user-facing functionality, not Amenity's source code, branding, or assets.

## Included scope

The target excludes Amenity's entire Server category (8 entries), `checkusers` (1 server/member-scanning utility), and all game commands, as requested. Moderation and server-management features remain excluded.

### AI (3)
- [ ] `/ai`
- [ ] `/fix-grammar`
- [ ] `/image-gen`

### Crypto (16)
- [x] `/addy get`, `/addy set`
- [x] `/balance eth`, `/balance ltc`, `/balance sol`, `/balance usdt-bep20`
- [x] `/convert`, `/price`
- [x] `/txid btc`, `/txid eth`, `/txid ltc`, `/txid sol`, `/txid usdt-bep20`

### Feedback (2)
- [ ] `/report`
- [ ] `/suggestion`

### Fun (13)
- [x] `/cat-fact`, `/dad-joke`, `/dictionary`, `/dog-fact`, `/fact`, `/joke`
- [ ] `/dark-joke`, `/faker`, `/gay-rate`, `/meme rip`, `/meme waiting`, `/meme whiteboard`

### Games (excluded by request)
- [ ] No game commands will be implemented.

### GitHub (4)
- [ ] `/github pull-request`, `/github repo`, `/github user`

### Reminders
- [x] `/reminder create`, `/reminder delete`, `/reminder list`, `/reminder nuke`

### Templates
- [x] `/template create`, `/template delete`, `/template edit`, `/template list`, `/template nuke`, `/template send`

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
- [x] Persistent reminders and templates.
- [x] Crypto commands: public address book, ETH/LTC/SOL/USDT-BEP20 balances, price lookup, crypto/fiat conversion and BTC/ETH/LTC/SOL/BSC transaction lookups.

## Explicitly excluded
- All 8 entries in Amenity's Server category.
- `/checkusers`.
- All moderation, server-management and game functionality.

## Crypto safety and reliability
- Only public wallet addresses are accepted; never request, store or transmit seed phrases or private keys.
- Saved addresses are private to the Discord user who saved them.
- Public blockchain RPC/explorer and market-data APIs are used; their availability and rate limits can affect results.
- Rates are indicative and not financial advice; no trading, swapping or custody functionality is provided.
- All external requests use timeouts and validate provider responses.
- `/math` uses a safe parser; `/2fa` computes TOTP locally.
