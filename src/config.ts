import "dotenv/config";
import { envSchema } from "./env-schema.js";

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
