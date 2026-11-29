import 'dotenv/config';
import { z } from 'zod';

export const configSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  CLIENT_ID: z.string().regex(/^\d{17,20}$/),
  GUILD_ID: z.string().regex(/^\d{17,20}$/).optional().or(z.literal('')),
  OWNER_IDS: z.string()
    .transform(value => value.split(',').map(id => id.trim()))
    .refine(ids => ids.length > 0 && ids.every(id => /^\d{17,20}$/.test(id)), {
      message: 'Must contain one or more comma-separated Discord user IDs'
    })
    .transform(ids => [...new Set(ids)]),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info')
});

const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  token: parsed.data.DISCORD_TOKEN,
  clientId: parsed.data.CLIENT_ID,
  guildId: parsed.data.GUILD_ID || undefined,
  ownerIds: parsed.data.OWNER_IDS,
  nodeEnv: parsed.data.NODE_ENV,
  logLevel: parsed.data.LOG_LEVEL
};
