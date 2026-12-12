import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api/http';
import * as http from '@/lib/api/http';
import {
  clearOrderWriteAttempts,
  existingOrderWriteId,
  hasPendingOrderWrite,
  OrderWriteUnconfirmedError,
  runOrderWrite,
} from '@/lib/api/orderWriteAttempt';
import { markSessionIdentity } from '@/lib/session/identityEpoch';
import { requestReturn } from '@/lib/api/services/commerce';
import { createSupportTicket } from '@/lib/api/services/support';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  };
}

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage(), sessionStorage: memoryStorage() });
  markSessionIdentity('buyer');
});

afterEach(() => {
  markSessionIdentity(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('order write recovery', () => {
  it.each(['return', 'ticket'] as const)('replays the exact %s after a lost response and a session remount', async (kind) => {
    const command = { note: 'The wrong item arrived', evidence: ['https://example.test/evidence'] };
    const submit = vi.fn<(value: typeof command, key: string) => Promise<string>>()
      .mockRejectedValueOnce(new ApiRequestError('Lost response', 408))
      .mockResolvedValueOnce('confirmed-record');

    await expect(runOrderWrite(kind, 'order-1', command, submit)).rejects.toBeInstanceOf(OrderWriteUnconfirmedError);
    expect(hasPendingOrderWrite(kind, 'order-1')).toBe(true);
    markSessionIdentity('buyer');
    await expect(runOrderWrite(kind, 'order-1', undefined, submit)).resolves.toBe('confirmed-record');
    expect(submit.mock.calls[1]).toEqual(submit.mock.calls[0]);
    expect(submit.mock.calls[0]?.[1]).toMatch(/^[a-f0-9-]{36}$/);
    expect(hasPendingOrderWrite(kind, 'order-1')).toBe(false);
  });

  it('coalesces simultaneous submits and prevents changing an unresolved command', async () => {
    const command = { note: 'original' };
    const submit = vi.fn<(value: typeof command, key: string) => Promise<string>>()
      .mockRejectedValue(new ApiRequestError('Server response lost', 502));
    await Promise.allSettled([
      runOrderWrite('return', 'order-1', command, submit),
      runOrderWrite('return', 'order-1', command, submit),
    ]);
    expect(submit).toHaveBeenCalledTimes(1);
    await expect(runOrderWrite('return', 'order-1', { note: 'changed' }, submit)).rejects.toBeInstanceOf(OrderWriteUnconfirmedError);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('allows correction after a definitive rejection', async () => {
    const submit = vi.fn<(value: { note: string }, key: string) => Promise<string>>()
      .mockRejectedValueOnce(new ApiRequestError('Invalid draft', 422))
      .mockResolvedValueOnce('new-return');
    await expect(runOrderWrite('return', 'order-1', { note: 'invalid' }, submit)).rejects.toThrow('Invalid draft');
    expect(hasPendingOrderWrite('return', 'order-1')).toBe(false);
    await expect(runOrderWrite('return', 'order-1', { note: 'corrected' }, submit)).resolves.toBe('new-return');
    expect(submit.mock.calls[1]?.[1]).not.toBe(submit.mock.calls[0]?.[1]);
  });

  it('rejects a late result after identity changes and clears only order attempts', async () => {
    let finish: (id: string) => void = () => {};
    const submit = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    const result = runOrderWrite('ticket', 'order-1', { note: 'private' }, submit);
    await Promise.resolve();
    expect(submit).toHaveBeenCalledOnce();
    window.sessionStorage.setItem('unrelated', 'keep');
    markSessionIdentity('other-buyer');
    clearOrderWriteAttempts();
    finish('original-owner-ticket');
    await expect(result).rejects.toThrow(/account changed/);
    expect(hasPendingOrderWrite('ticket', 'order-1')).toBe(false);
    expect(window.sessionStorage.length).toBe(1);
    expect(window.sessionStorage.getItem('unrelated')).toBe('keep');
  });

  it('only exposes the existing destination from a matching conflict for the current owner', async () => {
    const conflict = new ApiRequestError('Already open', 409, {
      code: 'RESOLUTION_ALREADY_OPEN', ticketId: 'existing-ticket',
    });
    const submit = vi.fn().mockRejectedValue(conflict);
    const command = { note: 'new request' };
    const failure = await runOrderWrite('ticket', 'order-1', command, submit).catch((error: unknown) => error);
    expect(existingOrderWriteId('ticket', failure)).toBe('existing-ticket');
    expect(existingOrderWriteId('return', failure)).toBeNull();
    expect(hasPendingOrderWrite('ticket', 'order-1')).toBe(false);

    let reject: (error: unknown) => void = () => {};
    const next = runOrderWrite('ticket', 'order-1', command, () =>
      new Promise<string>((_, onRejected) => { reject = onRejected; }),
    );
    await Promise.resolve();
    markSessionIdentity('other-buyer');
    reject(conflict);
    const lateFailure = await next.catch((error: unknown) => error);
    expect(lateFailure).toMatchObject({ message: expect.stringMatching(/account changed/) });
    expect(existingOrderWriteId('ticket', lateFailure)).toBeNull();
  });

  it('does not make a request if recovery storage is unavailable', async () => {
    const submit = vi.fn();
    vi.spyOn(window.sessionStorage, 'setItem').mockImplementationOnce(() => { throw new Error('Storage blocked'); });
    await expect(runOrderWrite('ticket', 'order-1', { note: 'draft' }, submit)).rejects.toThrow('Storage blocked');
    expect(submit).not.toHaveBeenCalled();
  });

  it('passes the actual key and order identity to both POST endpoints', async () => {
    const fetchJson = vi.spyOn(http, 'fetchJson')
      .mockResolvedValueOnce({ ok: true, returnCaseId: 'return-1', status: 'requested' })
      .mockResolvedValueOnce({
        ok: true,
        ticket: {
          id: 'ticket-1', orderId: 'order-1', topicId: 'order_issue', topicLabel: 'Order issue',
          details: 'Problem with the order', status: 'open', evidenceMediaUrls: [],
          createdAt: '2026-12-04T12:00:00Z', updatedAt: '2026-12-04T12:00:00Z',
        },
      });
    const returnInput = { reason: 'wrong_item' };
    await expect(runOrderWrite('return', 'order-1', returnInput, (input, key) =>
      requestReturn('order-1', input, key),
    )).resolves.toMatchObject({ returnCaseId: 'return-1' });
    await expect(runOrderWrite('ticket', 'order-1', {
      orderId: 'order-1', topicId: 'order_issue', topicLabel: 'Order issue', details: 'Problem with the order',
    }, createSupportTicket)).resolves.toMatchObject({ id: 'ticket-1', orderId: 'order-1' });

    expect(fetchJson.mock.calls[0]?.[0]).toBe('/orders/order-1/return-request');
    expect(fetchJson.mock.calls[1]?.[0]).toBe('/support/tickets');
    for (const [, init] of fetchJson.mock.calls) {
      expect(init?.method).toBe('POST');
      expect(new Headers(init?.headers).get('Idempotency-Key')).toMatch(/^[a-f0-9-]{36}$/);
    }
  });
});
