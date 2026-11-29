import {
  Client,
  Events,
  GatewayIntentBits,
  Partials,
  type RepliableInteraction
} from 'discord.js';
import { config } from './config.js';
import { loadCommands } from './commands/index.js';
import { createHelpEmbed } from './commands/help.js';
import { handleTicketInteraction } from './tickets/handler.js';
import { handleSuggestionInteraction } from './suggestions/handler.js';
import {
  clearScheduledGiveawayExpirations,
  handleGiveawayInteraction,
  processGiveawayLifecycle,
  scheduleActiveGiveaways
} from './giveaways/handler.js';
import { handleAutoModMessage } from './automod/handler.js';
import { handleMemberGoodbye, handleMemberWelcome } from './greetings/handler.js';
import { handleAutoRoleMember } from './roles/autorole.js';
import { handleReactionRoleAdd, handleReactionRoleRemove } from './roles/reaction-handler.js';
import {
  logAuditAction,
  logBanEvent,
  logBulkMessageDelete,
  logChannelCreate,
  logChannelDelete,
  logChannelUpdate,
  logMemberJoin,
  logMemberLeave,
  logMessageDelete,
  logMessageEdit,
  logNicknameChange,
  logRoleCreate,
  logRoleDelete,
  logRoleUpdate,
  logVoiceStateChange
} from './logging/handler.js';
import {
  closeDatabase,
  defaultDatabasePath,
  getDatabase,
  initializeDatabase,
  removeReactionRolesForChannel,
  removeReactionRolesForMessages
} from './database/index.js';
import { errorLogDetails } from './error-details.js';
import { logger } from './logger.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates,
    // Custom AutoMod inspects message text, so this privileged intent must be enabled in the Developer Portal.
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User]
});

let commandMap = new Map<string, Awaited<ReturnType<typeof loadCommands>>[number]>();
let shutdownPromise: Promise<void> | undefined;
let database: ReturnType<typeof initializeDatabase> | undefined;
let giveawayRecoveryTimer: NodeJS.Timeout | undefined;

async function reportInteractionError(interaction: RepliableInteraction, error: unknown): Promise<void> {
  const commandName = interaction.isChatInputCommand() ? interaction.commandName : undefined;
  const subcommandName = interaction.isChatInputCommand()
    ? interaction.options.getSubcommand(false) ?? undefined
    : undefined;
  const giveawayCustomId = interaction.isButton() && interaction.customId.startsWith('spartian:giveaway:')
    ? interaction.customId
    : undefined;
  const ticketContext = interaction.isStringSelectMenu() && interaction.customId === 'spartian:ticket:open'
    ? { ticketCustomId: interaction.customId, ticketCategory: interaction.values[0] }
    : interaction.isModalSubmit() && interaction.customId === 'spartian:ticket:report'
      ? { ticketCustomId: interaction.customId, ticketCategory: 'report' }
      : {};
  logger.error('Interaction failed', {
    interactionId: interaction.id,
    commandName,
    subcommandName,
    giveawayCustomId,
    ...ticketContext,
    ...errorLogDetails(error, config.token)
  });
  try {
    const response = {
      content: `Something went wrong while running that interaction. Reference: ${interaction.id}.`
    };
    if (interaction.deferred) {
      await interaction.editReply(response);
    } else if (interaction.replied) {
      await interaction.followUp({ ...response, ephemeral: true });
    } else {
      await interaction.reply({ ...response, ephemeral: true });
    }
  } catch (responseError) {
    logger.error('Failed to report interaction error to Discord', {
      interactionId: interaction.id,
      commandName,
      subcommandName,
      giveawayCustomId,
      ...ticketContext,
      ...errorLogDetails(responseError, config.token)
    });
  }
}

client.once(Events.ClientReady, readyClient => {
  logger.info('SPARTIAN is online', {
    tag: readyClient.user.tag,
    userId: readyClient.user.id,
    guildCount: readyClient.guilds.cache.size
  });
  scheduleActiveGiveaways(readyClient);
  void processGiveawayLifecycle(readyClient).catch(error => {
    logger.error('Giveaway recovery failed after Discord became ready', {
      error: error instanceof Error ? error.message : String(error)
    });
  });
  giveawayRecoveryTimer = setInterval(() => {
    void processGiveawayLifecycle(readyClient).catch(error => {
      logger.error('Periodic giveaway recovery failed', {
        error: error instanceof Error ? error.message : String(error)
      });
    });
  }, 30_000);
});

function dispatchServerLog(eventName: string, operation: Promise<unknown>): void {
  void operation.catch(error => {
    logger.error('Server logging event handler failed', {
      eventName,
      error: error instanceof Error ? error.message : String(error)
    });
  });
}

client.on(Events.ShardDisconnect, (closeEvent, shardId) => {
  if (closeEvent.code === 4014) {
    logger.error('Discord rejected a requested privileged intent. Enable Message Content Intent for AutoMod and Server Members Intent for greetings, automatic roles, and nickname events in the Discord Developer Portal under Bot > Privileged Gateway Intents.', {
      shardId,
      code: closeEvent.code
    });
    return;
  }
  logger.warn('Discord shard disconnected; reconnection will be attempted', {
    shardId,
    code: closeEvent.code,
    reason: closeEvent.reason
  });
});
client.on(Events.ShardReconnecting, shardId => logger.info('Reconnecting Discord shard', { shardId }));
client.on(Events.ShardResume, (shardId, replayedEvents) => {
  logger.info('Discord shard reconnected', { shardId, replayedEvents });
});
client.on(Events.ShardError, (error, shardId) => {
  logger.error('Discord shard error', { shardId, error: error.message });
});
client.on(Events.Error, error => logger.error('Discord client error', { error: error.message }));
client.on(Events.Warn, warning => logger.warn('Discord warning', { warning }));

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isButton() && interaction.customId.startsWith('spartian:help:')) {
    try {
      const category = interaction.customId.slice('spartian:help:'.length);
      await interaction.update({ embeds: [createHelpEmbed(category)] });
    } catch (error) {
      await reportInteractionError(interaction, error);
    }
    return;
  }
  try {
    if (await handleTicketInteraction(interaction)) return;
  } catch (error) {
    if (interaction.isRepliable()) await reportInteractionError(interaction, error);
    else {
      logger.error('Ticket interaction failed', {
        interactionId: interaction.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    return;
  }
  try {
    if (await handleSuggestionInteraction(interaction)) return;
  } catch (error) {
    if (interaction.isRepliable()) await reportInteractionError(interaction, error);
    else {
      logger.error('Suggestion interaction failed', {
        interactionId: interaction.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    return;
  }
  try {
    if (await handleGiveawayInteraction(interaction)) return;
  } catch (error) {
    if (interaction.isRepliable()) await reportInteractionError(interaction, error);
    else {
      logger.error('Giveaway interaction failed', {
        interactionId: interaction.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
    return;
  }
  if (!interaction.isChatInputCommand()) return;

  const command = commandMap.get(interaction.commandName);
  if (!command) {
    await reportInteractionError(interaction, new Error(`Unknown command: ${interaction.commandName}`));
    return;
  }

  try {
    await command.execute(interaction);
  } catch (error) {
    await reportInteractionError(interaction, error);
  }
});

client.on(Events.MessageCreate, message => {
  void handleAutoModMessage(message).catch(error => {
    logger.error('AutoMod message handler failed', {
      guildId: message.guildId,
      channelId: message.channelId,
      messageId: message.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
});

client.on(Events.GuildMemberUpdate, (oldMember, newMember) => {
  dispatchServerLog('guildMemberUpdate', logNicknameChange(oldMember, newMember));
});

client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
  dispatchServerLog('guildAuditLogEntryCreate', logAuditAction(entry, guild));
});

client.on(Events.GuildBanAdd, ban => {
  dispatchServerLog('guildBanAdd', logBanEvent(ban, 'ban'));
});

client.on(Events.GuildBanRemove, ban => {
  dispatchServerLog('guildBanRemove', logBanEvent(ban, 'unban'));
});

client.on(Events.GuildRoleCreate, role => {
  dispatchServerLog('roleCreate', logRoleCreate(role));
});

client.on(Events.GuildRoleUpdate, (oldRole, newRole) => {
  dispatchServerLog('roleUpdate', logRoleUpdate(oldRole, newRole));
});

client.on(Events.GuildRoleDelete, role => {
  dispatchServerLog('roleDelete', logRoleDelete(role));
});

client.on(Events.ChannelCreate, channel => {
  if ('guild' in channel) dispatchServerLog('channelCreate', logChannelCreate(channel));
});

client.on(Events.ChannelUpdate, (oldChannel, newChannel) => {
  if ('guild' in oldChannel && 'guild' in newChannel && 'name' in oldChannel && 'name' in newChannel) {
    dispatchServerLog('channelUpdate', logChannelUpdate(oldChannel, newChannel));
  }
});

client.on(Events.ChannelDelete, channel => {
  if ('guild' in channel) {
    dispatchServerLog('channelDelete', logChannelDelete(channel));
    try {
      removeReactionRolesForChannel(getDatabase(), channel.guild.id, channel.id);
    } catch (error) {
      logger.error('Failed to clean reaction-role mappings for a deleted channel', {
        guildId: channel.guild.id,
        channelId: channel.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
});

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  dispatchServerLog('voiceStateUpdate', logVoiceStateChange(oldState, newState));
});

client.on(Events.GuildMemberAdd, member => {
  void handleAutoRoleMember(member).catch(error => {
    logger.error('Automatic role handler failed', {
      guildId: member.guild.id,
      userId: member.user.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
  void handleMemberWelcome(member).catch(error => {
    logger.error('Welcome message delivery failed', {
      guildId: member.guild.id,
      userId: member.user.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
  dispatchServerLog('guildMemberAdd', logMemberJoin(member));
});

client.on(Events.MessageReactionAdd, (reaction, user) => {
  void handleReactionRoleAdd(reaction, user).catch(error => {
    logger.error('Reaction-role assignment failed', {
      messageId: reaction.message.id,
      userId: user.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
});

client.on(Events.MessageUpdate, (oldMessage, newMessage) => {
  dispatchServerLog('messageUpdate', logMessageEdit(oldMessage, newMessage));
});

client.on(Events.MessageDelete, message => {
  dispatchServerLog('messageDelete', logMessageDelete(message));
  if (!message.guildId) return;
  try {
    removeReactionRolesForMessages(getDatabase(), message.guildId, [message.id]);
  } catch (error) {
    logger.error('Failed to clean reaction-role mappings for a deleted message', {
      guildId: message.guildId,
      messageId: message.id,
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

client.on(Events.MessageBulkDelete, (messages, channel) => {
  dispatchServerLog('messageDeleteBulk', logBulkMessageDelete(messages, channel));
  try {
    removeReactionRolesForMessages(getDatabase(), channel.guild.id, [...messages.keys()]);
  } catch (error) {
    logger.error('Failed to clean reaction-role mappings for deleted messages', {
      guildId: channel.guild.id,
      channelId: channel.id,
      error: error instanceof Error ? error.message : String(error)
    });
  }
});

client.on(Events.MessageReactionRemove, (reaction, user) => {
  void handleReactionRoleRemove(reaction, user).catch(error => {
    logger.error('Reaction-role removal failed', {
      messageId: reaction.message.id,
      userId: user.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
});

client.on(Events.GuildMemberRemove, member => {
  void handleMemberGoodbye(member).catch(error => {
    logger.error('Goodbye message delivery failed', {
      guildId: member.guild.id,
      userId: member.user.id,
      error: error instanceof Error ? error.message : String(error)
    });
  });
  dispatchServerLog('guildMemberRemove', logMemberLeave(member));
});

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    if (exitCode !== 0) process.exitCode = exitCode;
    logger.warn('Shutting down SPARTIAN', { signal });
    if (giveawayRecoveryTimer) clearInterval(giveawayRecoveryTimer);
    clearScheduledGiveawayExpirations();
    client.destroy();
    if (database) {
      try {
        closeDatabase(database);
      } catch (error) {
        logger.error('SQLite database shutdown failed', {
          error: error instanceof Error ? error.message : String(error)
        });
        process.exitCode = 1;
      }
    }
  })();
  return shutdownPromise;
}

function requestShutdown(signal: string, exitCode = 0): void {
  void shutdown(signal, exitCode).catch(error => {
    logger.error('Graceful shutdown failed', {
      signal,
      error: error instanceof Error ? error.message : String(error)
    });
    process.exitCode = 1;
  });
}

process.on('SIGINT', () => requestShutdown('SIGINT'));
process.on('SIGTERM', () => requestShutdown('SIGTERM'));
process.on('unhandledRejection', reason => {
  logger.error('Unhandled promise rejection; shutting down', {
    reason: reason instanceof Error ? reason.message : String(reason)
  });
  requestShutdown('unhandledRejection', 1);
});
process.on('uncaughtException', error => {
  logger.error('Uncaught exception; shutting down', { error: error.message, stack: error.stack });
  requestShutdown('uncaughtException', 1);
});

async function main(): Promise<void> {
  try {
    const commands = await loadCommands();
    commandMap = new Map(commands.map(command => [command.data.name, command]));
    logger.info('Slash commands loaded', {
      count: commandMap.size,
      commands: [...commandMap.keys()].sort()
    });
    database = initializeDatabase();
    logger.info('SQLite database initialized', { path: defaultDatabasePath });
    await client.login(config.token);
  } catch (error) {
    logger.error('SPARTIAN startup failed', {
      error: error instanceof Error ? error.message : String(error)
    });
    await shutdown('startup-failure', 1);
  }
}

void main();
