import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import {
  parseRefundAmountInput,
  validateRequestedRefundAmount,
  getStepInState,
  getReturnCaseStatusLabel,
  resolveSellerAbsenceNotice,
  isWithinReturnWindow,
  RETURN_WINDOW_DAYS,
} from '../utils/returnCase';
import { formatShortDate } from '../utils/dateFormat';
import { SELLER_RESPONSE_WINDOW_HOURS } from '../services/returnsApi';
import { useReturnCase } from '../hooks/useReturnCase';

// ── Realtime + service boundary for the live return-case hook ───────────────
type Envelope = { type: string; payload: unknown; timestamp: string };
const realtime = vi.hoisted(() => {
  const handlers = new Map<string, Array<(e: Envelope) => void>>();
  return {
    handlers,
    client: {
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      on: (topic: string, handler: (e: Envelope) => void) => {
        handlers.set(topic, [...(handlers.get(topic) ?? []), handler]);
        return () => handlers.set(topic, (handlers.get(topic) ?? []).filter((h) => h !== handler));
      },
    },
  };
});
const getOrderReturnCaseMock = vi.hoisted(() => vi.fn());
vi.mock('../platform/realtime/RealtimeProvider', () => ({
  useRealtimeSafe: () => ({ client: realtime.client, connectionState: 'connected' }),
}));
vi.mock('@react-navigation/native', () => ({ useFocusEffect: () => {} }));
vi.mock('../services/returnsApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/returnsApi')>()),
  getOrderReturnCase: (orderId: string) => getOrderReturnCaseMock(orderId),
}));

// ─────────────────────────────────────────────────────────────────────────────
// Refund depth — client-side validation for partial refund requests and the
// platform step-in affordance state. Mirrors the server-side bounds in
// backend/api/src/routes/returns.ts.
// ─────────────────────────────────────────────────────────────────────────────

describe('parseRefundAmountInput', () => {
  it('parses plain and currency-prefixed amounts', () => {
    expect(parseRefundAmountInput('12')).toBe(12);
    expect(parseRefundAmountInput('12.5')).toBe(12.5);
    expect(parseRefundAmountInput('£12.50')).toBe(12.5);
    expect(parseRefundAmountInput(' 12.99 ')).toBe(12.99);
  });

  it('returns null for empty or unparseable input', () => {
    expect(parseRefundAmountInput('')).toBeNull();
    expect(parseRefundAmountInput('   ')).toBeNull();
    expect(parseRefundAmountInput('abc')).toBeNull();
    expect(parseRefundAmountInput('£')).toBeNull();
  });
});

describe('validateRequestedRefundAmount', () => {
  const TOTAL = 56.7;

  it('accepts an amount equal to the paid total (full refund)', () => {
    expect(validateRequestedRefundAmount('56.70', TOTAL)).toEqual({
      amountGbp: 56.7,
      error: null,
    });
  });

  it('accepts a partial amount below the paid total', () => {
    expect(validateRequestedRefundAmount('20', TOTAL)).toEqual({
      amountGbp: 20,
      error: null,
    });
  });

  it('rejects amounts above the paid total', () => {
    const result = validateRequestedRefundAmount('60', TOTAL);
    expect(result.error).toBe('exceeds_total');
    expect(result.amountGbp).toBeNull();
  });

  it('rejects zero and negative amounts', () => {
    expect(validateRequestedRefundAmount('0', TOTAL).error).toBe('invalid');
    expect(validateRequestedRefundAmount('-5', TOTAL).error).toBe('invalid');
  });

  it('rejects a blank amount', () => {
    expect(validateRequestedRefundAmount('', TOTAL).error).toBe('required');
    expect(validateRequestedRefundAmount('   ', TOTAL).error).toBe('required');
  });

  it('rejects unparseable input', () => {
    expect(validateRequestedRefundAmount('abc', TOTAL).error).toBe('invalid');
  });
});

describe('getStepInState', () => {
  const windowMs = SELLER_RESPONSE_WINDOW_HOURS * 60 * 60 * 1000;
  const createdAt = new Date('2026-01-10T12:00:00.000Z');
  const eligibleAt = new Date(createdAt.getTime() + windowMs).toISOString();

  it('is pending while inside the seller response window', () => {
    const now = new Date(createdAt.getTime() + windowMs - 60_000);
    const result = getStepInState(
      { status: 'requested', stepInEligibleAt: eligibleAt },
      now,
    );
    expect(result.state).toBe('pending');
    expect(result.eligibleAt).toBe(eligibleAt);
  });

  it('is eligible once the window has elapsed', () => {
    const now = new Date(createdAt.getTime() + windowMs + 60_000);
    const result = getStepInState(
      { status: 'requested', stepInEligibleAt: eligibleAt },
      now,
    );
    expect(result.state).toBe('eligible');
  });

  it('is escalated when the case status is appealed', () => {
    const result = getStepInState({ status: 'appealed', stepInEligibleAt: null });
    expect(result.state).toBe('escalated');
  });

  it('is not applicable when the server provides no eligibility timestamp', () => {
    const result = getStepInState({ status: 'approved', stepInEligibleAt: null });
    expect(result.state).toBe('not_applicable');
  });
});

describe('getReturnCaseStatusLabel', () => {
  it('renders remedy_accepted with a refund remedy as processing, not confirmed', () => {
    // A refund remedy acceptance means the refund is approved — money moves
    // only when a refund execution succeeds and the case reaches
    // refund_confirmed.
    for (const proposedRemedy of ['full_refund', 'partial_refund'] as const) {
      expect(getReturnCaseStatusLabel({ status: 'remedy_accepted', proposedRemedy })).toBe(
        'Refund approved — processing',
      );
    }
  });

  it('renders remedy_accepted with a non-refund remedy as a plain acceptance', () => {
    expect(getReturnCaseStatusLabel({ status: 'remedy_accepted', proposedRemedy: 'replacement' })).toBe(
      'Remedy accepted',
    );
    expect(getReturnCaseStatusLabel({ status: 'remedy_accepted', proposedRemedy: null })).toBe(
      'Remedy accepted',
    );
  });

  it('keeps refund_confirmed as confirmed (only reachable via a succeeded refund)', () => {
    expect(getReturnCaseStatusLabel({ status: 'refund_confirmed', proposedRemedy: 'full_refund' })).toBe(
      'Refund confirmed',
    );
  });

  it('names a case whose facts are still incomplete by the evidence outstanding on it', () => {
    // 'Return under review' and 'Return requested — waiting for the seller' both describe a case
    // whose evidence is still being gathered as if it were not. Where a read states that a
    // request for more evidence stands unanswered on the case, the label names what is actually
    // outstanding, and it says the same thing to the reader who was asked and the reader who
    // asked, because both parties read this one line.
    for (const status of ['requested', 'evidence_review'] as const) {
      expect(getReturnCaseStatusLabel({ status, proposedRemedy: null }, { stated: true })).toBe(
        'Return waiting on the buyer’s evidence',
      );
    }

    // Nothing asked, the status label unchanged. A read that carried the answer as false and a read
    // that carried nothing at all render the same line: no fact, no claim.
    expect(getReturnCaseStatusLabel({ status: 'evidence_review', proposedRemedy: null })).toBe(
      'Return under review',
    );
    expect(getReturnCaseStatusLabel({ status: 'evidence_review', proposedRemedy: null }, { stated: false })).toBe(
      'Return under review',
    );
    expect(getReturnCaseStatusLabel({ status: 'requested', proposedRemedy: null })).toBe(
      'Return requested — waiting for the seller',
    );

    // An ask cannot stand on a case whose facts are closed, whatever a row carried beside it.
    expect(getReturnCaseStatusLabel({ status: 'approved', proposedRemedy: null }, { stated: true })).toBe(
      'Return approved',
    );
  });
});

describe('isWithinReturnWindow', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  it('is inside the window within RETURN_WINDOW_DAYS of delivery', () => {
    const deliveredAt = '2026-02-01T12:00:00.000Z';
    const now = new Date(new Date(deliveredAt).getTime() + (RETURN_WINDOW_DAYS - 1) * DAY_MS);
    expect(isWithinReturnWindow(deliveredAt, now)).toBe(true);
  });

  it('is outside the window once the deadline has passed', () => {
    const deliveredAt = '2026-02-01T12:00:00.000Z';
    const now = new Date(new Date(deliveredAt).getTime() + (RETURN_WINDOW_DAYS + 1) * DAY_MS);
    expect(isWithinReturnWindow(deliveredAt, now)).toBe(false);
  });

  it('defers to the server when deliveredAt is missing or unparseable', () => {
    expect(isWithinReturnWindow(null)).toBe(true);
    expect(isWithinReturnWindow('not-a-date')).toBe(true);
  });
});

describe('resolveSellerAbsenceNotice', () => {
  const windowMs = SELLER_RESPONSE_WINDOW_HOURS * 60 * 60 * 1000;
  const stalledAt = new Date('2026-01-10T12:00:00.000Z');
  const eligibleAt = new Date(stalledAt.getTime() + windowMs).toISOString();

  it('renders nothing when the seller is present or the counterparty was not resolved', () => {
    expect(
      resolveSellerAbsenceNotice({ sellerAway: null, stepInEligibleAt: eligibleAt }, 'pending'),
    ).toBeNull();
    expect(
      resolveSellerAbsenceNotice({ sellerAway: { active: false, until: null }, stepInEligibleAt: eligibleAt }, 'pending'),
    ).toBeNull();
    // A read that did not resolve the seller leaves the field out. Silence is the
    // correct treatment: the alternative is asserting a presence no row supports.
    expect(resolveSellerAbsenceNotice({ stepInEligibleAt: eligibleAt }, 'pending')).toBeNull();
  });

  it('renders nothing once the case no longer waits on the seller', () => {
    const away = { sellerAway: { active: true, until: '2026-01-15T09:00:00.000Z' } };
    expect(resolveSellerAbsenceNotice({ ...away, stepInEligibleAt: null }, 'not_applicable')).toBeNull();
    expect(resolveSellerAbsenceNotice({ ...away, stepInEligibleAt: eligibleAt }, 'escalated')).toBeNull();
  });

  it('states the absence and stops there when the seller is back before the escalation date', () => {
    const until = '2026-01-11T09:00:00.000Z';
    expect(
      resolveSellerAbsenceNotice({ sellerAway: { active: true, until }, stepInEligibleAt: eligibleAt }, 'pending'),
    ).toBe(`The seller is away until ${formatShortDate(until)}.`);
  });

  it('says the buyer need not wait when the absence outlasts the seller response window', () => {
    const until = '2026-01-20T09:00:00.000Z';
    const expected = `The seller is away until ${formatShortDate(until)} — you do not have to wait for them to come back.`;
    expect(
      resolveSellerAbsenceNotice({ sellerAway: { active: true, until }, stepInEligibleAt: eligibleAt }, 'pending'),
    ).toBe(expected);
    // The window has already elapsed: the escalation is available now, while the
    // seller is still away. This is the case the buyer would otherwise give up on.
    expect(
      resolveSellerAbsenceNotice({ sellerAway: { active: true, until }, stepInEligibleAt: eligibleAt }, 'eligible'),
    ).toBe(expected);
  });

  it('names an absence with no published return date as one', () => {
    expect(
      resolveSellerAbsenceNotice(
        { sellerAway: { active: true, until: null }, stepInEligibleAt: eligibleAt },
        'pending',
      ),
    ).toBe('The seller has paused their shop while they are away — you do not have to wait for them to come back.');
  });

  it('renders nothing when the published return date cannot be read', () => {
    // Better silent than a wrong date on a surface about someone else's plans.
    expect(
      resolveSellerAbsenceNotice(
        { sellerAway: { active: true, until: 'sometime after' }, stepInEligibleAt: eligibleAt },
        'pending',
      ),
    ).toBeNull();
  });
});

describe('useReturnCase — the other party\'s move arrives while the order is open', () => {
  const emit = (topic: string, type: string) =>
    (realtime.handlers.get(topic) ?? []).forEach((h) =>
      h({ type, payload: { returnCaseId: 'rc_1', toStatus: 'approved' }, timestamp: '2026-10-22T00:00:00.000Z' }));
  const flush = () => act(async () => { await Promise.resolve(); });

  let latest: ReturnType<typeof useReturnCase> | null = null;
  const Probe = ({ orderId }: { orderId?: string }) => {
    latest = useReturnCase(orderId);
    return null;
  };

  beforeEach(() => {
    realtime.handlers.clear();
    realtime.client.subscribe.mockClear();
    getOrderReturnCaseMock.mockReset();
    latest = null;
  });

  it('refetches the case from the server on a transition for this order, and only then', async () => {
    getOrderReturnCaseMock.mockResolvedValueOnce({ returnCase: { id: 'rc_1', status: 'requested' }, events: [] });
    await act(async () => { TestRenderer.create(React.createElement(Probe, { orderId: 'ORD_Mixed' })); });
    await flush();
    expect(getOrderReturnCaseMock).toHaveBeenCalledTimes(1);
    // The server lowercases topics, so the subscription matches what it publishes on.
    expect(realtime.client.subscribe).toHaveBeenCalledWith(['order:ord_mixed']);

    // Other traffic on the order topic, and other orders, change nothing.
    emit('order:ord_mixed', 'order.dispatch_extension_proposed');
    emit('order:ord_other', 'return_case.transitioned');
    await flush();
    expect(getOrderReturnCaseMock).toHaveBeenCalledTimes(1);

    // The event is a signal: the card shows what the server returns, not the frame.
    getOrderReturnCaseMock.mockResolvedValueOnce({ returnCase: { id: 'rc_1', status: 'approved' }, events: [] });
    emit('order:ord_mixed', 'return_case.transitioned');
    await flush();
    await flush();
    expect(getOrderReturnCaseMock).toHaveBeenCalledTimes(2);
    expect(latest?.returnCase?.status).toBe('approved');
  });

  it('subscribes to nothing until the order is known', async () => {
    await act(async () => { TestRenderer.create(React.createElement(Probe, {})); });
    expect(realtime.client.subscribe).not.toHaveBeenCalled();
    expect(getOrderReturnCaseMock).not.toHaveBeenCalled();
  });
});
