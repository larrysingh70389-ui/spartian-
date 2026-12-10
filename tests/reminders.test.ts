import { describe, expect, it } from "vitest";
import { MAX_REMINDER_MS, parseReminderDuration } from "../src/utils/reminders.js";

describe("parseReminderDuration", () => {
  const now = 1_700_000_000_000;
  it("parses minute, hour and day durations", () => {
    expect(parseReminderDuration("10m", now)).toBe(now + 600_000);
    expect(parseReminderDuration("2h", now)).toBe(now + 7_200_000);
    expect(parseReminderDuration("1d", now)).toBe(now + 86_400_000);
  });
  it("accepts singular and plural units with whitespace", () => {
    expect(parseReminderDuration(" 5 minutes ", now)).toBe(now + 300_000);
    expect(parseReminderDuration("1 day", now)).toBe(now + 86_400_000);
  });
  it("rejects malformed, too-short and too-long durations", () => {
    expect(() => parseReminderDuration("tomorrow", now)).toThrow(/10m/);
    expect(() => parseReminderDuration("30s", now)).toThrow(/at least 1 minute/);
    expect(() => parseReminderDuration("31d", now)).toThrow(/30 days/);
    expect(() => parseReminderDuration("0m", now)).toThrow();
    expect(MAX_REMINDER_MS).toBe(30 * 86_400_000);
  });
});
