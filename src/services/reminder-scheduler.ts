import type { Client } from "discord.js";
import { database } from "../database/index.js";
import { logger } from "../logger.js";

interface DueReminder { id: number; user_id: string; message: string; remind_at: number; attempts: number; }
const dueQuery = database.prepare("SELECT id, user_id, message, remind_at, attempts FROM reminders WHERE status = 'pending' AND remind_at <= ? ORDER BY remind_at ASC LIMIT 25");
const markSent = database.prepare("UPDATE reminders SET status = 'sent', last_error = NULL WHERE id = ? AND status = 'pending'");
const retry = database.prepare("UPDATE reminders SET attempts = attempts + 1, status = CASE WHEN attempts + 1 >= 5 THEN 'failed' ELSE 'pending' END, remind_at = CASE WHEN attempts + 1 >= 5 THEN remind_at ELSE ? END, last_error = ? WHERE id = ? AND status = 'pending'");
let timer: ReturnType<typeof setInterval> | undefined;
let running = false;

export function startReminderScheduler(client: Client): void {
  if (timer) return;
  const processDue = async (): Promise<void> => {
    if (running || !client.isReady()) return;
    running = true;
    try {
      const due = dueQuery.all(Date.now()) as DueReminder[];
      for (const reminder of due) {
        try {
          const user = await client.users.fetch(reminder.user_id);
          await user.send({ content: `⏰ **Your Spartian reminder**\n${reminder.message}\n_Scheduled <t:${Math.floor(reminder.remind_at / 1000)}:R>._`, allowedMentions: { parse: [] } });
          markSent.run(reminder.id);
        } catch (error) {
          const attempts = reminder.attempts + 1;
          retry.run(Date.now() + 5 * 60 * 1000, String(error).slice(0, 500), reminder.id);
          logger.warn("Reminder delivery failed", { reminderId: reminder.id, attempts, willRetry: attempts < 5, error: String(error) });
        }
      }
    } catch (error) {
      logger.error("Reminder scheduler failed", { error: String(error) });
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void processDue(), 15_000);
  timer.unref?.();
  void processDue();
  logger.info("Reminder scheduler started", { intervalMs: 15_000 });
}

export function stopReminderScheduler(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
