import { z } from "zod";

export const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1, "DISCORD_TOKEN is required"),
  CLIENT_ID: z.string().regex(/^\d{17,20}$/, "CLIENT_ID must be a Discord application ID"),
  OWNER_IDS: z.string().default(""),
  GUILD_ID: z.string().regex(/^\d{17,20}$/).optional().or(z.literal("")),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_PATH: z.string().default("./data/spartian.sqlite")
});
