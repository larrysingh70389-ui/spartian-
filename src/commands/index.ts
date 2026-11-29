import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { SpartianCommand } from './types.js';

const commandDefinitionSchema = z.object({
  name: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  description: z.string().min(1).max(100),
  options: z.array(z.unknown()).optional()
}).passthrough();

function isCommand(value: unknown): value is SpartianCommand {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<SpartianCommand>;
  return typeof candidate.execute === 'function'
    && typeof candidate.data?.toJSON === 'function';
}

export async function loadCommands(): Promise<SpartianCommand[]> {
  const directory = fileURLToPath(new URL('.', import.meta.url));
  const extension = import.meta.url.endsWith('.ts') ? '.ts' : '.js';
  const files = (await readdir(directory))
    .filter(file => file.endsWith(extension) && file !== `index${extension}` && file !== `types${extension}`)
    .sort();
  const loaded: SpartianCommand[] = [];

  for (const file of files) {
    const module = await import(pathToFileURL(join(directory, file)).href) as Record<string, unknown>;
    for (const value of Object.values(module)) {
      if (!isCommand(value)) continue;
      commandDefinitionSchema.parse(value.data.toJSON());
      loaded.push(value);
    }
  }

  const names = loaded.map(command => command.data.name);
  if (new Set(names).size !== names.length) {
    throw new Error('Slash command names must be unique.');
  }
  if (loaded.length === 0) {
    throw new Error('No valid slash commands were discovered.');
  }

  return loaded;
}
