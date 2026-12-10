import { REST, Routes } from "discord.js";
import { config } from "../src/config.js";
import { commandPayload } from "../src/commands/index.js";

const rest = new REST({ version: "10" }).setToken(config.DISCORD_TOKEN);
const payload = await commandPayload();

if (config.GUILD_ID) {
  await rest.put(Routes.applicationGuildCommands(config.CLIENT_ID, config.GUILD_ID), { body: payload });
  console.log(`Registered ${payload.length} guild commands in ${config.GUILD_ID}.`);
} else {
  await rest.put(Routes.applicationCommands(config.CLIENT_ID), { body: payload });
  console.log(`Registered ${payload.length} global commands.`);
}
