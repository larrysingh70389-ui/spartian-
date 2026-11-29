export function errorLogDetails(error: unknown, secret?: string): { error: string; stack?: string } {
  const redact = (value: string) => secret ? value.split(secret).join('[REDACTED]') : value;
  if (!(error instanceof Error)) return { error: redact(String(error)) };
  return {
    error: redact(error.message),
    ...(error.stack ? { stack: redact(error.stack) } : {})
  };
}
