# SPARTIAN

SPARTIAN is an independent, modular Discord bot built with TypeScript, Node.js 24, Discord.js, SQLite, and Zod.

## Commands

- `/help` — interactive command categories; implemented and planned items are labeled separately.
- `/ping` — shows Discord gateway and API response latency.
- `/avatar`, `/banner`, `/userinfo`, `/deco`, `/deco-search` — view Discord profile images, account details, avatar decorations, and search the decoration catalog.
- `/binary`, `/encrypt`, `/decrypt`, `/2fa`, `/figlet`, `/math`, `/calc` — convert binary and text, encode or encrypt text, generate a TOTP code, render ASCII art, and safely evaluate math expressions.
- `/qr crypto|esewa|paypal|text|upi|url` — generate private QR images locally for cryptocurrency, payment, text, and URL payloads.
- `/sanitize-url`, `/query-link`, `/tinyurl`, `/thumbnail`, `/enlarge` — clean URLs, build search links, shorten public URLs, show YouTube thumbnails, and open custom emojis at high resolution.
- `/say` — owner-only; sends the supplied text as a normal SPARTIAN message, without a prefix, embed, or public confirmation.
- `/ban`, `/kick` — owner-only moderation commands.
- `/unban`, `/timeout`, `/untimeout`, `/softban`, `/warn`, `/warnings`, `/unwarn` — moderation and persistent warning management.
- `/clear`, `/purge`, `/nickname`, `/lock`, `/unlock`, `/slowmode` — message and channel moderation.
- `/modlogs`, `/modstats`, `/case` — persistent moderation case history.
- `/automod enable|disable|status|config|spam|links|words|caps|mentions|exemptions|punishment` — configurable custom AutoMod. Configuration requires Manage Server.
- `/welcome` and `/goodbye` — per-server join/leave channels, templates (`{username}`, `{server}`, `{memberCount}`), embeds, and optional HTTPS images.
- `/autorole` — use `/autorole set` repeatedly to configure multiple roles for new members.
- `/reactionrole create|remove|list` — map message reactions to manageable server roles.
- `/logging enable|disable|config|test` — categorized member, message, role, channel, moderation, ban, nickname, and voice event logs.
- `/ticket setup|panel|config|close|claim|reopen|add|remove|transcript` — private, persistent support and claim tickets with participant controls and transcripts.
- `/suggest` — submit a suggestion to the server's configured channel, with persistent upvote/downvote buttons.
- `/suggestion setup|config|approve|reject|status` — configure a dedicated suggestion channel, staff role, and anonymous submissions; review suggestions and inspect their status/history.
- `/giveaway start|end|reroll|list|config` — manage free-entry giveaways with persistent entry buttons, automatic expiry, and winner history.

`/ban`, `/kick`, and `/say` can only be executed by Discord user IDs listed in `OWNER_IDS`; server administrator and ownership roles do not bypass this check. Put multiple numeric IDs in that variable separated by commas. For `/say`, the message is required and limited to 2,000 characters. Mention parsing is disabled by default; enabling it requires explicit authorization. The bot needs permission to send in the destination channel.

Suggestion setup and configuration require Manage Server. Configure a staff role with `/suggestion config`; only that role, a server owner, or a member with Manage Server can approve or reject. Anonymous mode hides submitter identity from public posts while retaining the author ID in the private SQLite audit record. Suggestion posts require SPARTIAN to have View Channel, Send Messages, Embed Links, and Read Message History in the selected channel.

Giveaway commands require Manage Server. Set the dedicated channel with `/giveaway config channel:#giveaways`; the bot needs View Channel, Send Messages, Embed Links, and Read Message History there. The saved defaults are 1,440 minutes and one winner; update them with `/giveaway config default_duration_minutes:... default_winners:...`. Start with `/giveaway start prize:...`, optionally overriding duration (minutes, 1–10,080) and winner count (1–20). `/giveaway end` selects winners immediately, `/giveaway reroll` excludes previous winners when other entrants are available, and `/giveaway list` shows recent records and results. Entries are limited to one per Discord user. Giveaways are free-entry only; SPARTIAN does not handle payments, purchases, or invite verification.

## Requirements

- Node.js 24 LTS
- npm
- A new Discord application and bot token for SPARTIAN

## Local setup (Windows PowerShell)

Run these commands from the project folder:

1. Copy the example environment file and edit the local copy:

   ```powershell
   Copy-Item .\.env.example .\.env
   notepad .\.env
   ```

   Set `DISCORD_TOKEN`, `CLIENT_ID`, and `OWNER_IDS`. To find your user ID, enable Developer Mode in Discord, then right-click your profile and choose **Copy User ID**. For multiple owners, use comma-separated IDs. Keep `GUILD_ID` set to your test server for quick development command updates; leave it empty to register commands globally.

2. Install the exact locked dependencies:

   ```powershell
   npm.cmd ci
   ```

3. Register slash commands and start SPARTIAN locally:

   ```powershell
   npm.cmd run deploy:commands
   npm.cmd run dev
   ```

   For a production build, run `npm.cmd run build` followed by `npm.cmd start`.

## SQLite database

On startup, SPARTIAN creates `data/` if it is missing, opens `data/spartian.db`, enables foreign keys and WAL mode, and safely creates any missing tables. Existing tables and rows are not dropped. SQLite stores its database locally, so no database server, Docker, credentials, or extra service setup is needed.

The database file is ignored by Git. Back it up while the bot is stopped, or use SQLite's backup facilities for a live copy.

## Discord setup and security

Create a **new** Discord application for SPARTIAN. Do not reuse another bot's token or application. Invite it using the `bot` and `applications.commands` OAuth2 scopes, granting only the channel and moderation permissions needed by the commands you enable (such as Ban Members, Kick Members, Moderate Members, Manage Messages, Manage Nicknames, Manage Channels, Manage Roles, Add Reactions, Read Message History, View Audit Log, and Embed Links).

Custom AutoMod inspects message text to apply configured spam, link, prohibited-word, capitalization, and mention rules. Therefore, enable **Message Content Intent** in the Discord Developer Portal: open the SPARTIAN application, select **Bot**, then under **Privileged Gateway Intents** enable **Message Content Intent** and save changes. SPARTIAN also requests the standard `GuildMessages` intent. If Discord rejects the privileged intent, the bot logs close code `4014` with this setup instruction. AutoMod is disabled by default; configure rules and enable it with `/automod` after the intent is enabled.

- Welcome/goodbye events, automatic roles, and nickname-change logging require the privileged **Server Members Intent**. In the Developer Portal, open **Bot > Privileged Gateway Intents**, enable **Server Members Intent**, and save changes.
- Reaction roles use the standard `GuildMessageReactions` intent and require SPARTIAN to have **Manage Roles**, **Add Reactions**, and **Read Message History** in the relevant channels. The bot's highest role must be above each role it assigns.
- Tickets require **Manage Channels** to run `/ticket setup` and create private channels. SPARTIAN also needs **View Channel**, **Send Messages**, and **Read Message History** in ticket channels; grant **Attach Files** in the configured transcript channel. Configure a staff role and a private transcript log channel with `/ticket config`, then post a persistent panel with `/ticket panel`. `/ticket setup` creates a ticket category. Ticket configuration commands require **Manage Server**. Invite reward tickets collect proof for human staff review; SPARTIAN does not verify invites.
- Suggestions need a configured public channel and SPARTIAN's **View Channel**, **Send Messages**, **Embed Links**, and **Read Message History** permissions there. Run `/suggestion setup` to select the channel, `/suggestion config` to set the reviewer role and anonymous mode, and `/suggest` to submit. Votes, decisions, reviewer/reason/timestamps, and history persist in SQLite; `/suggestion status` shows a record and reports when its public post is unavailable.
- Giveaways need a configured public channel and SPARTIAN's **View Channel**, **Send Messages**, **Embed Links**, and **Read Message History** permissions there. `/giveaway config` and giveaway management require **Manage Server**. Entries, winners, reroll rounds, and pending announcements persist in SQLite; active giveaways are recovered after reconnect/restart and periodically checked for expiry. Winner announcements allow mentions only for the selected winners.
- Server audit logging uses `GuildModeration` and `GuildVoiceStates`; these are not privileged intent toggles. Invite SPARTIAN with **View Audit Log** to receive moderation audit events. The logging channel also needs **View Channel**, **Send Messages**, and **Embed Links**.
- Configuration commands require **Manage Server**; role configuration also requires **Manage Roles**. Server logging is disabled by default and sends only identifiers and event metadata, not message content, moderation reasons, or nickname values.
- Keep `.env` local; it is ignored by Git.
- Stage 1 utility commands require no API keys. QR images are generated locally. `/deco-search` uses the public Blikk decoration catalog and `/tinyurl` sends the supplied URL to TinyURL; both depend on those services being available.
- `/2fa` returns a time-based code ephemerally. Authenticator secrets and generated codes are sensitive; SPARTIAN does not store or log them. Only enter a secret if you trust the bot instance.
- Never share or commit Discord tokens.
- Use a separate test server and bot during development.
- Owner authorization uses Discord user IDs only and is checked in each protected command handler.

## Current scope

The project includes reliable startup/shutdown handling, validated configuration, structured logs, dynamic slash-command loading and deployment, the commands listed above, persistent SQLite moderation, tickets, suggestions, AutoMod, welcome/goodbye, role, reaction-role, and server-logging settings. Leveling, AI, and dashboards are not implemented.
