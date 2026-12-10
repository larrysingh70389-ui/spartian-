import { describe, expect, it } from "vitest";
import { envSchema } from "../src/env-schema.js";

describe("environment schema", () => {
  it("accepts valid required Discord configuration", () => {
    const result = envSchema.safeParse({
      DISCORD_TOKEN: "test-token",
      CLIENT_ID: "123456789012345678",
      OWNER_IDS: "123456789012345678"
    });
    expect(result.success).toBe(true);
  });

  it("rejects a missing token", () => {
    const result = envSchema.safeParse({ CLIENT_ID: "123456789012345678" });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed application ID", () => {
    const result = envSchema.safeParse({
      DISCORD_TOKEN: "test-token",
      CLIENT_ID: "not-an-id"
    });
    expect(result.success).toBe(false);
  });
});
