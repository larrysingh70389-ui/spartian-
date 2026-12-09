import { REST, Routes } from 'discord.js';
import { config } from '../src/config.js';
import { loadCommands } from '../src/commands/index.js';
import { commandsNeedUpdate } from '../src/commands/registration.js';
import { logger } from '../src/logger.js';

const rest = new REST({ version: '10' }).setToken(config.token);

const requiredCommandNames = [
  'help', 'ping', 'say', 'ban', 'kick', 'timeout', 'unban', 'untimeout',
  'warn', 'warnings', 'unwarn', 'clear', 'purge', 'softban', 'nickname',
  'lock', 'unlock', 'slowmode', 'modlogs', 'modstats', 'case', 'automod',
  'welcome', 'goodbye', 'autorole', 'reactionrole', 'logging',
  'ticket', 'suggest', 'suggestion', 'giveaway',
  'avatar', 'banner', 'userinfo', 'deco', 'deco-search',
  'binary', 'encrypt', 'decrypt', '2fa', 'figlet', 'math', 'calc',
  'qr', 'sanitize-url', 'query-link', 'tinyurl', 'thumbnail', 'enlarge'
];
const requiredAutoModSubcommands = [
  'enable', 'disable', 'status', 'config', 'spam', 'links', 'words',
  'caps', 'mentions', 'exemptions', 'punishment'
];
const requiredSubcommands: Record<string, string[]> = {
  welcome: ['enable', 'disable', 'config', 'test'],
  goodbye: ['enable', 'disable', 'config', 'test'],
  autorole: ['enable', 'disable', 'set', 'remove', 'status'],
  reactionrole: ['create', 'remove', 'list'],
  logging: ['enable', 'disable', 'config', 'test'],
  ticket: ['setup', 'panel', 'config', 'close', 'claim', 'reopen', 'add', 'remove', 'transcript'],
  suggestion: ['setup', 'config', 'approve', 'reject', 'status'],
  giveaway: ['start', 'end', 'reroll', 'list', 'config'],
  qr: ['crypto', 'esewa', 'paypal', 'text', 'upi', 'url']
};

function validatePayload(body: ReturnType<Awaited<ReturnType<typeof loadCommands>>[number]['data']['toJSON']>[]): void {
  const names = body.map(command => command.name);
  if (new Set(names).size !== names.length) throw new Error('Slash-command payload contains duplicate command names.');
  if (body.length > 100) throw new Error('Discord allows at most 100 application commands per scope.');

  const missingCommands = requiredCommandNames.filter(name => !names.includes(name));
  if (missingCommands.length > 0) {
    throw new Error(`Slash-command payload is missing required commands: ${missingCommands.join(', ')}.`);
  }

  for (const protectedName of ['ban', 'kick', 'say']) {
    const command = body.find(candidate => candidate.name === protectedName);
    if (command?.default_member_permissions != null) {
      throw new Error(`/${protectedName} must keep server-side OWNER_IDS authorization without a Discord permission pre-gate.`);
    }
  }

  const autoMod = body.find(command => command.name === 'automod');
  const autoModSubcommands = autoMod?.options?.filter(option => option.type === 1).map(option => option.name) ?? [];
  const missingSubcommands = requiredAutoModSubcommands.filter(name => !autoModSubcommands.includes(name));
  if (missingSubcommands.length > 0) {
    throw new Error(`/automod payload is missing subcommands: ${missingSubcommands.join(', ')}.`);
  }

  for (const [commandName, requiredSubcommandNames] of Object.entries(requiredSubcommands)) {
    const command = body.find(candidate => candidate.name === commandName);
    const subcommands = command?.options?.filter(option => option.type === 1).map(option => option.name) ?? [];
    const missing = requiredSubcommandNames.filter(name => !subcommands.includes(name));
    if (missing.length > 0) {
      throw new Error(`/${commandName} payload is missing subcommands: ${missing.join(', ')}.`);
    }
  }
}

try {
  const commands = await loadCommands();
  const body = commands.map(command => command.data.toJSON());
  validatePayload(body);
  const desiredNames = body.map(command => command.name);
  const bot = await rest.get(Routes.user()) as { id: string };
  if (bot.id !== config.clientId) {
    throw new Error(`CLIENT_ID (${config.clientId}) does not match bot user ID (${bot.id}).`);
  }
  const targetGuild = config.guildId
    ? await rest.get(Routes.guild(config.guildId)) as { id: string; name: string }
    : undefined;
  if (targetGuild && targetGuild.id !== config.guildId) {
    throw new Error('Discord returned a different guild than the configured GUILD_ID.');
  }

  const route = config.guildId
    ? Routes.applicationGuildCommands(config.clientId, config.guildId)
    : Routes.applicationCommands(config.clientId);
  logger.info('Discord slash-command deployment target verified', {
    scope: targetGuild ? 'guild' : 'global',
    guildId: targetGuild?.id,
    guildName: targetGuild?.name
  });

  const registered = await rest.get(route) as Array<Record<string, unknown>>;
  if (!Array.isArray(registered)) throw new Error('Discord returned an invalid slash-command list.');
  const registeredNames = registered.map(command => String(command.name ?? ''));
  const missingBeforeDeploy = desiredNames.filter(name => !registeredNames.includes(name));
  const extraBeforeDeploy = registeredNames.filter(name => !desiredNames.includes(name));
  logger.info('Discord slash-command comparison', {
    scope: config.guildId ? `guild:${config.guildId}` : 'global',
    registeredCount: registered.length,
    desiredCount: body.length,
    missing: missingBeforeDeploy,
    extra: extraBeforeDeploy
  });

  if (!commandsNeedUpdate(registered, body)) {
    logger.info('Discord confirmed slash commands are already up to date', {
      scope: config.guildId ? `guild:${config.guildId}` : 'global',
      count: body.length,
      commands: desiredNames,
      automodSubcommands: autoModSubcommands(body)
    });
    process.exitCode = 0;
  } else {
    await rest.put(route, { body });
  }

  const verified = await rest.get(route) as unknown;
  if (!Array.isArray(verified)) throw new Error('Discord returned an invalid slash-command list during post-deployment verification.');
  const confirmed = verified as Array<Record<string, unknown>>;
  if (commandsNeedUpdate(confirmed, body)) {
    const confirmedNames = confirmed.map(command => String(command.name ?? ''));
    const missing = desiredNames.filter(name => !confirmedNames.includes(name));
    throw new Error(`Discord post-deployment verification failed. Missing: ${missing.join(', ') || 'registered definitions differ from local definitions'}.`);
  }
  const globalCommands = targetGuild
    ? await rest.get(Routes.applicationCommands(config.clientId)) as Array<Record<string, unknown>>
    : confirmed;
  logger.info('Discord post-deployment command verification passed', {
    scope: targetGuild ? 'guild' : 'global',
    guildId: targetGuild?.id,
    guildName: targetGuild?.name,
    registeredCount: confirmed.length,
    commands: commandSummary(confirmed),
    globalCommandCount: globalCommands.length,
    globalCommands: commandSummary(globalCommands),
    automodSubcommands: autoModSubcommands(body)
  });
} catch (error) {
  logger.error('Slash command registration failed', {
    error: error instanceof Error ? error.message : String(error),
    status: typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined,
    code: typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
  });
  process.exitCode = 1;
}

function autoModSubcommands(
  body: ReturnType<Awaited<ReturnType<typeof loadCommands>>[number]['data']['toJSON']>[]
): string[] {
  const autoMod = body.find(command => command.name === 'automod');
  return autoMod?.options?.filter(option => option.type === 1).map(option => option.name) ?? [];
}

function commandSummary(commands: Array<Record<string, unknown>>): string[] {
  return commands.map(command => {
    const subcommands = Array.isArray(command.options)
      ? command.options
        .filter((option): option is Record<string, unknown> =>
          typeof option === 'object' && option !== null && 'type' in option && option.type === 1)
        .map(option => String(option.name))
      : [];
    return subcommands.length > 0
      ? `${String(command.name)} (${subcommands.join(', ')})`
      : String(command.name);
  });
}
