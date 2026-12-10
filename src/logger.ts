import { config } from "./config.js";

const levels = ["debug", "info", "warn", "error"] as const;
type LogLevel = (typeof levels)[number];

function shouldLog(level: LogLevel): boolean {
  return levels.indexOf(level) >= levels.indexOf(config.LOG_LEVEL);
}

function write(level: LogLevel, message: string, context?: unknown): void {
  if (!shouldLog(level)) return;
  const line = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(context === undefined ? {} : { context })
  };
  const output = JSON.stringify(line);
  if (level === "error") console.error(output);
  else if (level === "warn") console.warn(output);
  else console.log(output);
}

export const logger = {
  debug: (message: string, context?: unknown) => write("debug", message, context),
  info: (message: string, context?: unknown) => write("info", message, context),
  warn: (message: string, context?: unknown) => write("warn", message, context),
  error: (message: string, context?: unknown) => write("error", message, context)
};
