import { describe, expect, it } from 'vitest';
import { errorLogDetails } from '../src/error-details.js';

describe('interaction error details', () => {
  it('includes stack traces while redacting the configured secret', () => {
    const details = errorLogDetails(new Error('request failed with token-value'), 'token-value');
    expect(details.error).toBe('request failed with [REDACTED]');
    expect(details.stack).toContain('Error: request failed with [REDACTED]');
    expect(details.stack).not.toContain('token-value');
  });

  it('records non-Error failures without fabricating a stack', () => {
    expect(errorLogDetails('database unavailable', 'token-value')).toEqual({
      error: 'database unavailable'
    });
  });
});
