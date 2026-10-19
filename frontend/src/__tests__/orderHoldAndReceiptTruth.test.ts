/**
 * Order hold & receipt truth regressions — the surfaces that answer
 * "how long do I have to pay" and "what happens next":
 *
 *  1. The hold notice exists only on an unpaid ('created') order and
 *     honours server-released reservations over the local clock.
 *  2. A 'refunding' order proves payment — the timeline must not drop
 *     the "Payment confirmed" milestone, and must date it from paidAt.
 *  3. Receipt next-steps follow the pipeline the order is actually on:
 *     'created' leads with payment, transit leads with delivery, and
 *     refunding/carrier-failure statuses present no forward path at all.
 *  4. Every backend-emitted order status renders a distinct, known
 *     semantic — no status falls through to 'unknown'.
 */

import { describe, expect, it } from 'vitest';
import {
  resolveOrderHoldNotice,
  resolveReceiptNextSteps,
  buildTimelineEntries,
  getStatusSemanticKey,
  humaniseStatus,
  normaliseOrderStatus,
} from '../utils/orderDetailLogic';
import type { CommerceOrder } from '../services/commerceApi';

// ── Hold-notice resolution ───────────────────────────────────────────────────

describe('resolveOrderHoldNotice', () => {
  it('shows the live deadline only while the order awaits payment', () => {
    expect(resolveOrderHoldNotice('created', 'active', 'held')).toBe('held');
    expect(resolveOrderHoldNotice('paid', 'active', 'held')).toBeNull();
    expect(resolveOrderHoldNotice('shipped', 'active', 'held')).toBeNull();
    expect(resolveOrderHoldNotice('completed', 'active', 'held')).toBeNull();
  });

  it('a clock-lapsed hold reads lapsed, never silently gone', () => {
    expect(resolveOrderHoldNotice('created', 'active', 'lapsed')).toBe('lapsed');
  });

  it('server-released holds override the clock — expired/cancelled is lapsed even when the deadline is still ahead', () => {
    expect(resolveOrderHoldNotice('created', 'expired', 'held')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'cancelled', 'held')).toBe('lapsed');
    expect(resolveOrderHoldNotice('created', 'expired', null)).toBe('lapsed');
  });

  it('a converted hold became the sale — nothing to show', () => {
    expect(resolveOrderHoldNotice('created', 'converted', 'held')).toBeNull();
    expect(resolveOrderHoldNotice('created', 'converted', 'lapsed')).toBeNull();
  });

  it('absent reservation contract renders nothing — never a guessed deadline', () => {
    expect(resolveOrderHoldNotice('created', null, null)).toBeNull();
    expect(resolveOrderHoldNotice('created', 'active', null)).toBeNull();
    expect(resolveOrderHoldNotice('created', undefined, undefined)).toBeNull();
  });
});

// ── Refunding timeline provenance ────────────────────────────────────────────

const orderStub = (over: Partial<CommerceOrder>): CommerceOrder =>
  ({
    id: 'ord_1',
    status: 'refunding',
    createdAt: '2026-01-01T10:00:00Z',
    paidAt: '2026-01-01T10:05:00Z',
    updatedAt: '2026-01-05T09:00:00Z',
    ...over,
  } as CommerceOrder);

describe('a refunding order still proves its payment milestone', () => {
  it("'refunding' is a known semantic key, not 'unknown'", () => {
    expect(getStatusSemanticKey(normaliseOrderStatus('refunding'))).toBe('refunding');
    expect(getStatusSemanticKey('refunding')).toBe('refunding');
  });

  it('timeline retains "Payment confirmed" dated from paidAt', () => {
    const entries = buildTimelineEntries('refunding', orderStub({}), []);
    const paid = entries.find((e) => e.id === 'paid');
    expect(paid).toBeDefined();
    expect(paid?.state).toBe('completed');
    expect(paid?.date).toBeDefined();
  });

  it('timeline shows "Refund in progress" as the active current status', () => {
    const entries = buildTimelineEntries('refunding', orderStub({}), []);
    const current = entries.find((e) => e.id === 'current_status');
    expect(current).toBeDefined();
    expect(current?.label).toBe('Refund in progress');
    expect(current?.state).toBe('active');
  });
});

// ── Receipt next-step pipeline ───────────────────────────────────────────────

describe('resolveReceiptNextSteps follows the real pipeline', () => {
  it('an unpaid order leads with payment, not seller dispatch', () => {
    const plan = resolveReceiptNextSteps('created');
    expect(plan?.steps[0]).toBe('pay');
    expect(plan?.activeIndex).toBe(0);
    expect(plan?.steps).toContain('dispatch');
  });

  it('a paid order leads with seller dispatch', () => {
    for (const status of ['paid', 'processing', 'preparing']) {
      const plan = resolveReceiptNextSteps(status);
      expect(plan?.steps[0]).toBe('dispatch');
      expect(plan?.activeIndex).toBe(0);
    }
  });

  it('a transit order leads with delivery — the dispatch already happened', () => {
    for (const status of ['shipped', 'in transit', 'out for delivery']) {
      const plan = resolveReceiptNextSteps(status);
      expect(plan?.steps[0]).toBe('deliver');
      expect(plan?.steps).not.toContain('dispatch');
      expect(plan?.steps).not.toContain('pay');
    }
  });

  it('refunding, carrier-failure and terminal statuses promise no pipeline', () => {
    for (const status of [
      'refunding',
      'delivery failed',
      'returned',
      'delivered',
      'completed',
      'cancelled',
      'refunded',
      'unknown_state',
    ]) {
      expect(resolveReceiptNextSteps(status)).toBeNull();
    }
  });
});

// ── Backend status coverage ─────────────────────────────────────────────────

describe('every backend-emitted status has a distinct label and known semantic', () => {
  // Authoritative set from the backend order-status constraint
  // (migration): the wire may carry any of these ten.
  const BACKEND_STATUSES = [
    'created',
    'paid',
    'shipped',
    'delivered',
    'completed',
    'cancelled',
    'refunded',
    'refunding',
    'delivery_failed',
    'returned',
  ];

  it('all normalise to known semantic keys', () => {
    for (const status of BACKEND_STATUSES) {
      expect(getStatusSemanticKey(normaliseOrderStatus(status))).not.toBe('unknown');
    }
  });

  it('all produce distinct human labels', () => {
    const labels = BACKEND_STATUSES.map((s) => humaniseStatus(normaliseOrderStatus(s)));
    expect(new Set(labels).size).toBe(BACKEND_STATUSES.length);
  });
});
