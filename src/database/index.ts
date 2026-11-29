import Database from 'better-sqlite3';
import { randomInt as secureRandomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

export const defaultDatabasePath = resolve(process.cwd(), 'data', 'spartian.db');

const migrations: Array<{ version: number; apply(database: Database.Database): void }> = [
  {
    version: 1,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS guild_settings (
          guild_id TEXT PRIMARY KEY,
          prefix TEXT NOT NULL DEFAULT '!',
          welcome_channel_id TEXT,
          log_channel_id TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS moderation_cases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL,
          target_user_id TEXT NOT NULL,
          moderator_user_id TEXT NOT NULL,
          action TEXT NOT NULL CHECK (action IN ('ban', 'kick', 'timeout', 'warn', 'unban')),
          reason TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS moderation_case_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          target_type TEXT NOT NULL CHECK (target_type IN ('user', 'channel', 'guild')),
          target_id TEXT NOT NULL,
          moderator_user_id TEXT NOT NULL,
          action TEXT NOT NULL CHECK (action IN (
            'ban', 'kick', 'unban', 'timeout', 'untimeout', 'warn', 'unwarn',
            'clear', 'purge', 'softban', 'nickname', 'lock', 'unlock', 'slowmode',
            'automod_warn', 'automod_delete', 'automod_timeout'
          )),
          reason TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS moderation_cases_guild_created_idx
          ON moderation_cases (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS moderation_case_records_guild_created_idx
          ON moderation_case_records (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS moderation_case_records_target_created_idx
          ON moderation_case_records (guild_id, target_type, target_id, created_at DESC);

        INSERT OR IGNORE INTO guild_settings (guild_id)
          SELECT DISTINCT guild_id FROM moderation_cases;
        INSERT OR IGNORE INTO moderation_case_records
          (id, guild_id, target_type, target_id, moderator_user_id, action, reason, created_at)
          SELECT id, guild_id, 'user', target_user_id, moderator_user_id, action,
                 COALESCE(reason, ''), created_at
          FROM moderation_cases;
      `);
    }
  },
  {
    version: 2,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS warnings (
          case_id INTEGER PRIMARY KEY REFERENCES moderation_case_records(id) ON DELETE CASCADE,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          target_user_id TEXT NOT NULL,
          moderator_user_id TEXT NOT NULL,
          reason TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          revoked_at TEXT,
          revoked_by TEXT
        );

        CREATE INDEX IF NOT EXISTS warnings_guild_target_created_idx
          ON warnings (guild_id, target_user_id, created_at DESC);
      `);
      database.exec(`
        INSERT OR IGNORE INTO warnings
          (case_id, guild_id, target_user_id, moderator_user_id, reason, created_at)
        SELECT id, guild_id, target_id, moderator_user_id, reason, created_at
        FROM moderation_case_records
        WHERE action = 'warn' AND target_type = 'user';
      `);
    }
  },
  {
    version: 3,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS automod_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          log_channel_id TEXT,
          spam_enabled INTEGER NOT NULL DEFAULT 0 CHECK (spam_enabled IN (0, 1)),
          spam_threshold INTEGER NOT NULL DEFAULT 6 CHECK (spam_threshold BETWEEN 2 AND 20),
          spam_window_seconds INTEGER NOT NULL DEFAULT 10 CHECK (spam_window_seconds BETWEEN 2 AND 60),
          links_enabled INTEGER NOT NULL DEFAULT 0 CHECK (links_enabled IN (0, 1)),
          allowed_domains_json TEXT NOT NULL DEFAULT '[]',
          blocked_domains_json TEXT NOT NULL DEFAULT '[]',
          words_enabled INTEGER NOT NULL DEFAULT 0 CHECK (words_enabled IN (0, 1)),
          prohibited_words_json TEXT NOT NULL DEFAULT '[]',
          caps_enabled INTEGER NOT NULL DEFAULT 0 CHECK (caps_enabled IN (0, 1)),
          caps_ratio REAL NOT NULL DEFAULT 0.85 CHECK (caps_ratio BETWEEN 0.5 AND 1.0),
          caps_min_length INTEGER NOT NULL DEFAULT 12 CHECK (caps_min_length BETWEEN 4 AND 100),
          mentions_enabled INTEGER NOT NULL DEFAULT 0 CHECK (mentions_enabled IN (0, 1)),
          mention_threshold INTEGER NOT NULL DEFAULT 5 CHECK (mention_threshold BETWEEN 2 AND 20),
          punishment TEXT NOT NULL DEFAULT 'warn' CHECK (punishment IN ('warn', 'delete', 'timeout')),
          timeout_seconds INTEGER NOT NULL DEFAULT 300 CHECK (timeout_seconds BETWEEN 5 AND 2419200),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS automod_exemptions (
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('role', 'channel')),
          entity_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (guild_id, entity_type, entity_id)
        );

        CREATE TABLE IF NOT EXISTS automod_action_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          rule TEXT NOT NULL CHECK (rule IN ('spam', 'links', 'words', 'caps', 'mentions')),
          punishment TEXT NOT NULL CHECK (punishment IN ('warn', 'delete', 'timeout')),
          details TEXT NOT NULL,
          case_id INTEGER NOT NULL REFERENCES moderation_case_records(id),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (guild_id, message_id, rule)
        );

        CREATE INDEX IF NOT EXISTS automod_action_logs_guild_created_idx
          ON automod_action_logs (guild_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS automod_action_logs_user_created_idx
          ON automod_action_logs (guild_id, user_id, created_at DESC);
      `);
    }
  },
  {
    version: 4,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS welcome_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          channel_id TEXT,
          message_template TEXT,
          embed_enabled INTEGER NOT NULL DEFAULT 0 CHECK (embed_enabled IN (0, 1)),
          image_url TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS goodbye_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          channel_id TEXT,
          message_template TEXT,
          embed_enabled INTEGER NOT NULL DEFAULT 0 CHECK (embed_enabled IN (0, 1)),
          image_url TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
    }
  },
  {
    version: 5,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS autorole_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS autorole_roles (
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          role_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (guild_id, role_id)
        );

        CREATE TABLE IF NOT EXISTS reaction_roles (
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          channel_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          emoji_key TEXT NOT NULL,
          emoji_display TEXT NOT NULL,
          role_id TEXT NOT NULL,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (guild_id, message_id, emoji_key)
        );

        CREATE INDEX IF NOT EXISTS autorole_roles_guild_idx
          ON autorole_roles (guild_id);
        CREATE INDEX IF NOT EXISTS reaction_roles_guild_message_idx
          ON reaction_roles (guild_id, message_id);
        CREATE INDEX IF NOT EXISTS reaction_roles_guild_role_idx
          ON reaction_roles (guild_id, role_id);
      `);
    }
  },
  {
    version: 6,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS logging_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
          channel_id TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS logging_categories (
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          category TEXT NOT NULL CHECK (category IN (
            'member_joins', 'member_leaves', 'message_edits', 'message_deletions',
            'bulk_deletions', 'role_changes', 'channel_changes', 'bans',
            'nicknames', 'moderation', 'voice'
          )),
          enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (guild_id, category)
        );

        CREATE INDEX IF NOT EXISTS logging_categories_guild_enabled_idx
          ON logging_categories (guild_id, enabled);
      `);
    }
  },
  {
    version: 7,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS ticket_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          staff_role_id TEXT,
          category_id TEXT,
          transcript_channel_id TEXT,
          owner_user_id TEXT,
          max_open_per_user INTEGER NOT NULL DEFAULT 3 CHECK (max_open_per_user BETWEEN 1 AND 10),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS tickets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id) ON DELETE CASCADE,
          channel_id TEXT UNIQUE,
          creator_user_id TEXT NOT NULL,
          category TEXT NOT NULL CHECK (category IN (
            'gw_claim', 'pj_claim', 'invite_rewards_claim', 'owner', 'report', 'support'
          )),
          reported_user_id TEXT,
          report_reason TEXT,
          status TEXT NOT NULL CHECK (status IN ('provisioning', 'open', 'closed')),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          closed_at TEXT,
          reopened_at TEXT
        );

        CREATE TABLE IF NOT EXISTS ticket_participants (
          ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL,
          added_by TEXT NOT NULL,
          added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (ticket_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS ticket_claims (
          ticket_id INTEGER PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
          staff_user_id TEXT NOT NULL,
          claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ticket_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
          guild_id TEXT NOT NULL,
          actor_user_id TEXT NOT NULL,
          action TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ticket_interactions (
          interaction_id TEXT PRIMARY KEY,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS tickets_guild_status_idx
          ON tickets (guild_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS tickets_creator_status_idx
          ON tickets (guild_id, creator_user_id, status);
        CREATE INDEX IF NOT EXISTS ticket_participants_user_idx
          ON ticket_participants (user_id, ticket_id);
        CREATE INDEX IF NOT EXISTS ticket_events_ticket_created_idx
          ON ticket_events (ticket_id, created_at, id);
      `);
    }
  },
  {
    version: 8,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS suggestion_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id),
          channel_id TEXT,
          staff_role_id TEXT,
          anonymous INTEGER NOT NULL DEFAULT 0 CHECK (anonymous IN (0, 1)),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS suggestions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id),
          channel_id TEXT NOT NULL,
          message_id TEXT UNIQUE,
          author_user_id TEXT NOT NULL,
          anonymous INTEGER NOT NULL CHECK (anonymous IN (0, 1)),
          content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'approved', 'rejected', 'unposted')),
          moderator_user_id TEXT,
          decision_reason TEXT,
          decided_at TEXT,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CHECK (
            (status IN ('approved', 'rejected') AND moderator_user_id IS NOT NULL AND decided_at IS NOT NULL)
            OR (status IN ('pending', 'unposted') AND moderator_user_id IS NULL AND decided_at IS NULL)
          )
        );

        CREATE TABLE IF NOT EXISTS suggestion_votes (
          suggestion_id INTEGER NOT NULL REFERENCES suggestions(id),
          user_id TEXT NOT NULL,
          vote TEXT NOT NULL CHECK (vote IN ('up', 'down')),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (suggestion_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS suggestion_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          suggestion_id INTEGER NOT NULL REFERENCES suggestions(id),
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id),
          actor_user_id TEXT NOT NULL,
          action TEXT NOT NULL CHECK (action IN (
            'created', 'posted', 'posting_failed', 'approved', 'rejected', 'vote_up', 'vote_down'
          )),
          details TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS suggestions_guild_status_created_idx
          ON suggestions (guild_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS suggestion_votes_user_idx
          ON suggestion_votes (user_id, suggestion_id);
        CREATE INDEX IF NOT EXISTS suggestion_history_suggestion_created_idx
          ON suggestion_history (suggestion_id, created_at, id);
      `);
    }
  },
  {
    version: 9,
    apply(database) {
      database.exec(`
        CREATE TABLE IF NOT EXISTS giveaway_settings (
          guild_id TEXT PRIMARY KEY REFERENCES guild_settings(guild_id),
          channel_id TEXT,
          default_duration_minutes INTEGER NOT NULL DEFAULT 1440
            CHECK (default_duration_minutes BETWEEN 1 AND 10080),
          default_winner_count INTEGER NOT NULL DEFAULT 1
            CHECK (default_winner_count BETWEEN 1 AND 20),
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS giveaways (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guild_id TEXT NOT NULL REFERENCES guild_settings(guild_id),
          channel_id TEXT NOT NULL,
          message_id TEXT UNIQUE,
          prize TEXT NOT NULL CHECK (length(prize) BETWEEN 1 AND 256),
          winner_count INTEGER NOT NULL CHECK (winner_count BETWEEN 1 AND 20),
          ends_at_ms INTEGER NOT NULL CHECK (ends_at_ms > 0),
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          ended_at TEXT,
          CHECK ((status = 'active' AND ended_at IS NULL) OR (status IN ('ended', 'cancelled') AND ended_at IS NOT NULL))
        );

        CREATE TABLE IF NOT EXISTS giveaway_entries (
          giveaway_id INTEGER NOT NULL REFERENCES giveaways(id),
          user_id TEXT NOT NULL,
          interaction_id TEXT NOT NULL UNIQUE,
          entered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (giveaway_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS giveaway_rounds (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          giveaway_id INTEGER NOT NULL REFERENCES giveaways(id),
          round_number INTEGER NOT NULL CHECK (round_number >= 1),
          reason TEXT NOT NULL CHECK (reason IN ('ended', 'expired', 'reroll')),
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          announcement_message_id TEXT UNIQUE,
          announced_at TEXT,
          UNIQUE (giveaway_id, round_number),
          CHECK ((announcement_message_id IS NULL AND announced_at IS NULL) OR
                 (announcement_message_id IS NOT NULL AND announced_at IS NOT NULL))
        );

        CREATE TABLE IF NOT EXISTS giveaway_winners (
          round_id INTEGER NOT NULL REFERENCES giveaway_rounds(id),
          user_id TEXT NOT NULL,
          position INTEGER NOT NULL CHECK (position >= 1),
          PRIMARY KEY (round_id, user_id),
          UNIQUE (round_id, position)
        );

        CREATE INDEX IF NOT EXISTS giveaways_guild_status_due_idx
          ON giveaways (guild_id, status, ends_at_ms);
        CREATE INDEX IF NOT EXISTS giveaway_entries_user_idx
          ON giveaway_entries (user_id, giveaway_id);
        CREATE INDEX IF NOT EXISTS giveaway_rounds_pending_announcement_idx
          ON giveaway_rounds (announced_at, id);
      `);
    }
  }
];

export type ModerationCaseInput = {
  guildId: string;
  targetType?: 'user' | 'channel' | 'guild';
  moderatorUserId: string;
  action:
    | 'ban' | 'kick' | 'unban' | 'timeout' | 'untimeout' | 'warn' | 'unwarn'
    | 'clear' | 'purge' | 'softban' | 'nickname' | 'lock' | 'unlock' | 'slowmode'
    | 'automod_warn' | 'automod_delete' | 'automod_timeout';
  reason: string;
} & (
  | { targetId: string; targetUserId?: string }
  | { targetId?: string; targetUserId: string }
);

export interface ModerationCaseRecord {
  id: number;
  guild_id: string;
  target_type: 'user' | 'channel' | 'guild';
  target_id: string;
  moderator_user_id: string;
  action: ModerationCaseInput['action'];
  reason: string;
  created_at: string;
}

export interface WarningRecord {
  case_id: number;
  target_user_id: string;
  moderator_user_id: string;
  reason: string;
  created_at: string;
}

export type AutoModPunishment = 'warn' | 'delete' | 'timeout';
export type AutoModRule = 'spam' | 'links' | 'words' | 'caps' | 'mentions';

export interface AutoModSettings {
  guildId: string;
  enabled: boolean;
  logChannelId: string | null;
  spamEnabled: boolean;
  spamThreshold: number;
  spamWindowSeconds: number;
  linksEnabled: boolean;
  allowedDomains: string[];
  blockedDomains: string[];
  wordsEnabled: boolean;
  prohibitedWords: string[];
  capsEnabled: boolean;
  capsRatio: number;
  capsMinLength: number;
  mentionsEnabled: boolean;
  mentionThreshold: number;
  punishment: AutoModPunishment;
  timeoutSeconds: number;
}

export interface AutoModExemption {
  guild_id: string;
  entity_type: 'role' | 'channel';
  entity_id: string;
  created_by: string;
  created_at: string;
}

export interface AutoModActionInput {
  guildId: string;
  channelId: string;
  userId: string;
  messageId: string;
  rule: AutoModRule;
  punishment: AutoModPunishment;
  details: string;
  moderatorUserId: string;
  reason: string;
}

export type GreetingKind = 'welcome' | 'goodbye';

export interface GreetingSettings {
  guildId: string;
  enabled: boolean;
  channelId: string | null;
  messageTemplate: string | null;
  embedEnabled: boolean;
  imageUrl: string | null;
}

export interface AutoRoleConfiguration {
  guildId: string;
  enabled: boolean;
  roleIds: string[];
}

export interface ReactionRoleRecord {
  guild_id: string;
  channel_id: string;
  message_id: string;
  emoji_key: string;
  emoji_display: string;
  role_id: string;
  created_by: string;
  created_at: string;
}

export const loggingCategoryNames = [
  'member_joins',
  'member_leaves',
  'message_edits',
  'message_deletions',
  'bulk_deletions',
  'role_changes',
  'channel_changes',
  'bans',
  'nicknames',
  'moderation',
  'voice'
] as const;

export type LoggingCategory = typeof loggingCategoryNames[number];

export interface LoggingConfiguration {
  guildId: string;
  enabled: boolean;
  channelId: string | null;
  categories: Record<LoggingCategory, boolean>;
}

interface AutoModSettingsRow {
  guild_id: string;
  enabled: number;
  log_channel_id: string | null;
  spam_enabled: number;
  spam_threshold: number;
  spam_window_seconds: number;
  links_enabled: number;
  allowed_domains_json: string;
  blocked_domains_json: string;
  words_enabled: number;
  prohibited_words_json: string;
  caps_enabled: number;
  caps_ratio: number;
  caps_min_length: number;
  mentions_enabled: number;
  mention_threshold: number;
  punishment: AutoModPunishment;
  timeout_seconds: number;
}

interface GreetingSettingsRow {
  guild_id: string;
  enabled: number;
  channel_id: string | null;
  message_template: string | null;
  embed_enabled: number;
  image_url: string | null;
}

let applicationDatabase: Database.Database | undefined;

function runMigrations(database: Database.Database): void {
  const currentVersion = database.pragma('user_version', { simple: true }) as number;
  const latestVersion = migrations[migrations.length - 1]?.version ?? 0;
  if (currentVersion > latestVersion) {
    throw new Error(`Database schema version ${currentVersion} is newer than supported version ${latestVersion}.`);
  }

  for (const migration of migrations) {
    if (migration.version <= currentVersion) continue;
    database.transaction(() => {
      migration.apply(database);
      database.pragma(`user_version = ${migration.version}`);
    })();
  }
}

export function openDatabase(databasePath = defaultDatabasePath): Database.Database {
  mkdirSync(dirname(databasePath), { recursive: true });
  const database = new Database(databasePath);

  try {
    database.pragma('foreign_keys = ON');
    database.pragma('journal_mode = WAL');
    runMigrations(database);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

export function initializeDatabase(databasePath = defaultDatabasePath): Database.Database {
  applicationDatabase = openDatabase(databasePath);
  return applicationDatabase;
}

export function getDatabase(): Database.Database {
  if (!applicationDatabase?.open) throw new Error('SQLite database has not been initialized.');
  return applicationDatabase;
}

export type TicketCategory =
  | 'gw_claim'
  | 'pj_claim'
  | 'invite_rewards_claim'
  | 'owner'
  | 'report'
  | 'support';

export interface TicketConfiguration {
  guildId: string;
  staffRoleId: string | null;
  categoryId: string | null;
  transcriptChannelId: string | null;
  ownerUserId: string | null;
  maxOpenPerUser: number;
}

export interface TicketRecord {
  id: number;
  guild_id: string;
  channel_id: string | null;
  creator_user_id: string;
  category: TicketCategory;
  reported_user_id: string | null;
  report_reason: string | null;
  status: 'provisioning' | 'open' | 'closed';
  created_at: string;
  closed_at: string | null;
  reopened_at: string | null;
  staff_user_id: string | null;
  claimed_at: string | null;
}

export function getTicketConfiguration(
  database: Database.Database,
  guildId: string
): TicketConfiguration {
  const row = database.prepare(`
    SELECT staff_role_id, category_id, transcript_channel_id, owner_user_id, max_open_per_user
    FROM ticket_settings WHERE guild_id = ?
  `).get(guildId) as {
    staff_role_id: string | null;
    category_id: string | null;
    transcript_channel_id: string | null;
    owner_user_id: string | null;
    max_open_per_user: number;
  } | undefined;
  return {
    guildId,
    staffRoleId: row?.staff_role_id ?? null,
    categoryId: row?.category_id ?? null,
    transcriptChannelId: row?.transcript_channel_id ?? null,
    ownerUserId: row?.owner_user_id ?? null,
    maxOpenPerUser: row?.max_open_per_user ?? 3
  };
}

export type TicketConfigurationUpdate = Partial<Omit<TicketConfiguration, 'guildId'>>;

export function updateTicketConfiguration(
  database: Database.Database,
  guildId: string,
  update: TicketConfigurationUpdate
): TicketConfiguration {
  const next = { ...getTicketConfiguration(database, guildId), ...update };
  database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(guildId);
    database.prepare(`
      INSERT INTO ticket_settings
        (guild_id, staff_role_id, category_id, transcript_channel_id, owner_user_id, max_open_per_user, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET
        staff_role_id = excluded.staff_role_id,
        category_id = excluded.category_id,
        transcript_channel_id = excluded.transcript_channel_id,
        owner_user_id = excluded.owner_user_id,
        max_open_per_user = excluded.max_open_per_user,
        updated_at = CURRENT_TIMESTAMP
    `).run(
      guildId,
      next.staffRoleId,
      next.categoryId,
      next.transcriptChannelId,
      next.ownerUserId,
      next.maxOpenPerUser
    );
  })();
  return next;
}

export function getTicket(database: Database.Database, ticketId: number): TicketRecord | undefined {
  return database.prepare(`
    SELECT t.id, t.guild_id, t.channel_id, t.creator_user_id, t.category,
           t.reported_user_id, t.report_reason, t.status, t.created_at, t.closed_at,
           t.reopened_at, c.staff_user_id, c.claimed_at
    FROM tickets t
    LEFT JOIN ticket_claims c ON c.ticket_id = t.id
    WHERE t.id = ?
  `).get(ticketId) as TicketRecord | undefined;
}

export function getTicketByChannel(
  database: Database.Database,
  guildId: string,
  channelId: string
): TicketRecord | undefined {
  return database.prepare(`
    SELECT t.id, t.guild_id, t.channel_id, t.creator_user_id, t.category,
           t.reported_user_id, t.report_reason, t.status, t.created_at, t.closed_at,
           t.reopened_at, c.staff_user_id, c.claimed_at
    FROM tickets t
    LEFT JOIN ticket_claims c ON c.ticket_id = t.id
    WHERE t.guild_id = ? AND t.channel_id = ?
  `).get(guildId, channelId) as TicketRecord | undefined;
}

export function listTicketParticipants(database: Database.Database, ticketId: number): string[] {
  return (database.prepare(
    'SELECT user_id FROM ticket_participants WHERE ticket_id = ? ORDER BY added_at, user_id'
  ).all(ticketId) as Array<{ user_id: string }>).map(row => row.user_id);
}

export interface TicketReservation {
  status: 'created' | 'duplicate' | 'limit';
  ticketId?: number;
  openCount?: number;
}

export function reserveTicket(
  database: Database.Database,
  entry: {
    interactionId: string;
    guildId: string;
    creatorUserId: string;
    category: TicketCategory;
    reportedUserId?: string;
    reportReason?: string;
  }
): TicketReservation {
  const reserve = database.transaction((input: typeof entry): TicketReservation => {
    const interaction = database.prepare(
      'INSERT OR IGNORE INTO ticket_interactions (interaction_id) VALUES (?)'
    ).run(input.interactionId);
    if (interaction.changes === 0) return { status: 'duplicate' };
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(input.guildId);
    const configRow = database.prepare(
      'SELECT max_open_per_user FROM ticket_settings WHERE guild_id = ?'
    ).get(input.guildId) as { max_open_per_user: number } | undefined;
    const countRow = database.prepare(`
      SELECT COUNT(*) AS open_count FROM tickets
      WHERE guild_id = ? AND creator_user_id = ? AND status IN ('provisioning', 'open')
    `).get(input.guildId, input.creatorUserId) as { open_count: number };
    if (countRow.open_count >= (configRow?.max_open_per_user ?? 3)) {
      return { status: 'limit', openCount: countRow.open_count };
    }

    const result = database.prepare(`
      INSERT INTO tickets
        (guild_id, creator_user_id, category, reported_user_id, report_reason, status)
      VALUES (?, ?, ?, ?, ?, 'provisioning')
    `).run(
      input.guildId,
      input.creatorUserId,
      input.category,
      input.reportedUserId ?? null,
      input.reportReason ?? null
    );
    const ticketId = Number(result.lastInsertRowid);
    database.prepare(
      'INSERT INTO ticket_participants (ticket_id, user_id, added_by) VALUES (?, ?, ?)'
    ).run(ticketId, input.creatorUserId, input.creatorUserId);
    database.prepare(`
      INSERT INTO ticket_events (ticket_id, guild_id, actor_user_id, action, details)
      VALUES (?, ?, ?, 'created', ?)
    `).run(ticketId, input.guildId, input.creatorUserId, input.category);
    return { status: 'created', ticketId };
  });
  return reserve.immediate(entry);
}

export function activateTicket(database: Database.Database, ticketId: number, channelId: string): void {
  const activate = database.transaction(() => {
    const ticket = getTicket(database, ticketId);
    if (!ticket || ticket.status !== 'provisioning') throw new Error('Ticket reservation is no longer active.');
    database.prepare(
      "UPDATE tickets SET channel_id = ?, status = 'open' WHERE id = ? AND status = 'provisioning'"
    ).run(channelId, ticketId);
    database.prepare(`
      INSERT INTO ticket_events (ticket_id, guild_id, actor_user_id, action, details)
      VALUES (?, ?, ?, 'opened', ?)
    `).run(ticketId, ticket.guild_id, ticket.creator_user_id, channelId);
  });
  activate.immediate();
}

export function cancelTicketReservation(database: Database.Database, ticketId: number): void {
  database.prepare("DELETE FROM tickets WHERE id = ? AND status = 'provisioning'").run(ticketId);
}

export function transitionTicket(
  database: Database.Database,
  ticketId: number,
  action: 'close' | 'reopen',
  actorUserId: string,
  interactionId: string
): boolean {
  const transition = database.transaction(() => {
    const seen = database.prepare(
      'INSERT OR IGNORE INTO ticket_interactions (interaction_id) VALUES (?)'
    ).run(interactionId);
    if (seen.changes === 0) return false;
    const ticket = getTicket(database, ticketId);
    const expected = action === 'close' ? 'open' : 'closed';
    if (!ticket || ticket.status !== expected) return false;
    if (action === 'reopen') {
      const settings = database.prepare(
        'SELECT max_open_per_user FROM ticket_settings WHERE guild_id = ?'
      ).get(ticket.guild_id) as { max_open_per_user: number } | undefined;
      const openCount = database.prepare(`
        SELECT COUNT(*) AS open_count FROM tickets
        WHERE guild_id = ? AND creator_user_id = ? AND status IN ('provisioning', 'open')
      `).get(ticket.guild_id, ticket.creator_user_id) as { open_count: number };
      if (openCount.open_count >= (settings?.max_open_per_user ?? 3)) return false;
    }
    database.prepare(`
      UPDATE tickets SET status = ?, closed_at = ?, reopened_at = ?
      WHERE id = ? AND status = ?
    `).run(
      action === 'close' ? 'closed' : 'open',
      action === 'close' ? new Date().toISOString() : ticket.closed_at,
      action === 'reopen' ? new Date().toISOString() : ticket.reopened_at,
      ticketId,
      expected
    );
    database.prepare(`
      INSERT INTO ticket_events (ticket_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, ?)
    `).run(ticketId, ticket.guild_id, actorUserId, action);
    return true;
  });
  return transition.immediate();
}

export function claimTicket(
  database: Database.Database,
  ticketId: number,
  staffUserId: string,
  interactionId: string
): 'claimed' | 'already_claimed' | 'duplicate' | 'not_open' {
  const claim = database.transaction(() => {
    const seen = database.prepare(
      'INSERT OR IGNORE INTO ticket_interactions (interaction_id) VALUES (?)'
    ).run(interactionId);
    if (seen.changes === 0) return 'duplicate' as const;
    const ticket = getTicket(database, ticketId);
    if (!ticket || ticket.status !== 'open') return 'not_open' as const;
    const result = database.prepare(
      'INSERT OR IGNORE INTO ticket_claims (ticket_id, staff_user_id) VALUES (?, ?)'
    ).run(ticketId, staffUserId);
    if (result.changes === 0) return 'already_claimed' as const;
    database.prepare(`
      INSERT INTO ticket_events (ticket_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, 'claimed')
    `).run(ticketId, ticket.guild_id, staffUserId);
    return 'claimed' as const;
  });
  return claim.immediate();
}

export function updateTicketParticipant(
  database: Database.Database,
  ticketId: number,
  userId: string,
  actorUserId: string,
  action: 'add' | 'remove',
  interactionId: string
): boolean {
  const update = database.transaction(() => {
    const seen = database.prepare(
      'INSERT OR IGNORE INTO ticket_interactions (interaction_id) VALUES (?)'
    ).run(interactionId);
    if (seen.changes === 0) return false;
    const ticket = getTicket(database, ticketId);
    if (!ticket || ticket.status === 'provisioning') return false;
    const result = action === 'add'
      ? database.prepare(`
        INSERT OR IGNORE INTO ticket_participants (ticket_id, user_id, added_by)
        VALUES (?, ?, ?)
      `).run(ticketId, userId, actorUserId)
      : database.prepare(
        'DELETE FROM ticket_participants WHERE ticket_id = ? AND user_id = ? AND user_id != ?'
      ).run(ticketId, userId, ticket.creator_user_id);
    if (result.changes === 0) return false;
    database.prepare(`
      INSERT INTO ticket_events (ticket_id, guild_id, actor_user_id, action, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      ticketId,
      ticket.guild_id,
      actorUserId,
      action === 'add' ? 'participant_added' : 'participant_removed',
      userId
    );
    return true;
  });
  return update.immediate();
}

export function recordModerationCase(
  database: Database.Database,
  entry: ModerationCaseInput
): number {
  const insertGuild = database.prepare(
    'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  );
  const insertCase = database.prepare(`
    INSERT INTO moderation_case_records
      (guild_id, target_type, target_id, moderator_user_id, action, reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertWarning = database.prepare(`
    INSERT INTO warnings (case_id, guild_id, target_user_id, moderator_user_id, reason)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertLegacyCase = database.prepare(`
    INSERT OR IGNORE INTO moderation_cases
      (id, guild_id, target_user_id, moderator_user_id, action, reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const transaction = database.transaction((caseEntry: ModerationCaseInput) => {
    const targetId = caseEntry.targetId ?? caseEntry.targetUserId;
    if (!targetId) throw new Error('A moderation case target ID is required.');
    insertGuild.run(caseEntry.guildId);
    const result = insertCase.run(
      caseEntry.guildId,
      caseEntry.targetType ?? 'user',
      targetId,
      caseEntry.moderatorUserId,
      caseEntry.action,
      caseEntry.reason
    );
    const caseId = Number(result.lastInsertRowid);
    if (caseEntry.action === 'warn' && (caseEntry.targetType ?? 'user') === 'user') {
      insertWarning.run(caseId, caseEntry.guildId, targetId, caseEntry.moderatorUserId, caseEntry.reason);
    }
    if (
      (caseEntry.targetType ?? 'user') === 'user'
      && ['ban', 'kick', 'unban', 'timeout', 'warn'].includes(caseEntry.action)
    ) {
      insertLegacyCase.run(
        caseId,
        caseEntry.guildId,
        targetId,
        caseEntry.moderatorUserId,
        caseEntry.action,
        caseEntry.reason
      );
    }
    return caseId;
  });

  return transaction(entry);
}

export function getModerationCase(
  database: Database.Database,
  guildId: string,
  caseId: number
): ModerationCaseRecord | undefined {
  return database.prepare(`
    SELECT id, guild_id, target_type, target_id, moderator_user_id, action, reason, created_at
    FROM moderation_case_records
    WHERE guild_id = ? AND id = ?
  `).get(guildId, caseId) as ModerationCaseRecord | undefined;
}

export function listModerationCases(
  database: Database.Database,
  guildId: string,
  targetUserId?: string,
  limit = 10
): ModerationCaseRecord[] {
  if (targetUserId) {
    return database.prepare(`
      SELECT id, guild_id, target_type, target_id, moderator_user_id, action, reason, created_at
      FROM moderation_case_records
      WHERE guild_id = ? AND target_type = 'user' AND target_id = ?
      ORDER BY id DESC LIMIT ?
    `).all(guildId, targetUserId, limit) as ModerationCaseRecord[];
  }
  return database.prepare(`
    SELECT id, guild_id, target_type, target_id, moderator_user_id, action, reason, created_at
    FROM moderation_case_records
    WHERE guild_id = ?
    ORDER BY id DESC LIMIT ?
  `).all(guildId, limit) as ModerationCaseRecord[];
}

export function listWarnings(
  database: Database.Database,
  guildId: string,
  targetUserId: string
): WarningRecord[] {
  return database.prepare(`
    SELECT case_id, target_user_id, moderator_user_id, reason, created_at
    FROM warnings
    WHERE guild_id = ? AND target_user_id = ? AND revoked_at IS NULL
    ORDER BY case_id DESC
  `).all(guildId, targetUserId) as WarningRecord[];
}

export function revokeWarning(
  database: Database.Database,
  guildId: string,
  caseId: number,
  moderatorUserId: string,
  reason: string
): number | undefined {
  const transaction = database.transaction(() => {
    const warning = database.prepare(`
      SELECT target_user_id
      FROM warnings
      WHERE guild_id = ? AND case_id = ? AND revoked_at IS NULL
    `).get(guildId, caseId) as { target_user_id: string } | undefined;
    if (!warning) return undefined;

    database.prepare(`
      UPDATE warnings
      SET revoked_at = CURRENT_TIMESTAMP, revoked_by = ?
      WHERE guild_id = ? AND case_id = ? AND revoked_at IS NULL
    `).run(moderatorUserId, guildId, caseId);

    return recordModerationCase(database, {
      guildId,
      targetId: warning.target_user_id,
      moderatorUserId,
      action: 'unwarn',
      reason
    });
  });

  return transaction();
}

export function getModerationStats(
  database: Database.Database,
  guildId: string
): Array<{ action: string; count: number }> {
  return database.prepare(`
    SELECT action, COUNT(*) AS count
    FROM moderation_case_records
    WHERE guild_id = ?
    GROUP BY action
    ORDER BY action
  `).all(guildId) as Array<{ action: string; count: number }>;
}

const storedStringListSchema = z.array(z.string().min(1).max(253)).max(100);

function parseStoredStringList(value: string, fieldName: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (error) {
    throw new Error(`Stored AutoMod ${fieldName} data is not valid JSON.`, { cause: error });
  }
  const result = storedStringListSchema.safeParse(parsed);
  if (!result.success) throw new Error(`Stored AutoMod ${fieldName} data is invalid.`);
  return result.data;
}

function mapAutoModSettings(row: AutoModSettingsRow): AutoModSettings {
  return {
    guildId: row.guild_id,
    enabled: row.enabled === 1,
    logChannelId: row.log_channel_id,
    spamEnabled: row.spam_enabled === 1,
    spamThreshold: row.spam_threshold,
    spamWindowSeconds: row.spam_window_seconds,
    linksEnabled: row.links_enabled === 1,
    allowedDomains: parseStoredStringList(row.allowed_domains_json, 'allowlist'),
    blockedDomains: parseStoredStringList(row.blocked_domains_json, 'blocklist'),
    wordsEnabled: row.words_enabled === 1,
    prohibitedWords: parseStoredStringList(row.prohibited_words_json, 'word list'),
    capsEnabled: row.caps_enabled === 1,
    capsRatio: row.caps_ratio,
    capsMinLength: row.caps_min_length,
    mentionsEnabled: row.mentions_enabled === 1,
    mentionThreshold: row.mention_threshold,
    punishment: row.punishment,
    timeoutSeconds: row.timeout_seconds
  };
}

function ensureAutoModSettings(database: Database.Database, guildId: string): void {
  database.prepare(
    'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
  database.prepare(
    'INSERT INTO automod_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
}

export function getAutoModSettings(database: Database.Database, guildId: string): AutoModSettings {
  const load = database.prepare(`
    SELECT guild_id, enabled, log_channel_id, spam_enabled, spam_threshold, spam_window_seconds,
           links_enabled, allowed_domains_json, blocked_domains_json, words_enabled,
           prohibited_words_json, caps_enabled, caps_ratio, caps_min_length, mentions_enabled,
           mention_threshold, punishment, timeout_seconds
    FROM automod_settings
    WHERE guild_id = ?
  `);
  let row = load.get(guildId) as AutoModSettingsRow | undefined;
  if (!row) {
    ensureAutoModSettings(database, guildId);
    row = load.get(guildId) as AutoModSettingsRow | undefined;
  }
  if (!row) throw new Error('AutoMod settings could not be loaded after initialization.');
  return mapAutoModSettings(row);
}

const autoModSettingsSchema = z.object({
  guildId: z.string().min(1),
  enabled: z.boolean(),
  logChannelId: z.string().min(1).nullable(),
  spamEnabled: z.boolean(),
  spamThreshold: z.number().int().min(2).max(20),
  spamWindowSeconds: z.number().int().min(2).max(60),
  linksEnabled: z.boolean(),
  allowedDomains: storedStringListSchema,
  blockedDomains: storedStringListSchema,
  wordsEnabled: z.boolean(),
  prohibitedWords: storedStringListSchema,
  capsEnabled: z.boolean(),
  capsRatio: z.number().min(0.5).max(1),
  capsMinLength: z.number().int().min(4).max(100),
  mentionsEnabled: z.boolean(),
  mentionThreshold: z.number().int().min(2).max(20),
  punishment: z.enum(['warn', 'delete', 'timeout']),
  timeoutSeconds: z.number().int().min(5).max(2419200)
});

export function updateAutoModSettings(
  database: Database.Database,
  settings: AutoModSettings
): AutoModSettings {
  const validated = autoModSettingsSchema.safeParse(settings);
  if (!validated.success) throw new Error('AutoMod settings failed validation.');
  ensureAutoModSettings(database, validated.data.guildId);
  database.prepare(`
    UPDATE automod_settings
    SET enabled = ?, log_channel_id = ?, spam_enabled = ?, spam_threshold = ?,
        spam_window_seconds = ?, links_enabled = ?, allowed_domains_json = ?,
        blocked_domains_json = ?, words_enabled = ?, prohibited_words_json = ?,
        caps_enabled = ?, caps_ratio = ?, caps_min_length = ?, mentions_enabled = ?,
        mention_threshold = ?, punishment = ?, timeout_seconds = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE guild_id = ?
  `).run(
    Number(validated.data.enabled),
    validated.data.logChannelId,
    Number(validated.data.spamEnabled),
    validated.data.spamThreshold,
    validated.data.spamWindowSeconds,
    Number(validated.data.linksEnabled),
    JSON.stringify(validated.data.allowedDomains),
    JSON.stringify(validated.data.blockedDomains),
    Number(validated.data.wordsEnabled),
    JSON.stringify(validated.data.prohibitedWords),
    Number(validated.data.capsEnabled),
    validated.data.capsRatio,
    validated.data.capsMinLength,
    Number(validated.data.mentionsEnabled),
    validated.data.mentionThreshold,
    validated.data.punishment,
    validated.data.timeoutSeconds,
    validated.data.guildId
  );
  return getAutoModSettings(database, validated.data.guildId);
}

export function listAutoModExemptions(database: Database.Database, guildId: string): AutoModExemption[] {
  return database.prepare(`
    SELECT guild_id, entity_type, entity_id, created_by, created_at
    FROM automod_exemptions
    WHERE guild_id = ?
    ORDER BY entity_type, entity_id
  `).all(guildId) as AutoModExemption[];
}

export function setAutoModExemption(
  database: Database.Database,
  input: {
    guildId: string;
    entityType: 'role' | 'channel';
    entityId: string;
    moderatorUserId: string;
    operation: 'add' | 'remove';
  }
): boolean {
  const transaction = database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(input.guildId);
    if (input.operation === 'add') {
      const result = database.prepare(`
        INSERT INTO automod_exemptions (guild_id, entity_type, entity_id, created_by)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(guild_id, entity_type, entity_id) DO NOTHING
      `).run(input.guildId, input.entityType, input.entityId, input.moderatorUserId);
      return result.changes > 0;
    }
    const result = database.prepare(`
      DELETE FROM automod_exemptions
      WHERE guild_id = ? AND entity_type = ? AND entity_id = ?
    `).run(input.guildId, input.entityType, input.entityId);
    return result.changes > 0;
  });
  return transaction();
}

export function recordAutoModAction(
  database: Database.Database,
  input: AutoModActionInput
): number | undefined {
  const transaction = database.transaction(() => {
    const existing = database.prepare(`
      SELECT id
      FROM automod_action_logs
      WHERE guild_id = ? AND message_id = ? AND rule = ?
    `).get(input.guildId, input.messageId, input.rule);
    if (existing) return undefined;

    const caseId = recordModerationCase(database, {
      guildId: input.guildId,
      targetId: input.userId,
      moderatorUserId: input.moderatorUserId,
      action: input.punishment === 'warn'
        ? 'warn'
        : input.punishment === 'delete'
          ? 'automod_delete'
          : 'automod_timeout',
      reason: input.reason
    });
    database.prepare(`
      INSERT INTO automod_action_logs
        (guild_id, channel_id, user_id, message_id, rule, punishment, details, case_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.guildId,
      input.channelId,
      input.userId,
      input.messageId,
      input.rule,
      input.punishment,
      input.details,
      caseId
    );
    return caseId;
  });
  return transaction();
}

export function hasAutoModAction(
  database: Database.Database,
  guildId: string,
  messageId: string,
  rule: AutoModRule
): boolean {
  return Boolean(database.prepare(`
    SELECT 1
    FROM automod_action_logs
    WHERE guild_id = ? AND message_id = ? AND rule = ?
  `).get(guildId, messageId, rule));
}

function greetingTable(kind: GreetingKind): string {
  return kind === 'welcome' ? 'welcome_settings' : 'goodbye_settings';
}

const greetingSettingsSchema = z.object({
  guildId: z.string().min(1).max(64),
  enabled: z.boolean(),
  channelId: z.string().min(1).max(64).nullable(),
  messageTemplate: z.string().min(1).max(2000).nullable(),
  embedEnabled: z.boolean(),
  imageUrl: z.string().url().max(2048).refine(value => value.startsWith('https://')).nullable()
});

function ensureGreetingSettings(database: Database.Database, guildId: string, kind: GreetingKind): void {
  database.prepare(
    'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
  database.prepare(
    `INSERT INTO ${greetingTable(kind)} (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING`
  ).run(guildId);
}

export function getGreetingSettings(
  database: Database.Database,
  guildId: string,
  kind: GreetingKind
): GreetingSettings {
  ensureGreetingSettings(database, guildId, kind);
  const row = database.prepare(`
    SELECT guild_id, enabled, channel_id, message_template, embed_enabled, image_url
    FROM ${greetingTable(kind)}
    WHERE guild_id = ?
  `).get(guildId) as GreetingSettingsRow | undefined;
  if (!row) throw new Error(`${kind} settings could not be loaded after initialization.`);
  return {
    guildId: row.guild_id,
    enabled: row.enabled === 1,
    channelId: row.channel_id,
    messageTemplate: row.message_template,
    embedEnabled: row.embed_enabled === 1,
    imageUrl: row.image_url
  };
}

export function updateGreetingSettings(
  database: Database.Database,
  guildId: string,
  kind: GreetingKind,
  patch: Partial<Omit<GreetingSettings, 'guildId'>>
): GreetingSettings {
  const update = database.transaction(() => {
    const current = getGreetingSettings(database, guildId, kind);
    const validated = greetingSettingsSchema.safeParse({ ...current, ...patch });
    if (!validated.success) throw new Error(`${kind} settings failed validation.`);
    const settings = validated.data;
    database.prepare(`
      UPDATE ${greetingTable(kind)}
      SET enabled = ?, channel_id = ?, message_template = ?, embed_enabled = ?,
          image_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ?
    `).run(
      Number(settings.enabled),
      settings.channelId,
      settings.messageTemplate,
      Number(settings.embedEnabled),
      settings.imageUrl,
      settings.guildId
    );
    return getGreetingSettings(database, guildId, kind);
  });
  return update();
}

function ensureAutoRoleSettings(database: Database.Database, guildId: string): void {
  database.prepare(
    'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
  database.prepare(
    'INSERT INTO autorole_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
}

export function getAutoRoleConfiguration(
  database: Database.Database,
  guildId: string
): AutoRoleConfiguration {
  ensureAutoRoleSettings(database, guildId);
  const row = database.prepare(
    'SELECT enabled FROM autorole_settings WHERE guild_id = ?'
  ).get(guildId) as { enabled: number } | undefined;
  if (!row) throw new Error('Autorole settings could not be loaded after initialization.');
  const roleRows = database.prepare(
    'SELECT role_id FROM autorole_roles WHERE guild_id = ? ORDER BY created_at, role_id'
  ).all(guildId) as Array<{ role_id: string }>;
  return {
    guildId,
    enabled: row.enabled === 1,
    roleIds: roleRows.map(role => role.role_id)
  };
}

export function setAutoRoleEnabled(
  database: Database.Database,
  guildId: string,
  enabled: boolean
): AutoRoleConfiguration {
  const update = database.transaction(() => {
    ensureAutoRoleSettings(database, guildId);
    database.prepare(`
      UPDATE autorole_settings
      SET enabled = ?, updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ?
    `).run(Number(enabled), guildId);
    return getAutoRoleConfiguration(database, guildId);
  });
  return update();
}

export function addAutoRole(
  database: Database.Database,
  guildId: string,
  roleId: string,
  createdBy: string
): boolean {
  const add = database.transaction(() => {
    ensureAutoRoleSettings(database, guildId);
    return database.prepare(`
      INSERT INTO autorole_roles (guild_id, role_id, created_by)
      VALUES (?, ?, ?)
      ON CONFLICT(guild_id, role_id) DO NOTHING
    `).run(guildId, roleId, createdBy).changes > 0;
  });
  return add();
}

export function removeAutoRole(
  database: Database.Database,
  guildId: string,
  roleId: string
): boolean {
  return database.prepare(
    'DELETE FROM autorole_roles WHERE guild_id = ? AND role_id = ?'
  ).run(guildId, roleId).changes > 0;
}

export function createReactionRole(
  database: Database.Database,
  input: Omit<ReactionRoleRecord, 'created_at'>
): boolean {
  const create = database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(input.guild_id);
    return database.prepare(`
      INSERT INTO reaction_roles
        (guild_id, channel_id, message_id, emoji_key, emoji_display, role_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, message_id, emoji_key) DO NOTHING
    `).run(
      input.guild_id,
      input.channel_id,
      input.message_id,
      input.emoji_key,
      input.emoji_display,
      input.role_id,
      input.created_by
    ).changes > 0;
  });
  return create();
}

export function getReactionRole(
  database: Database.Database,
  guildId: string,
  messageId: string,
  emojiKey: string
): ReactionRoleRecord | undefined {
  return database.prepare(`
    SELECT guild_id, channel_id, message_id, emoji_key, emoji_display, role_id, created_by, created_at
    FROM reaction_roles
    WHERE guild_id = ? AND message_id = ? AND emoji_key = ?
  `).get(guildId, messageId, emojiKey) as ReactionRoleRecord | undefined;
}

export function listReactionRoles(
  database: Database.Database,
  guildId: string
): ReactionRoleRecord[] {
  return database.prepare(`
    SELECT guild_id, channel_id, message_id, emoji_key, emoji_display, role_id, created_by, created_at
    FROM reaction_roles
    WHERE guild_id = ?
    ORDER BY created_at, message_id, emoji_key
  `).all(guildId) as ReactionRoleRecord[];
}

export function removeReactionRole(
  database: Database.Database,
  guildId: string,
  messageId: string,
  emojiKey: string
): boolean {
  return database.prepare(`
    DELETE FROM reaction_roles
    WHERE guild_id = ? AND message_id = ? AND emoji_key = ?
  `).run(guildId, messageId, emojiKey).changes > 0;
}

export function removeReactionRolesForMessages(
  database: Database.Database,
  guildId: string,
  messageIds: string[]
): number {
  if (messageIds.length === 0) return 0;
  const remove = database.prepare(
    'DELETE FROM reaction_roles WHERE guild_id = ? AND message_id = ?'
  );
  const transaction = database.transaction((ids: string[]) =>
    ids.reduce((count, messageId) => count + remove.run(guildId, messageId).changes, 0)
  );
  return transaction(messageIds);
}

export function removeReactionRolesForChannel(
  database: Database.Database,
  guildId: string,
  channelId: string
): number {
  return database.prepare(
    'DELETE FROM reaction_roles WHERE guild_id = ? AND channel_id = ?'
  ).run(guildId, channelId).changes;
}

function ensureLoggingConfiguration(database: Database.Database, guildId: string): void {
  database.prepare(
    'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
  database.prepare(
    'INSERT INTO logging_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
  ).run(guildId);
  const insertCategory = database.prepare(`
    INSERT INTO logging_categories (guild_id, category)
    VALUES (?, ?)
    ON CONFLICT(guild_id, category) DO NOTHING
  `);
  for (const category of loggingCategoryNames) insertCategory.run(guildId, category);
}

export function getLoggingConfiguration(
  database: Database.Database,
  guildId: string
): LoggingConfiguration {
  ensureLoggingConfiguration(database, guildId);
  const settings = database.prepare(
    'SELECT enabled, channel_id FROM logging_settings WHERE guild_id = ?'
  ).get(guildId) as { enabled: number; channel_id: string | null } | undefined;
  if (!settings) throw new Error('Server logging settings could not be loaded after initialization.');
  const rows = database.prepare(
    'SELECT category, enabled FROM logging_categories WHERE guild_id = ?'
  ).all(guildId) as Array<{ category: LoggingCategory; enabled: number }>;
  const categories = Object.fromEntries(
    loggingCategoryNames.map(category => [category, false])
  ) as Record<LoggingCategory, boolean>;
  for (const row of rows) categories[row.category] = row.enabled === 1;
  return {
    guildId,
    enabled: settings.enabled === 1,
    channelId: settings.channel_id,
    categories
  };
}

export function updateLoggingSettings(
  database: Database.Database,
  guildId: string,
  patch: { enabled?: boolean; channelId?: string | null }
): LoggingConfiguration {
  const update = database.transaction(() => {
    ensureLoggingConfiguration(database, guildId);
    const current = getLoggingConfiguration(database, guildId);
    const next = {
      enabled: patch.enabled ?? current.enabled,
      channelId: patch.channelId === undefined ? current.channelId : patch.channelId
    };
    if (next.channelId !== null && (next.channelId.length < 1 || next.channelId.length > 64)) {
      throw new Error('Logging channel ID failed validation.');
    }
    database.prepare(`
      UPDATE logging_settings
      SET enabled = ?, channel_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ?
    `).run(Number(next.enabled), next.channelId, guildId);
    return getLoggingConfiguration(database, guildId);
  });
  return update();
}

export function setLoggingCategory(
  database: Database.Database,
  guildId: string,
  category: LoggingCategory,
  enabled: boolean
): LoggingConfiguration {
  const update = database.transaction(() => {
    ensureLoggingConfiguration(database, guildId);
    database.prepare(`
      UPDATE logging_categories
      SET enabled = ?, updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ? AND category = ?
    `).run(Number(enabled), guildId, category);
    return getLoggingConfiguration(database, guildId);
  });
  return update();
}

export function closeDatabase(database: Database.Database): void {
  if (database === applicationDatabase) applicationDatabase = undefined;
  if (database.open) database.close();
}

export interface SuggestionConfiguration {
  guildId: string;
  channelId: string | null;
  staffRoleId: string | null;
  anonymous: boolean;
}

export interface SuggestionRecord {
  id: number;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  author_user_id: string;
  anonymous: number;
  content: string;
  status: 'pending' | 'approved' | 'rejected' | 'unposted';
  moderator_user_id: string | null;
  decision_reason: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface SuggestionHistoryRecord {
  action: string;
  actor_user_id: string;
  details: string;
  created_at: string;
}

export function getSuggestionConfiguration(
  database: Database.Database,
  guildId: string
): SuggestionConfiguration {
  const row = database.prepare(`
    SELECT channel_id, staff_role_id, anonymous
    FROM suggestion_settings WHERE guild_id = ?
  `).get(guildId) as {
    channel_id: string | null;
    staff_role_id: string | null;
    anonymous: number;
  } | undefined;
  return {
    guildId,
    channelId: row?.channel_id ?? null,
    staffRoleId: row?.staff_role_id ?? null,
    anonymous: row?.anonymous === 1
  };
}

export type SuggestionConfigurationUpdate = Partial<Omit<SuggestionConfiguration, 'guildId'>>;

export function updateSuggestionConfiguration(
  database: Database.Database,
  guildId: string,
  update: SuggestionConfigurationUpdate
): SuggestionConfiguration {
  const next = { ...getSuggestionConfiguration(database, guildId), ...update };
  database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(guildId);
    database.prepare(`
      INSERT INTO suggestion_settings (guild_id, channel_id, staff_role_id, anonymous, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET
        channel_id = excluded.channel_id,
        staff_role_id = excluded.staff_role_id,
        anonymous = excluded.anonymous,
        updated_at = CURRENT_TIMESTAMP
    `).run(guildId, next.channelId, next.staffRoleId, Number(next.anonymous));
  })();
  return next;
}

export function createSuggestion(
  database: Database.Database,
  input: {
    guildId: string;
    channelId: string;
    authorUserId: string;
    anonymous: boolean;
    content: string;
  }
): number {
  return database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(input.guildId);
    const result = database.prepare(`
      INSERT INTO suggestions (guild_id, channel_id, author_user_id, anonymous, content)
      VALUES (?, ?, ?, ?, ?)
    `).run(input.guildId, input.channelId, input.authorUserId, Number(input.anonymous), input.content);
    const suggestionId = Number(result.lastInsertRowid);
    database.prepare(`
      INSERT INTO suggestion_history (suggestion_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, 'created')
    `).run(suggestionId, input.guildId, input.authorUserId);
    return suggestionId;
  })();
}

export function attachSuggestionMessage(
  database: Database.Database,
  suggestionId: number,
  messageId: string
): boolean {
  return database.transaction(() => {
    const suggestion = getSuggestion(database, suggestionId);
    if (!suggestion || suggestion.status !== 'pending' || suggestion.message_id) return false;
    const result = database.prepare(
      'UPDATE suggestions SET message_id = ? WHERE id = ? AND message_id IS NULL AND status = \'pending\''
    ).run(messageId, suggestionId);
    if (result.changes === 0) return false;
    database.prepare(`
      INSERT INTO suggestion_history (suggestion_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, 'posted')
    `).run(suggestionId, suggestion.guild_id, suggestion.author_user_id);
    return true;
  })();
}

export function failSuggestionPosting(database: Database.Database, suggestionId: number): void {
  database.transaction(() => {
    const suggestion = getSuggestion(database, suggestionId);
    if (!suggestion || suggestion.status !== 'pending') return;
    database.prepare(
      "UPDATE suggestions SET status = 'unposted' WHERE id = ? AND status = 'pending'"
    ).run(suggestionId);
    database.prepare(`
      INSERT INTO suggestion_history (suggestion_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, 'posting_failed')
    `).run(suggestionId, suggestion.guild_id, suggestion.author_user_id);
  })();
}

export function getSuggestion(database: Database.Database, suggestionId: number): SuggestionRecord | undefined {
  return database.prepare('SELECT * FROM suggestions WHERE id = ?')
    .get(suggestionId) as SuggestionRecord | undefined;
}

export function getSuggestionByMessage(
  database: Database.Database,
  guildId: string,
  channelId: string,
  messageId: string
): SuggestionRecord | undefined {
  return database.prepare(`
    SELECT * FROM suggestions
    WHERE guild_id = ? AND channel_id = ? AND message_id = ?
  `).get(guildId, channelId, messageId) as SuggestionRecord | undefined;
}

export function getSuggestionVoteCounts(
  database: Database.Database,
  suggestionId: number
): { up: number; down: number } {
  const rows = database.prepare(`
    SELECT vote, COUNT(*) AS count
    FROM suggestion_votes WHERE suggestion_id = ? GROUP BY vote
  `).all(suggestionId) as Array<{ vote: 'up' | 'down'; count: number }>;
  return {
    up: rows.find(row => row.vote === 'up')?.count ?? 0,
    down: rows.find(row => row.vote === 'down')?.count ?? 0
  };
}

export type SuggestionVoteResult = 'created' | 'changed' | 'unchanged' | 'closed' | 'missing';

export function castSuggestionVote(
  database: Database.Database,
  suggestionId: number,
  userId: string,
  vote: 'up' | 'down'
): SuggestionVoteResult {
  return database.transaction(() => {
    const suggestion = getSuggestion(database, suggestionId);
    if (!suggestion) return 'missing';
    if (suggestion.status !== 'pending') return 'closed';
    const previous = database.prepare(
      'SELECT vote FROM suggestion_votes WHERE suggestion_id = ? AND user_id = ?'
    ).get(suggestionId, userId) as { vote: 'up' | 'down' } | undefined;
    if (previous?.vote === vote) return 'unchanged';
    database.prepare(`
      INSERT INTO suggestion_votes (suggestion_id, user_id, vote)
      VALUES (?, ?, ?)
      ON CONFLICT(suggestion_id, user_id) DO UPDATE SET
        vote = excluded.vote,
        updated_at = CURRENT_TIMESTAMP
    `).run(suggestionId, userId, vote);
    database.prepare(`
      INSERT INTO suggestion_history (suggestion_id, guild_id, actor_user_id, action)
      VALUES (?, ?, ?, ?)
    `).run(suggestionId, suggestion.guild_id, userId, vote === 'up' ? 'vote_up' : 'vote_down');
    return previous ? 'changed' : 'created';
  })();
}

export function decideSuggestion(
  database: Database.Database,
  suggestionId: number,
  guildId: string,
  moderatorUserId: string,
  decision: 'approved' | 'rejected',
  reason: string
): boolean {
  return database.transaction(() => {
    const suggestion = getSuggestion(database, suggestionId);
    if (!suggestion || suggestion.guild_id !== guildId || suggestion.status !== 'pending') return false;
    const result = database.prepare(`
      UPDATE suggestions
      SET status = ?, moderator_user_id = ?, decision_reason = ?, decided_at = CURRENT_TIMESTAMP
      WHERE id = ? AND guild_id = ? AND status = 'pending'
    `).run(decision, moderatorUserId, reason, suggestionId, guildId);
    if (result.changes === 0) return false;
    database.prepare(`
      INSERT INTO suggestion_history (suggestion_id, guild_id, actor_user_id, action, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(suggestionId, guildId, moderatorUserId, decision, reason);
    return true;
  })();
}

export function listSuggestionHistory(
  database: Database.Database,
  suggestionId: number
): SuggestionHistoryRecord[] {
  return database.prepare(`
    SELECT action, actor_user_id, details, created_at
    FROM suggestion_history WHERE suggestion_id = ? ORDER BY id
  `).all(suggestionId) as SuggestionHistoryRecord[];
}

export interface GiveawayConfiguration {
  guildId: string;
  channelId: string | null;
  defaultDurationMinutes: number;
  defaultWinnerCount: number;
}

export interface GiveawayRecord {
  id: number;
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  prize: string;
  winner_count: number;
  ends_at_ms: number;
  status: 'active' | 'ended' | 'cancelled';
  created_by: string;
  created_at: string;
  ended_at: string | null;
}

export interface GiveawayRoundRecord {
  id: number;
  giveaway_id: number;
  round_number: number;
  reason: 'ended' | 'expired' | 'reroll';
  created_at: string;
  announcement_message_id: string | null;
  announced_at: string | null;
}

export function getGiveawayConfiguration(
  database: Database.Database,
  guildId: string
): GiveawayConfiguration {
  const row = database.prepare(`
    SELECT channel_id, default_duration_minutes, default_winner_count
    FROM giveaway_settings WHERE guild_id = ?
  `).get(guildId) as {
    channel_id: string | null;
    default_duration_minutes: number;
    default_winner_count: number;
  } | undefined;
  return {
    guildId,
    channelId: row?.channel_id ?? null,
    defaultDurationMinutes: row?.default_duration_minutes ?? 1440,
    defaultWinnerCount: row?.default_winner_count ?? 1
  };
}

export type GiveawayConfigurationUpdate = Partial<Omit<GiveawayConfiguration, 'guildId'>>;

export function updateGiveawayConfiguration(
  database: Database.Database,
  guildId: string,
  update: GiveawayConfigurationUpdate
): GiveawayConfiguration {
  const next = { ...getGiveawayConfiguration(database, guildId), ...update };
  database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(guildId);
    database.prepare(`
      INSERT INTO giveaway_settings
        (guild_id, channel_id, default_duration_minutes, default_winner_count, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id) DO UPDATE SET
        channel_id = excluded.channel_id,
        default_duration_minutes = excluded.default_duration_minutes,
        default_winner_count = excluded.default_winner_count,
        updated_at = CURRENT_TIMESTAMP
    `).run(guildId, next.channelId, next.defaultDurationMinutes, next.defaultWinnerCount);
  })();
  return getGiveawayConfiguration(database, guildId);
}

export function createGiveaway(
  database: Database.Database,
  input: {
    guildId: string;
    channelId: string;
    prize: string;
    winnerCount: number;
    endsAtMs: number;
    createdBy: string;
  }
): number {
  return database.transaction(() => {
    database.prepare(
      'INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING'
    ).run(input.guildId);
    const result = database.prepare(`
      INSERT INTO giveaways (guild_id, channel_id, prize, winner_count, ends_at_ms, created_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      input.guildId,
      input.channelId,
      input.prize.trim(),
      input.winnerCount,
      input.endsAtMs,
      input.createdBy
    );
    return Number(result.lastInsertRowid);
  })();
}

export function getGiveaway(database: Database.Database, giveawayId: number): GiveawayRecord | undefined {
  return database.prepare('SELECT * FROM giveaways WHERE id = ?').get(giveawayId) as GiveawayRecord | undefined;
}

export function getGiveawayByMessage(
  database: Database.Database,
  guildId: string,
  channelId: string,
  messageId: string
): GiveawayRecord | undefined {
  return database.prepare(`
    SELECT * FROM giveaways
    WHERE guild_id = ? AND channel_id = ? AND message_id = ?
  `).get(guildId, channelId, messageId) as GiveawayRecord | undefined;
}

export function attachGiveawayMessage(
  database: Database.Database,
  giveawayId: number,
  messageId: string
): boolean {
  return database.prepare(`
    UPDATE giveaways SET message_id = ?
    WHERE id = ? AND status = 'active' AND message_id IS NULL
  `).run(messageId, giveawayId).changes === 1;
}

export function cancelGiveawayPosting(database: Database.Database, giveawayId: number): boolean {
  return database.prepare(`
    UPDATE giveaways SET status = 'cancelled', ended_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'active' AND message_id IS NULL
  `).run(giveawayId).changes === 1;
}

export function listGiveaways(
  database: Database.Database,
  guildId: string,
  status?: GiveawayRecord['status']
): GiveawayRecord[] {
  if (status) {
    return database.prepare(`
      SELECT * FROM giveaways WHERE guild_id = ? AND status = ? ORDER BY id DESC LIMIT 25
    `).all(guildId, status) as GiveawayRecord[];
  }
  return database.prepare(`
    SELECT * FROM giveaways WHERE guild_id = ? ORDER BY id DESC LIMIT 25
  `).all(guildId) as GiveawayRecord[];
}

export type GiveawayEntryResult = 'entered' | 'already_entered' | 'missing' | 'closed' | 'expired';

export function enterGiveaway(
  database: Database.Database,
  input: { giveawayId: number; guildId: string; channelId: string; messageId: string; userId: string; interactionId: string },
  nowMs = Date.now()
): GiveawayEntryResult {
  return database.transaction(() => {
    const giveaway = database.prepare(`
      SELECT id, status, ends_at_ms FROM giveaways
      WHERE id = ? AND guild_id = ? AND channel_id = ? AND message_id = ?
    `).get(input.giveawayId, input.guildId, input.channelId, input.messageId) as {
      id: number; status: GiveawayRecord['status']; ends_at_ms: number;
    } | undefined;
    if (!giveaway) return 'missing';
    if (giveaway.status !== 'active') return 'closed';
    if (giveaway.ends_at_ms <= nowMs) return 'expired';
    const result = database.prepare(`
      INSERT OR IGNORE INTO giveaway_entries (giveaway_id, user_id, interaction_id)
      VALUES (?, ?, ?)
    `).run(giveaway.id, input.userId, input.interactionId);
    return result.changes === 1 ? 'entered' : 'already_entered';
  })();
}

export interface GiveawayFinishResult {
  status: 'ended' | 'rerolled' | 'not_found' | 'not_active' | 'not_due';
  round?: GiveawayRoundRecord;
  winners?: string[];
}

export function finishGiveaway(
  database: Database.Database,
  giveawayId: number,
  mode: 'manual' | 'expiry' | 'reroll',
  nowMs = Date.now(),
  random: (maxExclusive: number) => number = secureRandomInt
): GiveawayFinishResult {
  return database.transaction((): GiveawayFinishResult => {
    const giveaway = database.prepare('SELECT * FROM giveaways WHERE id = ?').get(giveawayId) as GiveawayRecord | undefined;
    if (!giveaway) return { status: 'not_found' };
    if (mode === 'reroll') {
      if (giveaway.status !== 'ended') return { status: 'not_active' };
    } else {
      if (giveaway.status !== 'active') return { status: 'not_active' };
      if (mode === 'expiry' && giveaway.ends_at_ms > nowMs) return { status: 'not_due' };
      const transitioned = database.prepare(`
        UPDATE giveaways SET status = 'ended', ended_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'active'
      `).run(giveawayId);
      if (transitioned.changes !== 1) return { status: 'not_active' };
    }

    const roundNumberRow = database.prepare(`
      SELECT COALESCE(MAX(round_number), 0) + 1 AS next_round
      FROM giveaway_rounds WHERE giveaway_id = ?
    `).get(giveawayId) as { next_round: number };
    const roundNumber = roundNumberRow.next_round;
    let entrants = (database.prepare(`
      SELECT user_id FROM giveaway_entries WHERE giveaway_id = ? ORDER BY user_id
    `).all(giveawayId) as Array<{ user_id: string }>).map(row => row.user_id);
    const reason = mode === 'manual' ? 'ended' : mode === 'expiry' ? 'expired' : 'reroll';
    if (mode === 'reroll') {
      const priorWinners = new Set((database.prepare(`
        SELECT DISTINCT winner.user_id
        FROM giveaway_winners winner
        JOIN giveaway_rounds round ON round.id = winner.round_id
        WHERE round.giveaway_id = ?
      `).all(giveawayId) as Array<{ user_id: string }>).map(row => row.user_id));
      const nonWinners = entrants.filter(userId => !priorWinners.has(userId));
      if (nonWinners.length > 0) entrants = nonWinners;
    }
    for (let index = entrants.length - 1; index > 0; index -= 1) {
      const selected = Math.min(index, Math.max(0, random(index + 1)));
      [entrants[index], entrants[selected]] = [entrants[selected]!, entrants[index]!];
    }
    const winners = entrants.slice(0, giveaway.winner_count);
    const inserted = database.prepare(`
      INSERT INTO giveaway_rounds (giveaway_id, round_number, reason) VALUES (?, ?, ?)
    `).run(giveawayId, roundNumber, reason);
    const roundId = Number(inserted.lastInsertRowid);
    const insertWinner = database.prepare(`
      INSERT INTO giveaway_winners (round_id, user_id, position) VALUES (?, ?, ?)
    `);
    winners.forEach((userId, index) => insertWinner.run(roundId, userId, index + 1));
    const round = database.prepare('SELECT * FROM giveaway_rounds WHERE id = ?').get(roundId) as GiveawayRoundRecord;
    return { status: mode === 'reroll' ? 'rerolled' : 'ended', round, winners };
  })();
}

export function listDueGiveaways(database: Database.Database, nowMs = Date.now()): GiveawayRecord[] {
  return database.prepare(`
    SELECT * FROM giveaways
    WHERE status = 'active' AND ends_at_ms <= ? AND message_id IS NOT NULL
    ORDER BY ends_at_ms, id
  `).all(nowMs) as GiveawayRecord[];
}

export function listActiveGiveaways(database: Database.Database): GiveawayRecord[] {
  return database.prepare(`
    SELECT * FROM giveaways
    WHERE status = 'active' AND message_id IS NOT NULL
    ORDER BY ends_at_ms, id
  `).all() as GiveawayRecord[];
}

export function cancelUnlinkedActiveGiveaways(database: Database.Database): number {
  return database.prepare(`
    UPDATE giveaways SET status = 'cancelled', ended_at = CURRENT_TIMESTAMP
    WHERE status = 'active' AND message_id IS NULL
  `).run().changes;
}

export function listPendingGiveawayAnnouncements(database: Database.Database): Array<{
  round: GiveawayRoundRecord;
  giveaway: GiveawayRecord;
  winners: string[];
}> {
  const pending = database.prepare(`
    SELECT
      round.id AS round_id,
      round.giveaway_id AS round_giveaway_id,
      round.round_number,
      round.reason,
      round.created_at AS round_created_at,
      round.announcement_message_id,
      round.announced_at,
      giveaway.id AS giveaway_id,
      giveaway.guild_id,
      giveaway.channel_id,
      giveaway.message_id,
      giveaway.prize,
      giveaway.winner_count,
      giveaway.ends_at_ms,
      giveaway.status,
      giveaway.created_by,
      giveaway.created_at AS giveaway_created_at,
      giveaway.ended_at
    FROM giveaway_rounds round
    JOIN giveaways giveaway ON giveaway.id = round.giveaway_id
    WHERE round.announced_at IS NULL
    ORDER BY round.id
  `).all() as Array<{
    round_id: number;
    round_giveaway_id: number;
    round_number: number;
    reason: GiveawayRoundRecord['reason'];
    round_created_at: string;
    announcement_message_id: string | null;
    announced_at: string | null;
    giveaway_id: number;
    guild_id: string;
    channel_id: string;
    message_id: string | null;
    prize: string;
    winner_count: number;
    ends_at_ms: number;
    status: GiveawayRecord['status'];
    created_by: string;
    giveaway_created_at: string;
    ended_at: string | null;
  }>;
  return pending.map(row => ({
    round: {
      id: row.round_id,
      giveaway_id: row.round_giveaway_id,
      round_number: row.round_number,
      reason: row.reason,
      created_at: row.round_created_at,
      announcement_message_id: row.announcement_message_id,
      announced_at: row.announced_at
    },
    giveaway: {
      id: row.giveaway_id,
      guild_id: row.guild_id,
      channel_id: row.channel_id,
      message_id: row.message_id,
      prize: row.prize,
      winner_count: row.winner_count,
      ends_at_ms: row.ends_at_ms,
      status: row.status,
      created_by: row.created_by,
      created_at: row.giveaway_created_at,
      ended_at: row.ended_at
    },
    winners: (database.prepare(`
      SELECT winner.user_id FROM giveaway_winners winner
      WHERE winner.round_id = ? ORDER BY winner.position
    `).all(row.round_id) as Array<{ user_id: string }>).map(winner => winner.user_id)
  }));
}

export function markGiveawayAnnouncement(
  database: Database.Database,
  roundId: number,
  messageId: string
): boolean {
  return database.prepare(`
    UPDATE giveaway_rounds
    SET announcement_message_id = ?, announced_at = CURRENT_TIMESTAMP
    WHERE id = ? AND announced_at IS NULL
  `).run(messageId, roundId).changes === 1;
}

export function getGiveawayRoundWinners(
  database: Database.Database,
  giveawayId: number
): Array<{ round: GiveawayRoundRecord; winners: string[] }> {
  const rounds = database.prepare(`
    SELECT * FROM giveaway_rounds WHERE giveaway_id = ? ORDER BY round_number
  `).all(giveawayId) as GiveawayRoundRecord[];
  return rounds.map(round => ({
    round,
    winners: (database.prepare(`
      SELECT user_id FROM giveaway_winners WHERE round_id = ? ORDER BY position
    `).all(round.id) as Array<{ user_id: string }>).map(winner => winner.user_id)
  }));
}
