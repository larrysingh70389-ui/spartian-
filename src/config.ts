import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1, "DISCORD_TOKEN is required"),
  CLIENT_ID: z.string().regex(/^\d{17,20}$/, "CLIENT_ID must be a Discord application ID"),
  OWNER_IDS: z.string().default(""),
  GUILD_ID: z.string().regex(/^\d{17,20}$/).optional().or(z.literal("")),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_PATH: z.string().default("./data/spartian.sqlite")
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `- ${issue.path.join(".")}: ${issue.message}`).join("\n");
  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const config = {
  ...parsed.data,
  OWNER_IDS: parsed.data.OWNER_IDS.split(",").map((id) => id.trim()).filter(Boolean)
};

export function isOwner(userId: string): boolean {
  return config.OWNER_IDS.includes(userId);
}

export { envSchema };
