export const MAX_REMINDER_MS = 30 * 24 * 60 * 60 * 1000;

export function parseReminderDuration(input: string, now = Date.now()): number {
  const value = input.trim().toLowerCase();
  const match = /^(\d{1,5})\s*(s|sec|seconds?|m|min|minutes?|h|hours?|d|days?)$/.exec(value);
  if (!match) throw new Error("Use a duration like 10m, 2h, or 1d.");
  const amount = Number(match[1]);
  const unit = match[2]!;
  const multiplier = unit.startsWith("s") ? 1000 : unit.startsWith("m") ? 60_000 : unit.startsWith("h") ? 3_600_000 : 86_400_000;
  const milliseconds = amount * multiplier;
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 60_000) throw new Error("Reminders must be at least 1 minute in the future.");
  if (milliseconds > MAX_REMINDER_MS) throw new Error("Reminders can be scheduled up to 30 days ahead.");
  return now + milliseconds;
}
