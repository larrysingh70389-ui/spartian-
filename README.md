# SPARTIAN

A modular, all-in-one Discord bot built with TypeScript, Node.js 24, Discord.js, Zod, and SQLite.

## Current foundation

- Typed, validated environment configuration.
- Dynamic slash-command loading and deployment.
- Centralized interaction and process error handling.
- SQLite database initialization with foreign keys and WAL mode.
- Starter commands: `/ping`, `/help`, and owner-only `/say`.
- GitHub Actions CI for typecheck, tests, and production build.

## Requirements

- Node.js 24
- npm
- A Discord application and bot token

## Setup (Windows PowerShell)

```powershell
Copy-Item .env.example .env
notepad .env
npm.cmd ci
npm.cmd run deploy:commands
npm.cmd run dev
```

Set `DISCORD_TOKEN` and `CLIENT_ID`. Set `OWNER_IDS` to comma-separated Discord user IDs permitted to use owner-only commands. Set `GUILD_ID` while developing to register commands in one test server; leave it empty for global registration.

For production:

```powershell
npm.cmd run build
npm.cmd start
```

## Discord portal

Invite the bot with the `bot` and `applications.commands` OAuth2 scopes. The foundation requests only the Guilds intent. Add privileged intents only when a later feature actually requires them.

## Security

- Never commit `.env` or share your bot token.
- Owner-only commands check Discord user IDs from `OWNER_IDS`.
- The `/say` command disables all mention parsing.
- Do not put passwords, tokens, seed phrases, or private keys in bot commands.

## Project layout

```
src/
  commands/       Slash command modules
  database/       SQLite initialization
  config.ts       Validated environment
  index.ts        Bot entry point
  logger.ts       Structured console logger
scripts/
  deploy-commands.ts
tests/
  config.test.ts
```

## Development scripts

- `npm run dev` — run with automatic TypeScript reload.
- `npm run typecheck` — strict TypeScript validation.
- `npm test` — run Vitest.
- `npm run build` — compile to `dist/`.
- `npm run deploy:commands` — publish slash commands.
