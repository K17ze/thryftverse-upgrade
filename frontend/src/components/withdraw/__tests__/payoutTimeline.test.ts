import { describe, expect, it } from 'vitest';
import type { PayoutRequestPayload } from '../../../services/walletApi';
import { buildPayoutTimeline } from '../withdrawViewModels';

const base: PayoutRequestPayload = {
  id: 'po_1',
  userId: 'u1',
  payoutAccountId: 1,
  amountGbp: 40,
  amountCurrency: 'GBP',
  money: null,
  status: 'requested',
  providerPayoutRef: null,
  failureReason: null,
  metadata: {},
  createdAt: '2026-10-01T09:00:00.000Z',
  updatedAt: '2026-10-01T09:00:00.000Z',
};

const shape = (item: PayoutRequestPayload) =>
  buildPayoutTimeline(item).map((s) => [s.key, s.state, s.at]);

describe('buildPayoutTimeline', () => {
  it('in processing, uses the provider transfer time for "sent" and leaves arrival open with no time', () => {
    expect(shape({
      ...base,
      status: 'processing',
      updatedAt: '2026-10-01T10:05:00.000Z',
      metadata: { providerExecution: { transferCreatedAt: '2026-10-01T10:00:00.000Z' } },
    })).toEqual([
      ['requested', 'complete', '2026-10-01T09:00:00.000Z'],
      ['sent', 'complete', '2026-10-01T10:00:00.000Z'],
      ['arrived', 'current', null],
    ]);
  });

  it('a paid request with no provider evidence does not borrow the paid time for "sent"', () => {
    const steps = buildPayoutTimeline({ ...base, status: 'paid', updatedAt: '2026-10-03T12:00:00.000Z' });
    expect(steps.find((s) => s.key === 'sent')?.at).toBeNull();
    expect(steps.find((s) => s.key === 'arrived')).toMatchObject({ state: 'complete', at: '2026-10-03T12:00:00.000Z' });
  });

  it('a failure before any transfer skips "sent" and states the funds were returned', () => {
    const steps = buildPayoutTimeline({ ...base, status: 'failed', updatedAt: '2026-10-02T08:00:00.000Z' });
    expect(steps.map((s) => s.key)).toEqual(['requested', 'failed']);
    expect(steps[1]).toMatchObject({ state: 'terminal_failure', detail: 'Returned to your available balance' });
  });
});
