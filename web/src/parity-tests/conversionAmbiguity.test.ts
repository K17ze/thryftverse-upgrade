import { describe, expect, it } from 'vitest';
import { ApiRequestError, parseApiError } from '@/lib/api/http';
import { isOutcomeAmbiguous } from '@/lib/api/outcome';
import { markSessionIdentity, sessionEpoch, sessionIdentityIsCurrent } from '@/lib/session/identityEpoch';
import { saveUnresolvedConvertAttempt } from '@/components/wallet/convertAttemptStorage';

describe('financial recovery boundaries', () => {
  it('recognizes in-progress 409 codes in either supported API error envelope', () => {
    for (const details of [{ error: 'IDEMPOTENCY_IN_PROGRESS' }, { code: 'IDEMPOTENCY_IN_PROGRESS' }]) {
      const error = new ApiRequestError('Still processing', 409, details);
      expect(parseApiError(error).code).toBe('IDEMPOTENCY_IN_PROGRESS');
      expect(isOutcomeAmbiguous(error)).toBe(true);
    }
    expect(isOutcomeAmbiguous(new ApiRequestError('Insufficient balance', 409, { error: 'INSUFFICIENT_BALANCE' }))).toBe(false);
    expect(isOutcomeAmbiguous(new ApiRequestError('Not submitted', 0, { code: 'OFFLINE_WRITE_NOT_SUBMITTED' }))).toBe(false);
  });
  it('vetoes a delayed old-account result after logout/login, even to the same account', async () => {
    markSessionIdentity('owner-a');
    const captured = sessionEpoch();
    let resolve!: () => void;
    const response = new Promise<void>((done) => { resolve = done; });
    let receiptShown = false;
    const pending = response.then(() => { if (sessionIdentityIsCurrent('owner-a', captured)) receiptShown = true; });
    markSessionIdentity(null);
    markSessionIdentity('owner-a');
    resolve();
    await pending;
    expect(receiptShown).toBe(false);
    expect(sessionIdentityIsCurrent('owner-a', sessionEpoch())).toBe(true);
  });
  it('reports unavailable durable storage instead of pretending a retry marker was saved', () => {
    expect(() => saveUnresolvedConvertAttempt({ setItem() { throw new Error('Storage blocked'); } }, 'owner-a', {
      key: 'original', direction: 'ize_to_gbp', amount: 12, currency: 'GBP', status: 'unresolved',
    })).toThrow('Storage blocked');
  });
});
