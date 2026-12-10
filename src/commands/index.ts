import { readdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { Command } from "./types.js";

const directory = fileURLToPath(new URL(".", import.meta.url));

export async function loadCommands(): Promise<Map<string, Command>> {
  const files = (await readdir(directory)).filter(
    (file) => /\.(ts|js)$/.test(file) && file !== "index.ts" && file !== "index.js" && file !== "types.ts" && file !== "types.js"
  );
  const commands = new Map<string, Command>();

  for (const file of files) {
    const module = await import(pathToFileURL(join(directory, file)).href) as { default?: Command };
    const command = module.default;
    if (!command) continue;
    const name = command.data.name;
    if (commands.has(name)) throw new Error(`Duplicate command registration: ${name}`);
    commands.set(name, command);
  }

  return commands;
}

export async function commandPayload(): Promise<RESTPostAPIChatInputApplicationCommandsJSONBody[]> {
  const commands = await loadCommands();
  return [...commands.values()].map((command) => command.data.toJSON());
}
