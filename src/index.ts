import { Client, Events, GatewayIntentBits, MessageFlags } from "discord.js";
import { config } from "./config.js";
import { closeDatabase } from "./database/index.js";
import { loadCommands } from "./commands/index.js";
import { logger } from "./logger.js";
import { startReminderScheduler, stopReminderScheduler } from "./services/reminder-scheduler.js";

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const commands = await loadCommands();

client.once(Events.ClientReady, (readyClient) => {
  logger.info("Spartian is online", { tag: readyClient.user.tag, commandCount: commands.size });
  startReminderScheduler(client);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  const command = commands.get(interaction.commandName);
  if (!command) {
    await interaction.reply({ content: "That command is not available right now.", flags: MessageFlags.Ephemeral });
    return;
  }
  try {
    await command.execute(interaction);
  } catch (error) {
    logger.error("Command execution failed", { command: interaction.commandName, error: String(error) });
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: "Something went wrong while running that command.", ephemeral: true });
    } else {
      await interaction.reply({ content: "Something went wrong while running that command.", ephemeral: true });
    }
  }
});

client.on(Events.Error, (error) => logger.error("Discord client error", { error: error.message }));
let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("Shutting down", { signal });
  stopReminderScheduler();
  client.destroy();
  closeDatabase();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => logger.error("Unhandled promise rejection", { reason: String(reason) }));
process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception", { error: error.message });
  void shutdown("uncaughtException");
});
await client.login(config.DISCORD_TOKEN);
