/**
 * Order lifecycle contract regressions — the money-adjacent capability
 * and support-topic rules audited in the commerce wave:
 *
 *  1. confirm_delivery is NEVER offered while the parcel is in transit —
 *     it releases escrowed funds and must wait for authoritative delivery.
 *  2. The in-transit primary is track_order (or nothing when untracked),
 *     never a delivery confirmation.
 *  3. Dispatch-extension responses only exist while the order is 'paid' —
 *     matching the backend's status gate.
 *  4. Support topics are role-gated (buyer claims invisible to sellers)
 *     and status-gated (no 'not received' before shipment).
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  resolveCapabilities,
  classifyOrder,
  getStatusTone,
  needsAction,
  normaliseOrderStatus,
  returnCaseActionLine,
  type OrderCapabilityContext,
} from '../components/orders/orderCapabilities';
import {
  filterSupportTopics,
  SUPPORT_TOPIC_RULES,
} from '../utils/supportTopics';
import {
  buyerReturnAction,
  sellerReturnAction,
  resolveReturnCaseClaim,
  describeReturnCaseShipment,
  describeReturnCaseAccount,
  describeReturnCaseEntitlement,
  describeReturnCaseEvidence,
  describeReturnCaseEvidenceAsk,
  describeReturnCaseEvidenceRoom,
  describeReturnCaseEvidenceShortfall,
  describeReturnCaseReason,
  describeReturnCaseStatement,
  returnCaseEvidenceLabel,
  returnCaseEvidenceAskOutstanding,
  returnCaseEvidenceRemoveLabel,
  returnCaseShipmentCorrection,
  RETURN_CASE_CLAIM_WORDS,
  type ReturnCaseClaimBasis,
} from '../utils/returnCase';
import {
  RETURN_REQUEST_OPTIONS,
  type ReturnBasis,
  type ReturnCaseEvent,
  type ReturnCaseEvidenceItem,
  type ReturnCaseStatus,
} from '../services/returnsApi';
import { resolveOrderSupportEvidenceAsk } from '../components/support/OrderSupportEvidenceSection';
import { englishCopy } from './helpers/englishCopy';

// The notice-reading guards below import the returns signal hook. Its subscription
// machinery is not what is under test here, so the realtime seam is stubbed the way
// the moodboard guards stub it.
vi.mock('../platform/realtime/useRealtimeEvent', () => ({
  useRealtimeEvent: () => null,
}));
import { interpretReturnCaseNotice } from '../hooks/useReturnCaseActivity';

const base: OrderCapabilityContext = {
  status: 'created',
  role: 'buyer',
  hasOpenResolution: false,
  hasReview: false,
  hasTracking: false,
};

// ── Transit → no confirm_delivery ────────────────────────────────────────────

describe('in-transit orders never offer confirm_delivery', () => {
  for (const status of ['shipped', 'in transit', 'out for delivery', 'in_transit', 'OUT FOR DELIVERY']) {
    it(`status '${status}' — tracked`, () => {
      const cap = resolveCapabilities({ ...base, status, hasTracking: true });
      expect(cap.canConfirmDelivery).toBe(false);
      expect(cap.primaryAction).toBe('track_order');
      expect(cap.secondaryActions).not.toContain('confirm_delivery');
    });

    it(`status '${status}' — untracked`, () => {
      const cap = resolveCapabilities({ ...base, status, hasTracking: false });
      expect(cap.canConfirmDelivery).toBe(false);
      // No tracking → no primary at all. A dead primary is better than a
      // fund-releasing action on a parcel that is still moving.
      expect(cap.primaryAction).toBeNull();
      expect(cap.secondaryActions).not.toContain('confirm_delivery');
    });
  }
});

describe('carrier-failure orders (delivery failed / returned)', () => {
  for (const status of ['delivery failed', 'returned']) {
    it(`buyer '${status}' — primary is the resolution path, never confirm_delivery`, () => {
      const cap = resolveCapabilities({ ...base, status, hasTracking: true });
      expect(cap.canConfirmDelivery).toBe(false);
      expect(cap.primaryAction).toBe('report_issue');
      expect(cap.secondaryActions).not.toContain('confirm_delivery');
      // Tracking survives failure — it is the dispute evidence.
      expect(cap.canTrack).toBe(true);
      expect(cap.secondaryActions).toContain('track_order');
      // report_issue is primary → not duplicated in secondaries.
      expect(cap.secondaryActions).not.toContain('report_issue');
    });

    it(`buyer '${status}' with an open resolution — primary is view_resolution`, () => {
      const cap = resolveCapabilities({ ...base, status, hasTracking: true, hasOpenResolution: true });
      expect(cap.primaryAction).toBe('view_resolution');
      expect(cap.secondaryActions).not.toContain('view_resolution');
    });

    it(`seller '${status}' — tracking is the primary evidence action`, () => {
      const cap = resolveCapabilities({ ...base, status, role: 'seller', hasTracking: true });
      expect(cap.primaryAction).toBe('track_order');
      expect(cap.canConfirmDelivery).toBe(false);
    });
  }

  it('classifies carrier-failure statuses as active — money is still in flight', () => {
    expect(classifyOrder('delivery failed')).toBe('active');
    expect(classifyOrder('returned')).toBe('active');
    expect(getStatusTone('delivery failed')).toBe('danger');
    expect(getStatusTone('returned')).toBe('danger');
  });

  it('carries the tone through the projection for the spelling the API sends', () => {
    // `COMMERCE_ORDER_STATUSES` persists `delivery_failed`, and the surfaces consume
    // resolveCapabilities(), so the underscore form is what actually arrives. The
    // tone resolver is written against the normalised vocabulary; the projection is
    // the layer that has to bridge the two.
    const cases: Array<[string, string]> = [
      ['delivery_failed', 'danger'],
      ['refunding', 'pending'],
      ['in_transit', 'active'],
      ['OUT_FOR_DELIVERY', 'active'],
      ['completed', 'success'],
    ];
    for (const [status, tone] of cases) {
      const cap = resolveCapabilities({ ...base, status, hasTracking: true });
      expect(cap.statusTone).toBe(tone);
      // Whatever the spelling, the label a person reads is the catalogue's own.
      expect(cap.statusLabel).toBe(
        englishCopy('orders', `status.${status.toLowerCase().replace(/[_-]+/g, ' ')}.label`),
      );
    }
  });
});

// ─── One boundary for the order-status vocabulary ────────────────────────────
// What the order surfaces receive is the API's persisted status list. This is the
// acceptance test for naming that vocabulary once, in one place: every status the
// API can send, sent the way the API sends it, comes out of the projection with
// the catalogue's own label and a tone a surface knows what to do with. Nothing
// downstream repairs a spelling, and no persisted status is allowed to land on the
// treatment reserved for a status nothing recognises.

describe('the projection resolves every status the API can persist', () => {
  const serverSource = fs.readFileSync(
    path.resolve(__dirname, '../../../backend/api/src/index.ts'),
    'utf8',
  );
  const declaration = serverSource.match(/const COMMERCE_ORDER_STATUSES = \[[\s\S]*?\] as const;/);
  // The API documents each status in prose next to the entries, so the prose is
  // stripped before the members are read: a gate that mistakes a comment for a
  // status fails for a reason that has nothing to do with the client.
  const serverStatuses = declaration
    ? [...declaration[0].replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((match) => match[1])
    : [];

  it('the gate has a real input — the API declares what it can persist', () => {
    expect(serverStatuses.length).toBeGreaterThanOrEqual(10);
  });

  it.each(serverStatuses)("'%s' — the app can name it, and gives it a tone", (status) => {
    const normalised = normaliseOrderStatus(status);
    const cap = resolveCapabilities({ ...base, status });
    const copyKey = `status.${normalised}.label`;

    // A status the catalogue cannot name comes back as its own key. That is not
    // a translation detail: it is a buyer reading 'status.refunding.label' where
    // a word should be.
    expect(englishCopy('orders', copyKey)).not.toBe(copyKey);
    expect(cap.statusLabel).toBe(englishCopy('orders', copyKey));

    // 'muted' is the treatment for a status nothing recognises — grey text, no
    // colour grammar. A persisted status may never land there.
    expect(cap.statusTone).not.toBe('muted');
  });

  it('the spelling the API stores and the spelling the client reads agree', () => {
    // `delivery_failed` is a column value; `delivery failed` is the vocabulary
    // the labels and tones are written against. The projection is the one place
    // that bridges them, so both spellings must land on the same answer.
    const stored = resolveCapabilities({ ...base, status: 'delivery_failed' });
    const read = resolveCapabilities({ ...base, status: 'delivery failed' });
    expect(stored.statusLabel).toBe(read.statusLabel);
    expect(stored.statusTone).toBe(read.statusTone);
    expect(stored.statusLabel).toBe(englishCopy('orders', 'status.delivery failed.label'));
  });
});

describe('delivered orders grant confirm_delivery', () => {
  it('delivered — confirm appears as a secondary action', () => {
    const cap = resolveCapabilities({ ...base, status: 'delivered' });
    expect(cap.canConfirmDelivery).toBe(true);
    expect(cap.secondaryActions).toContain('confirm_delivery');
    expect(cap.primaryAction).toBe('inspect');
  });

  it('delivered — sellers never see confirm_delivery', () => {
    const cap = resolveCapabilities({ ...base, status: 'delivered', role: 'seller' });
    expect(cap.canConfirmDelivery).toBe(false);
    expect(cap.secondaryActions).not.toContain('confirm_delivery');
  });
});

// ── Item-verification dispatch hold ──────────────────────────────────────────

describe('a verification hold withdraws dispatch before the seller taps', () => {
  it('blocks dispatch on a paid order the server says is held', () => {
    const cap = resolveCapabilities({
      ...base,
      status: 'paid',
      role: 'seller',
      verificationBlocksDispatch: true,
    });
    expect(cap.canDispatch).toBe(false);
  });

  it('does not infer a hold from absence — older payloads keep dispatch', () => {
    const cap = resolveCapabilities({ ...base, status: 'paid', role: 'seller' });
    expect(cap.canDispatch).toBe(true);
  });

  it('a released check (flag false) leaves dispatch available', () => {
    const cap = resolveCapabilities({
      ...base,
      status: 'paid',
      role: 'seller',
      verificationBlocksDispatch: false,
    });
    expect(cap.canDispatch).toBe(true);
  });
});

// ── Dispatch-extension gating ────────────────────────────────────────────────

describe('dispatch-extension capability follows the paid-only backend gate', () => {
  const pendingExtension = {
    id: 'ext_1',
    days: 3,
    proposedShipBy: '2026-10-01T00:00:00Z',
    proposedBy: 'seller_1',
    status: 'pending' as const,
    createdAt: '2026-09-01T00:00:00Z',
  };

  it('buyer can respond while paid with a pending extension', () => {
    const cap = resolveCapabilities({ ...base, status: 'paid', dispatchExtension: pendingExtension });
    expect(cap.canRespondExtension).toBe(true);
  });

  it('buyer cannot respond once the order has shipped', () => {
    const cap = resolveCapabilities({
      ...base,
      status: 'shipped',
      hasTracking: true,
      dispatchExtension: pendingExtension,
    });
    expect(cap.canRespondExtension).toBe(false);
  });

  it('seller cannot respond to their own proposal', () => {
    const cap = resolveCapabilities({
      ...base,
      status: 'paid',
      role: 'seller',
      dispatchExtension: pendingExtension,
    });
    expect(cap.canRespondExtension).toBe(false);
  });

  it('seller cannot propose while one is already pending', () => {
    const cap = resolveCapabilities({
      ...base,
      status: 'paid',
      role: 'seller',
      dispatchExtension: pendingExtension,
    });
    expect(cap.canProposeExtension).toBe(false);
    expect(cap.primaryAction).toBe('dispatch');
  });
});

// ── Support-topic eligibility ────────────────────────────────────────────────

const topicIds = (args: Parameters<typeof filterSupportTopics>[1]) =>
  filterSupportTopics(SUPPORT_TOPIC_RULES, args).map((t) => t.id);

describe('support topics are role- and status-aware', () => {
  it('buyer on a shipped order sees not_received but not delivered-only topics', () => {
    expect(topicIds({ orderStatus: 'shipped', viewerIsBuyer: true, orderLoaded: true, deliveredAt: null }))
      .toEqual(['not_received', 'parcel_issue', 'other']);
  });

  it('carrier_not_scanned stays out of the normal picker unless passed as the contextual topic', () => {
    const buyerEntry = { orderStatus: 'shipped', viewerIsBuyer: true, orderLoaded: true, deliveredAt: null };
    expect(topicIds(buyerEntry)).not.toContain('carrier_not_scanned');
    expect(topicIds({ ...buyerEntry, contextualTopicId: 'carrier_not_scanned' }))
      .toContain('carrier_not_scanned');
  });

  it('preserves the order issue selector topic codes through delivered-order eligibility', () => {
    const ids = topicIds({
      orderStatus: 'delivered',
      viewerIsBuyer: true,
      orderLoaded: true,
      deliveredAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(ids).toContain('counterfeit');
    expect(ids).toContain('parcel_issue');
    expect(ids).toContain('missing_contents');
    expect(SUPPORT_TOPIC_RULES.map(({ id }) => id)).toEqual(expect.arrayContaining([
      'not_as_described', 'damaged', 'wrong_item', 'counterfeit', 'parcel_issue', 'missing_contents',
    ]));
  });

  it('seller never sees buyer-claim topics — even on a delivered order', () => {
    const ids = topicIds({ orderStatus: 'delivered', viewerIsBuyer: false, orderLoaded: true, deliveredAt: null });
    expect(ids).not.toContain('not_received');
    expect(ids).not.toContain('not_as_described');
    expect(ids).not.toContain('counterfeit');
    expect(ids).not.toContain('damaged');
    expect(ids).not.toContain('parcel_issue');
    expect(ids).not.toContain('missing_contents');
    expect(ids).not.toContain('wrong_item');
    expect(ids).not.toContain('return');
    expect(ids).toContain('other');
  });

  it('unloaded order withholds buyer-only topics (role not yet proven)', () => {
    const ids = topicIds({ orderStatus: 'delivered', viewerIsBuyer: true, orderLoaded: false, deliveredAt: null });
    expect(ids).not.toContain('not_as_described');
    expect(ids).not.toContain('counterfeit');
    expect(ids).not.toContain('parcel_issue');
    expect(ids).not.toContain('missing_contents');
    expect(ids).toContain('other');
  });

  it('a created order offers payment_issue, not delivery claims', () => {
    const ids = topicIds({ orderStatus: 'created', viewerIsBuyer: true, orderLoaded: true, deliveredAt: null });
    expect(ids).toContain('payment_issue');
    expect(ids).not.toContain('not_received');
    expect(ids).not.toContain('not_as_described');
  });

  it('delivery failed / returned orders still offer not_received', () => {
    for (const status of ['delivery failed', 'returned']) {
      expect(topicIds({ orderStatus: status, viewerIsBuyer: true, orderLoaded: true, deliveredAt: null }))
        .toContain('not_received');
    }
  });

  it('return topic requires a delivered order inside the return window', () => {
    const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    expect(topicIds({ orderStatus: 'delivered', viewerIsBuyer: true, orderLoaded: true, deliveredAt: recent }))
      .toContain('return');
    expect(topicIds({ orderStatus: 'paid', viewerIsBuyer: true, orderLoaded: true, deliveredAt: recent }))
      .not.toContain('return');
  });
});

// ── Return cases are needs-action work for the party they wait on ───────────

describe('a return case waiting on the viewer is needs-action work', () => {
  it('a delivered order with a case waiting on the seller needs the seller, not the buyer', () => {
    expect(needsAction('delivered', 'seller', 'seller')).toBe(true);
    expect(needsAction('delivered', 'buyer', 'seller')).toBe(false);
    // No case: delivered is nobody's to-do, exactly as before.
    expect(needsAction('delivered', 'seller')).toBe(false);
  });

  it('a return offer needs the buyer', () => {
    expect(needsAction('delivered', 'buyer', 'buyer')).toBe(true);
    expect(needsAction('delivered', 'seller', 'buyer')).toBe(false);
  });

  const fmt = (iso: string) => iso.slice(0, 10);
  const now = Date.parse('2026-10-02T12:00:00.000Z');

  it('the seller is told the date the buyer can escalate, and when it has passed', () => {
    expect(returnCaseActionLine({
      role: 'seller', awaiting: 'seller', status: 'requested',
      respondBy: '2026-10-04T10:00:00.000Z', now, formatDate: fmt,
    })).toEqual({ text: 'Respond to return by 2026-10-04', overdue: false });

    expect(returnCaseActionLine({
      role: 'seller', awaiting: 'seller', status: 'reverse_shipped',
      respondBy: '2026-10-01T10:00:00.000Z', now, formatDate: fmt,
    })).toEqual({ text: 'Return waiting on you — buyer can escalate now', overdue: true });
  });

  it('the buyer is told the decision is theirs, with no invented deadline', () => {
    expect(returnCaseActionLine({
      role: 'buyer', awaiting: 'buyer', status: 'remedy_proposed',
      respondBy: null, now, formatDate: fmt,
    })).toEqual({ text: 'Return offer — accept or decline', overdue: false });
  });

  it('a case waiting on the other party, or on nobody, gives the viewer no action line', () => {
    expect(returnCaseActionLine({ role: 'buyer', awaiting: 'seller', status: 'requested', respondBy: null, now, formatDate: fmt })).toBeNull();
    expect(returnCaseActionLine({ role: 'seller', awaiting: null, status: 'appealed', respondBy: null, now, formatDate: fmt })).toBeNull();
  });

  it('a case a seller has asked about is the buyer’s work while its decision is still the seller’s', () => {
    // Two clocks on one case. `awaiting` names who owes the decision and does not move when the
    // seller asks for a photo; the ask names a separate obligation on the other side. The
    // needs-action count and the row line both have to carry that, or the counter the buyer is
    // shown counts a case the buyer cannot see the reason for.
    expect(needsAction('delivered', 'buyer', 'seller', true)).toBe(true);
    expect(needsAction('delivered', 'buyer', 'seller', false)).toBe(false);
    // The seller who asked is still the party with a decision to make and a window running on it:
    // asking did not hand them anything new to do.
    expect(needsAction('delivered', 'seller', 'seller', true)).toBe(true);
    expect(needsAction('delivered', 'seller', 'buyer', true)).toBe(false);
    // A row that carries nothing says nothing: absent is not "perhaps asked".
    expect(needsAction('requested', 'buyer', null)).toBe(false);
    expect(needsAction('requested', 'buyer', null, undefined)).toBe(false);

    // The buyer sees the one thing they owe this case, in the same place a case waiting on them
    // for a decision would say something else.
    expect(returnCaseActionLine({
      role: 'buyer', awaiting: 'seller', status: 'evidence_review',
      respondBy: '2026-10-04T10:00:00.000Z', now, formatDate: fmt, evidenceRequested: true,
    })).toEqual({ text: 'Add the evidence the seller asked for', overdue: false });

    // And the seller keeps their deadline line, unchanged, on the same case: a request for
    // evidence is not an answer to the request the buyer made.
    expect(returnCaseActionLine({
      role: 'seller', awaiting: 'seller', status: 'evidence_review',
      respondBy: '2026-10-04T10:00:00.000Z', now, formatDate: fmt, evidenceRequested: true,
    })).toEqual({ text: 'Respond to return by 2026-10-04', overdue: false });

    // Outside the window in which evidence can still change a case, the ask offers nothing,
    // whatever the row carried: a row may only promise a step the case can still take.
    for (const status of ['approved', 'reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'closed'] as const) {
      expect(returnCaseActionLine({
        role: 'buyer', awaiting: null, status, respondBy: null, now, formatDate: fmt, evidenceRequested: true,
      })).toBeNull();
    }
  });
});

// ── A row that promises a step has the step on it ────────────────────────────

describe('the returns ledger offers only the moves the reader actually has', () => {
  /**
   * A returns row states the step a case is waiting for — the same line the order
   * row prints — and, since this round, offers that step as a control. Those come
   * from two functions, so they are held together here: a promise with nothing
   * behind it is a control that lies, and a control offered for a case whose next
   * move belongs to the seller opening a parcel, to Thryft deciding an appeal, or
   * to money already on its way is the same defect from the other side.
   *
   * `buyerReturnAction` is the client mirror of the server's transition table
   * (backend src/routes/returns.ts: BUYER_WITHDRAWABLE_STATUSES, the
   * remedy-acceptance routes, and the appeal route from 'rejected'). The server
   * answers 409 for anything outside it, so offering more would be offering a
   * control the server is entitled to refuse.
   */
  const BUYER_OWNED: readonly ReturnCaseStatus[] = [
    'requested',
    'evidence_review',
    'approved',
    'remedy_proposed',
    'rejected',
  ];

  const NOT_THEIRS: readonly ReturnCaseStatus[] = [
    'reverse_shipped',
    'received',
    'inspected',
    'remedy_accepted',
    'refund_confirmed',
    'appealed',
    'closed',
  ];

  it('names a move for a case the reader owns, in words that say what it does', () => {
    for (const status of BUYER_OWNED) {
      const action = buyerReturnAction(status);
      expect(action).not.toBeNull();
      expect(action?.label.trim() ?? '').not.toBe('');
    }
  });

  it('the step a row promises on a return offer is the step the row can take', () => {
    // 'remedy_proposed' is the only state the server classifies as waiting on the
    // buyer, so it is the only state in which a row promises a buyer's step.
    const promised = returnCaseActionLine({
      role: 'buyer',
      awaiting: 'buyer',
      status: 'remedy_proposed',
      respondBy: null,
      formatDate: (iso: string) => iso.slice(0, 10),
    });
    expect(promised).not.toBeNull();
    expect(buyerReturnAction('remedy_proposed')?.label).toContain('Accept or decline');
  });

  it('offers nothing for a case the reader cannot move', () => {
    for (const status of NOT_THEIRS) {
      expect(buyerReturnAction(status)).toBeNull();
    }
  });
});

// ── A seller is told about an obligation only where they can discharge it ─────

describe('the seller’s return queue states only obligations the seller can meet', () => {
  const ALL_STATUSES: readonly ReturnCaseStatus[] = [
    'requested',
    'evidence_review',
    'approved',
    'rejected',
    'reverse_shipped',
    'received',
    'inspected',
    'remedy_proposed',
    'remedy_accepted',
    'appealed',
    'refund_confirmed',
    'closed',
  ];

  /**
   * The six states in which the case's next move is the seller's: answer the
   * request, supply the carrier and tracking for a label they issued, confirm the
   * parcel arrived, record the inspection, propose the remedy. Mirrors the role
   * gates in backend src/routes/returns.ts and the controls ReturnCaseActions
   * renders for role 'seller'.
   */
  const SELLER_OWNED: readonly ReturnCaseStatus[] = [
    'requested',
    'evidence_review',
    'approved',
    'reverse_shipped',
    'received',
    'inspected',
  ];

  it('names the move for every case whose next step is the seller’s', () => {
    for (const status of SELLER_OWNED) {
      const action = sellerReturnAction(status);
      expect(action).not.toBeNull();
      expect(action?.label.trim() ?? '').not.toBe('');
    }
  });

  it('offers nothing where the next step is the buyer’s, Thryft’s, or an agreed refund', () => {
    for (const status of ALL_STATUSES) {
      if (SELLER_OWNED.includes(status)) continue;
      expect(sellerReturnAction(status)).toBeNull();
    }
  });

  it('a row states an obligation exactly where the case permits a move', () => {
    // The line and the control come from different functions and are read by the
    // same row. Held together here: "Respond to return by Friday" above a row with
    // no move behind it is the same lie as a control that leads nowhere.
    const fmt = (iso: string) => iso.slice(0, 10);
    const now = Date.parse('2026-01-01T00:00:00.000Z');
    for (const status of ALL_STATUSES) {
      const line = returnCaseActionLine({
        role: 'seller',
        awaiting: 'seller',
        status,
        respondBy: '2026-01-02T00:00:00.000Z',
        now,
        formatDate: fmt,
      });
      expect(line === null).toBe(sellerReturnAction(status) === null);
    }
  });

  it('an accepted refund is not something the seller is holding up', () => {
    // The server classifies 'remedy_accepted' as waiting on the seller because the
    // money has not moved. Executing it requires operator or admin authority
    // (routes/refunds.ts:712), so the seller has no move to make and must not be
    // told they have one. The row still states the case's actual state.
    const line = returnCaseActionLine({
      role: 'seller',
      awaiting: 'seller',
      status: 'remedy_accepted',
      respondBy: '2026-01-02T00:00:00.000Z',
      now: Date.parse('2026-01-01T00:00:00.000Z'),
      formatDate: (iso: string) => iso.slice(0, 10),
    });
    expect(line).toBeNull();
    expect(sellerReturnAction('remedy_accepted')).toBeNull();
  });
});

// ── A notice that a return case moved is read for what it actually names ──────

describe('a moved return case reaches a surface only when the notice names it', () => {
  it('carries the case, the order and the state the notice names', () => {
    expect(
      interpretReturnCaseNotice({
        payload: {
          kind: 'return_case',
          returnCaseId: 'rc-1',
          orderId: 'o-9',
          status: 'approved',
          requiresAction: true,
        },
      }),
    ).toEqual({
      returnCaseId: 'rc-1',
      orderId: 'o-9',
      status: 'approved',
      requiresAction: true,
    });
  });

  it('is silent about anything that is not a return case', () => {
    expect(
      interpretReturnCaseNotice({ payload: { kind: 'order', returnCaseId: 'rc-1', orderId: 'o-9' } }),
    ).toBeNull();
    expect(interpretReturnCaseNotice({ payload: undefined })).toBeNull();
    expect(interpretReturnCaseNotice(null)).toBeNull();
  });

  it('a notice that does not say which case moved asks for nothing', () => {
    // Re-reading a whole ledger because something may have changed is exactly the
    // invented conclusion this surface refuses to draw elsewhere.
    expect(interpretReturnCaseNotice({ payload: { kind: 'return_case', orderId: 'o-9' } })).toBeNull();
    expect(interpretReturnCaseNotice({ payload: { kind: 'return_case', returnCaseId: '' } })).toBeNull();
  });

  it('keeps detail it was not given absent rather than inventing it', () => {
    expect(interpretReturnCaseNotice({ payload: { kind: 'return_case', returnCaseId: 'rc-1' } })).toEqual({
      returnCaseId: 'rc-1',
      orderId: null,
      status: null,
      requiresAction: null,
    });
  });
});

// ── The figure a case carries, and what that figure is ────────────────────────

describe('every surface prices the same return case the same way', () => {
  it('prices an open request that named no amount on the paid total', () => {
    // A null requested amount is a request for the whole order (the backend prices
    // a full refund on the order total), so the row states the total, not nothing.
    expect(
      resolveReturnCaseClaim(
        {
          status: 'requested',
          proposedRemedy: null,
          remedyAmountGbp: null,
          requestedAmountGbp: null,
        },
        42.5,
      ),
    ).toEqual({ amountGbp: 42.5, basis: 'claimable' });
  });

  it('prices a request that named an amount on what was asked', () => {
    expect(
      resolveReturnCaseClaim(
        {
          status: 'requested',
          proposedRemedy: null,
          remedyAmountGbp: null,
          requestedAmountGbp: 12,
        },
        42.5,
      ),
    ).toEqual({ amountGbp: 12, basis: 'claimable' });
  });

  it('prices a case the seller has answered on the figure the seller offered', () => {
    // This is the case the seller's queue used to price on the original request, so
    // the seller and the buyer were reading two different numbers about one claim.
    expect(
      resolveReturnCaseClaim(
        {
          status: 'remedy_proposed',
          proposedRemedy: 'partial_refund',
          remedyAmountGbp: 18.4,
          requestedAmountGbp: 42.5,
        },
        42.5,
      ),
    ).toEqual({ amountGbp: 18.4, basis: 'offered' });
  });

  it('calls a remedy both sides have settled on an agreement, not an offer', () => {
    expect(
      resolveReturnCaseClaim(
        {
          status: 'remedy_accepted',
          proposedRemedy: 'partial_refund',
          remedyAmountGbp: 18.4,
          requestedAmountGbp: 42.5,
        },
        42.5,
      ),
    ).toEqual({ amountGbp: 18.4, basis: 'agreed' });
  });

  it('calls a confirmed refund money that has landed', () => {
    expect(
      resolveReturnCaseClaim(
        {
          status: 'refund_confirmed',
          proposedRemedy: 'full_refund',
          remedyAmountGbp: 100,
          requestedAmountGbp: null,
        },
        100,
      ),
    ).toEqual({ amountGbp: 100, basis: 'refunded' });
  });

  it('states no figure when the case carries none', () => {
    // A replacement or a repair has no amount attached to it, and a case that has
    // ended without money has none either. £0.00 in that column would be a number
    // the case never carried.
    expect(
      resolveReturnCaseClaim(
        { status: 'rejected', proposedRemedy: 'reject', remedyAmountGbp: null, requestedAmountGbp: 30 },
        30,
      ),
    ).toBeNull();
    expect(
      resolveReturnCaseClaim(
        { status: 'closed', proposedRemedy: null, remedyAmountGbp: null, requestedAmountGbp: 30 },
        30,
      ),
    ).toBeNull();
    // A confirmed refund whose figure the read could not carry says nothing rather
    // than guessing the order total was what was paid.
    expect(
      resolveReturnCaseClaim(
        { status: 'refund_confirmed', proposedRemedy: 'full_refund', remedyAmountGbp: null, requestedAmountGbp: null },
        30,
      ),
    ).toBeNull();
  });

  it('prices nothing when the read could not carry the order the case belongs to', () => {
    expect(
      resolveReturnCaseClaim(
        { status: 'requested', proposedRemedy: null, remedyAmountGbp: null, requestedAmountGbp: null },
        null,
      ),
    ).toBeNull();
  });

  it('gives every figure it can produce a word of its own', () => {
    // A surface says the figure and the word together. If two bases shared a word,
    // a seller would be told an offer they made was money that had already landed.
    const bases: ReturnCaseClaimBasis[] = ['refunded', 'agreed', 'offered', 'claimable'];
    const words = bases.map((basis) => RETURN_CASE_CLAIM_WORDS[basis]);
    expect(new Set(words).size).toBe(bases.length);
  });
});

describe('a return’s parcel is stated the same way on both sides of it', () => {
  it('states the delivery a seller is being asked to confirm', () => {
    // 'reverse_shipped' is a state the seller's queue holds, and what the row is
    // asking them to do about it is confirm a delivery. The buyer's ledger states
    // the same case's parcel in these same words, so the two sides of one case
    // describe the same parcel.
    const line = describeReturnCaseShipment({
      status: 'reverse_shipped',
      returnCarrier: 'Royal Mail',
      returnTrackingNumber: 'RM123456789GB',
    });
    expect(line?.text).toBe('Sent with Royal Mail · RM123456789GB');
    expect(line?.spoken).toContain('Royal Mail');
    expect(line?.spoken).toContain('RM123456789GB');
  });

  it('names the tracking alone when no carrier was recorded', () => {
    // The endpoint asks for a carrier and a reference together, but a row only ever
    // has what it has. Naming a carrier the case never recorded would put a company
    // on the record that the record does not carry.
    const line = describeReturnCaseShipment({
      status: 'received',
      returnCarrier: null,
      returnTrackingNumber: 'XM0011223344GB',
    });
    expect(line?.text).toBe('Sent · XM0011223344GB');
    expect(line?.text).not.toMatch(/ [A-Z][A-Za-z]+ ·/);
  });

  it('states a reference complete', () => {
    // A tracking number is only useful for the thing it is read out for: quoting a
    // part of one is a number the reader cannot use.
    const reference = 'ZX987654321012GB';
    const line = describeReturnCaseShipment({
      status: 'inspected',
      returnCarrier: 'DPD',
      returnTrackingNumber: reference,
    });
    expect(line?.text.endsWith(reference)).toBe(true);
  });

  it('does not say a parcel was sent from a state that cannot have one on its way', () => {
    // A tracking recorded on a case whose item is still with the buyer is a label
    // someone arranged. 'appealed' and 'closed' are reachable from both sides of
    // that boundary — a buyer stepping in over a silent seller, or ending a return
    // they started — so neither state proves a delivery, and neither is allowed to
    // claim one.
    const notPosted: ReturnCaseStatus[] = [
      'requested', 'evidence_review', 'approved', 'rejected', 'appealed', 'closed',
    ];
    for (const status of notPosted) {
      const line = describeReturnCaseShipment({
        status,
        returnCarrier: 'DPD',
        returnTrackingNumber: 'ZX111111111GB',
      });
      expect(line?.text.startsWith('Return tracking')).toBe(true);
    }
  });

  it('says nothing about a parcel the case does not record', () => {
    // Nothing is rendered in that case on every surface. A line that names no
    // carrier and no reference is still a statement that a return has a parcel.
    expect(
      describeReturnCaseShipment({
        status: 'requested',
        returnCarrier: null,
        returnTrackingNumber: null,
      }),
    ).toBeNull();
    expect(
      describeReturnCaseShipment({
        status: 'reverse_shipped',
        returnCarrier: '   ',
        returnTrackingNumber: '',
      }),
    ).toBeNull();
  });

  it('offers the correction only while the parcel is still the fact everyone is acting on', () => {
    const recorded = { returnCarrier: 'Royal Mail', returnTrackingNumber: 'RM123456789GB' };

    // 'reverse_shipped' is the state where a reference on the case is the thing the
    // seller is using to identify a delivery, so a wrong one has to be fixable.
    expect(returnCaseShipmentCorrection({ status: 'reverse_shipped', ...recorded })).toEqual({
      label: 'Correct the tracking',
    });

    // Before that state nothing is recorded, and recording a parcel is already an
    // action both role maps name. After a receipt the tracking belongs to a delivery
    // the seller has confirmed; an appeal and a close are settled records.
    const notOpenToChange = [
      'requested', 'evidence_review', 'approved', 'rejected', 'received', 'inspected',
      'remedy_proposed', 'remedy_accepted', 'appealed', 'refund_confirmed', 'closed',
    ] as const;
    for (const status of notOpenToChange) {
      expect(returnCaseShipmentCorrection({ status, ...recorded })).toBeNull();
    }

    // With nothing recorded there is no reference to correct, which is the same
    // nothing the row itself renders.
    expect(
      returnCaseShipmentCorrection({
        status: 'reverse_shipped',
        returnCarrier: null,
        returnTrackingNumber: null,
      }),
    ).toBeNull();
  });
});

// ── The account a case keeps of itself ─────────────────────────────────────────
//
// Every transition a return goes through is recorded with who made it and what the
// record carried, and both case reads serve it beside the case. It reaches a reader
// through one resolver now, so these are the boundaries that resolver is held to: who
// a line may name, what it may state, and when the honest answer is no line at all.

const ACCOUNT_AT = '2026-01-05T09:00:00.000Z';

function accountEvent(over: Partial<ReturnCaseEvent>): ReturnCaseEvent {
  return {
    id: over.id ?? 'event-1',
    returnCaseId: 'case-1',
    fromStatus: 'requested',
    toStatus: 'approved',
    actorId: 'user-1',
    actorRole: 'seller',
    reason: null,
    metadata: {},
    createdAt: ACCOUNT_AT,
    ...over,
  };
}

const accountPence = (amountGbp: number) => `£${amountGbp.toFixed(2)}`;

const accountReader = (viewerRole: 'buyer' | 'seller') => ({
  viewerRole,
  formatAmount: accountPence,
});

describe('describeReturnCaseAccount', () => {
  it('attributes one record to whichever side is reading, and never to both', () => {
    const record = [
      accountEvent({
        id: 'asked',
        fromStatus: null,
        toStatus: 'requested',
        actorRole: 'buyer',
        metadata: { reason: 'damaged', requestedAmountGbp: 42.5 },
      }),
      accountEvent({
        id: 'declined',
        fromStatus: 'requested',
        toStatus: 'rejected',
        actorRole: 'seller',
        reason: 'The item matches the listing',
      }),
    ];

    const forBuyer = describeReturnCaseAccount(record, accountReader('buyer'));
    const forSeller = describeReturnCaseAccount(record, accountReader('seller'));

    // Newest first: the fact a reader standing in a dispute is asking about.
    expect(forBuyer.map((line) => line.text)).toEqual([
      'The seller declined this return',
      'You asked for £42.50 back on this order',
    ]);
    expect(forSeller.map((line) => line.text)).toEqual([
      'You declined this return',
      'The buyer asked for £42.50 back on this order',
    ]);

    // The reason the seller gave is the sentence the buyer was refused with, and it
    // is the seller's own — quoted, attributed, and not rewritten into an excuse.
    expect(forBuyer[0].detail).toBe('“The item matches the listing”');
    // The seller is not shown their own words back as a quotation.
    expect(forSeller[0].detail).toBe('“The item matches the listing”');

    // Same record, same times: only the person changes.
    expect(forBuyer.map((line) => line.at)).toEqual(forSeller.map((line) => line.at));
    expect(forBuyer[0].id).toBe('declined');
  });

  it('names the platform as the platform, and names no one it cannot name', () => {
    const operator = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'appealed',
        toStatus: 'closed',
        actorRole: 'operator',
        reason: 'The item was as described. No remedy is due.',
      })],
      accountReader('buyer'),
    );
    expect(operator[0].text).toBe('Thryft closed this return');
    expect(operator[0].detail).toBe('“The item was as described. No remedy is due.”');

    // A role this client has no words for cannot be turned into a person. The fact
    // is still a fact, so it is stated without one.
    const unknown = describeReturnCaseAccount(
      [accountEvent({ actorRole: 'moderator' })],
      accountReader('buyer'),
    );
    expect(unknown[0].text).toBe('this return was approved');
  });

  it('states a figure only where the record carries one', () => {
    const offered = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'inspected',
        toStatus: 'remedy_proposed',
        metadata: { remedy: 'partial_refund', amountGbp: 18 },
      })],
      accountReader('buyer'),
    );
    expect(offered[0].text).toBe('The seller offered a partial refund of £18.00');

    // A remedy that is not money is not given a figure it does not have.
    const replaced = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'inspected',
        toStatus: 'remedy_proposed',
        metadata: { remedy: 'replacement' },
      })],
      accountReader('buyer'),
    );
    expect(replaced[0].text).toBe('The seller offered a replacement');

    const asked = describeReturnCaseAccount(
      [accountEvent({
        id: 'asked',
        fromStatus: null,
        toStatus: 'requested',
        actorRole: 'buyer',
        metadata: {},
      })],
      accountReader('seller'),
    );
    expect(asked[0].text).toBe('The buyer asked for this return');
    expect(asked[0].text).not.toContain('£');
  });

  it('quotes a person, not the phrases this application writes for its own audit', () => {
    const refusedRemedy = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'remedy_proposed',
        toStatus: 'appealed',
        actorRole: 'buyer',
        reason: 'A partial refund does not cover the damage',
      })],
      accountReader('seller'),
    );
    expect(refusedRemedy[0].text)
      .toBe('The buyer declined the offered remedy and asked Thryft to review the return');
    expect(refusedRemedy[0].detail).toBe('“A partial refund does not cover the damage”');

    // The inspection route stores a fixed phrase in the same column a decision route
    // stores a person’s words in. Reading it back as a quotation would be this
    // application quoting itself.
    const inspected = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'received',
        toStatus: 'inspected',
        reason: 'Item inspected',
        metadata: {},
      })],
      accountReader('buyer'),
    );
    expect(inspected[0].text).toBe('The seller inspected the item');
    expect(inspected[0].detail).toBeNull();

    // What the seller typed about the item is the buyer’s reason for whatever is
    // offered next, so it is shown as theirs.
    const recorded = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'received',
        toStatus: 'inspected',
        reason: 'Item inspected',
        metadata: { condition: 'The lining is torn at the shoulder seam' },
      })],
      accountReader('buyer'),
    );
    expect(recorded[0].detail).toBe('“The lining is torn at the shoulder seam”');
  });

  it('a return the buyer ended is not a return that was settled', () => {
    const withdrawn = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'approved',
        toStatus: 'closed',
        actorRole: 'buyer',
        reason: 'keeping_item',
        metadata: { withdrawalReason: 'keeping_item', note: 'I would like to keep the item' },
      })],
      accountReader('seller'),
    );
    expect(withdrawn[0].text).toBe('The buyer ended this return');
    expect(withdrawn[0].detail).toBe('“I would like to keep the item”');

    // The category the route stores is this application’s, not the reader’s sentence:
    // a code is never quoted as though someone had said it.
    const noNote = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'approved',
        toStatus: 'closed',
        actorRole: 'buyer',
        reason: 'keeping_item',
        metadata: { withdrawalReason: 'keeping_item' },
      })],
      accountReader('seller'),
    );
    expect(noNote[0].text).toBe('The buyer ended this return');
    expect(noNote[0].detail).toBeNull();

    // Settled from the other side of the same state stays settled.
    const settled = describeReturnCaseAccount(
      [accountEvent({ fromStatus: 'refund_confirmed', toStatus: 'closed', actorRole: 'operator' })],
      accountReader('buyer'),
    );
    expect(settled[0].text).toBe('Thryft closed this return');
  });

  it('names a restated parcel as a correction and says what it replaced', () => {
    const corrected = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'reverse_shipped',
        toStatus: 'reverse_shipped',
        actorRole: 'buyer',
        reason: 'Reverse shipment details corrected',
        metadata: {
          carrier: 'DPD',
          trackingNumber: 'DPD4455667788',
          replacedCarrier: 'Royal Mail',
          replacedTrackingNumber: 'RM1122334455GB',
        },
      })],
      accountReader('seller'),
    );
    expect(corrected[0].text).toBe('The buyer corrected the tracking on this return');
    expect(corrected[0].detail)
      .toBe('The tracking before it was Royal Mail RM1122334455GB.');

    // A second dispatch of the same parcel is not what this transition means: the
    // state table does not permit it, and a line that read the destination alone
    // would describe an item sent twice.
    const dispatched = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'approved',
        toStatus: 'reverse_shipped',
        actorRole: 'buyer',
        reason: 'Reverse shipment dispatched',
        metadata: { carrier: 'DPD', trackingNumber: 'DPD4455667788' },
      })],
      accountReader('seller'),
    );
    expect(dispatched[0].text).toBe('The buyer recorded the item as on its way back');
    expect(dispatched[0].detail).toBeNull();
  });

  it('names an attachment taken back off a case as a removal, not as evidence arriving', () => {
    // Both of these reach the same state. What happened - or what happened to leave the case
    // where it already was - is in the counts the record carries, and a line that read the
    // destination alone told a seller that photographs had arrived on the day the buyer took
    // one back off. The counts are the route's, written in the same transaction as the change.
    const removed = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'evidence_review',
        toStatus: 'evidence_review',
        actorRole: 'buyer',
        reason: 'Evidence changed on the case',
        metadata: { addedCount: 0, removedCount: 1, heldCount: 1 },
      })],
      accountReader('seller'),
    );
    expect(removed[0].text).toBe('The buyer took 1 attachment off this return');
    // The route wrote that phrase, not a person, and a record quoting its own bookkeeping as
    // somebody's sentence is the lie ACCOUNT_BOOKKEEPING exists to stop.
    expect(removed[0].detail).toBeNull();

    // Several attachments, said as several. The count is the fact the seller is deciding on.
    const many = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'evidence_review',
        toStatus: 'evidence_review',
        actorRole: 'buyer',
        reason: 'Evidence changed on the case',
        metadata: { addedCount: 0, removedCount: 2, heldCount: 0 },
      })],
      accountReader('buyer'),
    );
    expect(many[0].text).toBe('You took 2 attachments off this return');

    // A swap keeps both halves of what it did. Length arithmetic would report nothing happening
    // on the day the seller's decision changed shape.
    const swapped = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'evidence_review',
        toStatus: 'evidence_review',
        actorRole: 'buyer',
        reason: 'Evidence changed on the case',
        metadata: { addedCount: 1, removedCount: 1, heldCount: 2 },
      })],
      accountReader('seller'),
    );
    expect(swapped[0].text)
      .toBe('The buyer changed the attachments on this return, taking 1 off and adding 1');

    // An append at the same state is still described the way it always has been.
    const added = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'evidence_review',
        toStatus: 'evidence_review',
        actorRole: 'buyer',
        reason: 'Additional evidence uploaded',
        metadata: { addedCount: 2 },
      })],
      accountReader('seller'),
    );
    expect(added[0].text).toBe('The buyer added evidence to this return');

    // A removal the case did not move. The DELETE route leaves a case where it is on purpose -
    // taking something back off is not a step backwards on the state table, and it is not a
    // fresh thing for the seller to decide on - so this line is reached from a state that is
    // not 'evidence_review' at all. Reading the destination instead of the counts is the defect
    // this used to have: a buyer who took a photograph off the case they had just opened was
    // told they had asked for the return again.
    const unmoved = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'requested',
        toStatus: 'requested',
        actorRole: 'buyer',
        reason: 'Evidence removed from the case',
        metadata: { addedCount: 0, removedCount: 1, heldCount: 0 },
      })],
      accountReader('buyer'),
    );
    expect(unmoved[0].text).toBe('You took 1 attachment off this return');
    expect(unmoved[0].text).not.toMatch(/asked/i);
    // The route wrote this line too, so it is bookkeeping and nobody's quotation.
    expect(unmoved[0].detail).toBeNull();
  });

  it('names a request for more evidence as the seller asking, not as evidence arriving', () => {
    // The same destination, reached by the other party, for the opposite reason. The evidence
    // route is the buyer's and answers anyone else 403, so an act on this state made by a seller
    // is one thing: the ask. A line that read the state told the buyer that photographs had
    // arrived on the day they were requested.
    const ask = () => [accountEvent({
      fromStatus: 'requested',
      toStatus: 'evidence_review',
      actorRole: 'seller',
      reason: 'A photograph of the sole, close to the stitching.',
      metadata: { evidenceRequested: true },
    })];

    const forBuyer = describeReturnCaseAccount(ask(), accountReader('buyer'));
    expect(forBuyer[0].text).toBe('The seller asked for more evidence on this return');
    // The route stored the seller's own words in the column that holds what a person said, which
    // is the only thing that makes a line quote anybody: this is the seller's sentence, quoted as
    // theirs, exactly as a declined return or an inspection note is.
    expect(forBuyer[0].detail).toBe('“A photograph of the sole, close to the stitching.”');

    // The same record, read by the person who wrote it.
    const forSeller = describeReturnCaseAccount(ask(), accountReader('seller'));
    expect(forSeller[0].text).toBe('You asked for more evidence on this return');
    expect(forSeller[0].detail).toBe('“A photograph of the sole, close to the stitching.”');

    // Thryft asking on a case neither party is moving is stated as Thryft asking.
    const byOperator = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'evidence_review',
        toStatus: 'evidence_review',
        actorRole: 'operator',
        reason: 'Please attach the photograph the seller describes.',
        metadata: { evidenceRequested: true },
      })],
      accountReader('buyer'),
    );
    expect(byOperator[0].text).toBe('Thryft asked for more evidence on this return');

    // The buyer's own upload at this state is still described the way it always has been, with
    // nothing quoted: the phrase in that row is this application's bookkeeping, not a sentence.
    const upload = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'requested',
        toStatus: 'evidence_review',
        actorRole: 'buyer',
        reason: 'Additional evidence uploaded',
        metadata: { addedCount: 1, removedCount: 0, heldCount: 1 },
      })],
      accountReader('seller'),
    );
    expect(upload[0].text).toBe('The buyer added evidence to this return');
    expect(upload[0].detail).toBeNull();
  });

  it('says what the record says about a case that went to review', () => {
    // The step-in route records the buyer as the actor and the elapsed window as the
    // reason. The reason column may hold either the buyer’s words or a sentence the
    // route writes when they gave none, so the structured fact is stated and nothing
    // is quoted.
    const steppedIn = describeReturnCaseAccount(
      [accountEvent({
        fromStatus: 'requested',
        toStatus: 'appealed',
        actorRole: 'buyer',
        reason: 'Seller did not respond within the 48-hour response window',
        metadata: { trigger: 'seller_no_response', responseWindowHours: 48 },
      })],
      accountReader('seller'),
    );
    expect(steppedIn[0].text).toBe('The buyer asked Thryft to step in on this return');
    expect(steppedIn[0].detail)
      .toBe('The seller\'s 48-hour response window passed without a decision.');

    // An appeal against a refusal is a different act, and is named as one.
    const appealed = describeReturnCaseAccount(
      [accountEvent({ fromStatus: 'rejected', toStatus: 'appealed', actorRole: 'buyer' })],
      accountReader('seller'),
    );
    expect(appealed[0].text).toBe('The buyer asked Thryft to review the decision');
  });

  it('has a line for every transition this application can record, newest first', () => {
    const recorded: Array<[ReturnCaseStatus | null, ReturnCaseStatus]> = [
      [null, 'requested'],
      ['requested', 'evidence_review'],
      ['evidence_review', 'evidence_review'],
      ['requested', 'approved'],
      ['requested', 'rejected'],
      ['approved', 'reverse_shipped'],
      ['reverse_shipped', 'reverse_shipped'],
      ['reverse_shipped', 'received'],
      ['received', 'inspected'],
      ['inspected', 'remedy_proposed'],
      ['remedy_proposed', 'remedy_accepted'],
      ['remedy_accepted', 'refund_confirmed'],
      ['rejected', 'appealed'],
      ['appealed', 'closed'],
      ['approved', 'closed'],
      ['remedy_proposed', 'closed'],
    ];
    const events = recorded.map(([fromStatus, toStatus], index) =>
      accountEvent({ id: `event-${index}`, fromStatus, toStatus, actorRole: 'seller' }),
    );

    const lines = describeReturnCaseAccount(events, accountReader('buyer'));

    // Nothing a case has been through is left unrendered: a state the app can name is
    // a state the account states.
    expect(lines).toHaveLength(recorded.length);
    expect(lines.map((line) => line.id)).toEqual(
      recorded.map((_, index) => `event-${index}`).reverse(),
    );
    for (const line of lines) {
      expect(line.text.trim().length).toBeGreaterThan(0);
      expect(line.text).not.toMatch(/undefined|null/);
      expect(line.spoken.startsWith(line.text)).toBe(true);
    }
  });

  it('renders nothing it cannot read', () => {
    // A state this application has no wording for is not a state it describes.
    expect(
      describeReturnCaseAccount(
        [accountEvent({ toStatus: 'awaiting_payment' as unknown as ReturnCaseStatus })],
        accountReader('buyer'),
      ),
    ).toEqual([]);
    expect(describeReturnCaseAccount([], accountReader('buyer'))).toEqual([]);
    expect(describeReturnCaseAccount(null, accountReader('buyer'))).toEqual([]);
    expect(
      describeReturnCaseAccount(
        [accountEvent({ id: 'known', toStatus: 'approved' }),
         accountEvent({ id: 'unknown', toStatus: 'awaiting_payment' as unknown as ReturnCaseStatus })],
        accountReader('buyer'),
      ).map((line) => line.id),
    ).toEqual(['known']);
  });
});

// ── What a case is about, on the surface being asked to decide it ─────────────
//
// `basis`, `description` and `evidence` are on every case read. Until this pass no
// surface showed any of them, so these are the boundaries the wording that changed
// that is held to: which entitlement is named and when it may be said, whose
// sentence a statement is, and what an attachment may be called.

/**
 * The attachments a case's record holds, in the shape the record holds them.
 *
 * Each entry carries the id the record issued for it (`return_case_evidence.id`,
 * backend 381_return_case_evidence_identity.sql), because that is the fact the
 * surface needs: a case whose evidence is a list of addresses can be described, but
 * it cannot be acted on. A fixture of addresses could not state the case that
 * matters here either — the same photograph attached twice is two attachments, and
 * only the ids say so.
 */
function evidenceItems(urls: string[]): ReturnCaseEvidenceItem[] {
  return urls.map((mediaUrl, index) => ({
    id: `rcev_fixture_${index + 1}`,
    mediaUrl,
    // A recorded time for a row a route wrote. No surface renders it today, and the
    // resolvers under test here never read it.
    addedAt: '2026-08-01T10:00:00.000Z',
  }));
}

function claimFacts(over: {
  basis?: ReturnBasis;
  status?: ReturnCaseStatus;
  reason?: string;
  description?: string | null;
  evidence?: string[];
}) {
  return {
    basis: over.basis ?? 'statutory',
    status: over.status ?? 'requested',
    // An empty reason is what an unclassified case looks like to this client, and it is
    // the default so a fixture has to ask to be given a category.
    reason: over.reason ?? '',
    description: over.description ?? null,
    evidence: evidenceItems(over.evidence ?? []),
  };
}

describe('the substance a return case is decided on', () => {
  it('names the entitlement a decision on the return is being taken under', () => {
    // 'protection' is only ever stored when the order carried a buyer protection fee
    // (backend src/routes/returns.ts), so the sentence that names it is a copy of
    // that row. The others name what their own rows say.
    const underProtection = describeReturnCaseEntitlement(
      claimFacts({ basis: 'protection', status: 'requested' }),
    );
    const underRights = describeReturnCaseEntitlement(
      claimFacts({ basis: 'statutory', status: 'requested' }),
    );
    const underPolicy = describeReturnCaseEntitlement(
      claimFacts({ basis: 'voluntary', status: 'evidence_review' }),
    );

    expect(underProtection).toContain('Buyer protection');
    expect(underRights).not.toContain('Buyer protection');
    expect(underRights).toContain('statutory rights');
    expect(underPolicy).toContain('own returns policy');

    // An entitlement is not a verdict. The record states what the return was opened
    // under; nothing here may tell either party how it will end.
    for (const line of [underProtection, underRights, underPolicy]) {
      expect(line).not.toBeNull();
      expect(line).not.toMatch(/must|guarantee|will be refunded/i);
    }
  });

  it('stops stating the entitlement once the return itself has been conceded', () => {
    // Every one of these states is only reachable after the seller accepted the
    // return (VALID_TRANSITIONS), so the entitlement is no longer what is in dispute.
    const conceded: ReturnCaseStatus[] = [
      'reverse_shipped', 'received', 'inspected',
      'remedy_proposed', 'remedy_accepted', 'refund_confirmed',
    ];
    for (const status of conceded) {
      expect(describeReturnCaseEntitlement(claimFacts({ basis: 'protection', status }))).toBeNull();
    }

    // While the return is what is being decided, the seller is told what it rests on.
    // 'rejected', 'appealed' and 'closed' are included because a reader of a refused
    // or ended case is reading a decision, and this is the fact that decision was
    // made under.
    const inPlay: ReturnCaseStatus[] = [
      'requested', 'evidence_review', 'rejected', 'appealed', 'closed',
    ];
    for (const status of inPlay) {
      expect(
        describeReturnCaseEntitlement(claimFacts({ basis: 'protection', status })),
      ).toContain('Buyer protection');
    }
  });

  it('states no entitlement the record did not name', () => {
    // The server's vocabulary can grow before this client's does. When it has, the
    // honest surface says nothing about the basis rather than guessing one.
    expect(
      describeReturnCaseEntitlement(
        claimFacts({ basis: 'seller_guarantee' as unknown as ReturnBasis }),
      ),
    ).toBeNull();
  });

  it('attributes the buyer’s own account to whichever side is reading it', () => {
    const written = 'The lining came away from the shoulder seam the first time I opened the box.';
    const forBuyer = describeReturnCaseStatement(claimFacts({ description: written }), 'buyer');
    const forSeller = describeReturnCaseStatement(claimFacts({ description: written }), 'seller');

    expect(forBuyer?.attribution).toBe('You wrote when you asked for this return');
    expect(forSeller?.attribution).toBe('The buyer wrote when they asked for this return');

    // The sentence is the same one for both readers: what changes is who is told it
    // is theirs, never what they were told.
    expect(forSeller?.quote).toBe(forBuyer?.quote);
    expect(forBuyer?.quote).toBe(`“${written}”`);
    expect(forSeller?.spoken.startsWith(forSeller!.attribution)).toBe(true);
    expect(forSeller?.spoken).toContain(written);
  });

  it('says nothing about a statement nobody wrote, and adds nothing to one they did', () => {
    expect(describeReturnCaseStatement(claimFacts({ description: null }), 'seller')).toBeNull();
    expect(describeReturnCaseStatement(claimFacts({ description: '' }), 'seller')).toBeNull();
    expect(describeReturnCaseStatement(claimFacts({ description: '   \n\t  ' }), 'buyer')).toBeNull();

    // Whitespace is not part of anyone's sentence, and the quotation marks around a
    // statement are the only thing this application puts around it.
    expect(
      describeReturnCaseStatement(claimFacts({ description: '  scratched on arrival  ' }), 'buyer')
        ?.quote,
    ).toBe('“scratched on arrival”');
  });

  it('names an attachment by whose it is and where it sits in the record', () => {
    // Only the buyer may attach evidence to a return case — the server answers 403
    // with "Only the buyer can upload evidence" — so naming them is the server's
    // rule. The ordinal and total are said because a row of thumbnails is not a
    // count to anyone reading it out, and because an attachment whose preview failed
    // is still a known part of the record.
    expect(returnCaseEvidenceLabel(0, 1, 'seller'))
      .toBe('Evidence attachment 1 of 1 the buyer added to this return');
    expect(returnCaseEvidenceLabel(2, 4, 'seller'))
      .toBe('Evidence attachment 3 of 4 the buyer added to this return');
    expect(returnCaseEvidenceLabel(3, 4, 'buyer'))
      .toBe('Evidence attachment 4 of 4 you added to this return');
  });

  it('resolves attachments as the record holds them, not as a surface would prefer them', () => {
    const attachments = describeReturnCaseEvidence(
      claimFacts({
        evidence: [
          'https://cdn.test/seam.jpg',
          '   ',
          '',
          'https://cdn.test/lining.mp4',
          'https://cdn.test/seam.jpg',
        ],
      }),
      'seller',
    );

    // A blank entry is not an attachment, so it is not counted as one. A repeat is a
    // repeat in the record: a surface that quietly de-duplicates tells the reader the
    // buyer sent fewer things than they sent, on the very evidence a decision rests
    // on. The total each one is named with is the total that is actually there.
    expect(attachments.map((item) => item.uri)).toEqual([
      'https://cdn.test/seam.jpg',
      'https://cdn.test/lining.mp4',
      'https://cdn.test/seam.jpg',
    ]);
    expect(attachments.map((item) => item.index)).toEqual([0, 1, 2]);
    expect(attachments.map((item) => item.total)).toEqual([3, 3, 3]);
    expect(attachments.map((item) => item.label)).toEqual([
      'Evidence attachment 1 of 3 the buyer added to this return',
      'Evidence attachment 2 of 3 the buyer added to this return',
      'Evidence attachment 3 of 3 the buyer added to this return',
    ]);

    // What is called a video is decided by the same URI rule the app's media viewer
    // uses to decide what it is playing, not by what a surface would find convenient.
    expect(attachments.map((item) => item.isVideo)).toEqual([false, true, false]);

    // The identity travels with the entry. Those ids are the ones the fixture — standing
    // in for `return_case_evidence` — carries; a surface that renumbered them, or keyed a
    // thing by its address, would have nothing left to hand a removal control when two
    // attachments share an address, which is exactly the case this record exists to name.
    expect(attachments.map((item) => item.id)).toEqual([
      'rcev_fixture_1',
      'rcev_fixture_4',
      'rcev_fixture_5',
    ]);

    // The same attachments, named to the reader who added them.
    expect(
      describeReturnCaseEvidence(
        claimFacts({ evidence: ['https://cdn.test/seam.jpg'] }),
        'buyer',
      ).map((item) => item.label),
    ).toEqual(['Evidence attachment 1 of 1 you added to this return']);

    // A case with no attachments has no attachments, and nothing is said about them.
    expect(describeReturnCaseEvidence(claimFacts({}), 'buyer')).toEqual([]);
  });

  it('only offers an attachment to a reader and a case that can still take one', () => {
    // The room is the server's arithmetic, not a product rule this client invented:
    // both contracts cap a case at 20 attachments, and only the buyer may append one,
    // at 'requested' or 'evidence_review' (backend src/routes/returns.ts). Held at
    // the number rather than at the constant, so drift at either end is found here.
    expect(describeReturnCaseEvidenceRoom(claimFacts({ status: 'requested' }), 'buyer'))
      .toEqual({ room: 20, canAdd: true, canEdit: false });

    // A seller is not the reader the route accepts — it answers anyone else with 403 —
    // and a case whose facts are no longer the buyer's to change is not open.
    expect(describeReturnCaseEvidenceRoom(claimFacts({ status: 'requested' }), 'seller')).toBeNull();
    for (const status of ['approved', 'reverse_shipped', 'inspected', 'refund_confirmed', 'closed'] as const) {
      expect(
        describeReturnCaseEvidenceRoom(claimFacts({ status }), 'buyer'),
        `${status} is not open for evidence`,
      ).toBeNull();
    }

    const held = (count: number) =>
      Array.from({ length: count }, (_, index) => `https://cdn.test/${index}.jpg`);

    expect(
      describeReturnCaseEvidenceRoom(
        claimFacts({ status: 'evidence_review', evidence: held(19) }),
        'buyer',
      ),
    ).toEqual({ room: 1, canAdd: true, canEdit: true });

    // A full case has no room, and the control that would only produce a refusal is
    // what the surface is not allowed to offer (§11). A case full of attachments can
    // still have one taken back off it, which is a different question with a
    // different answer - the ceiling says nothing can be added, it says nothing about
    // what can be removed.
    expect(
      describeReturnCaseEvidenceRoom(
        claimFacts({ status: 'evidence_review', evidence: held(20) }),
        'buyer',
      ),
    ).toEqual({ room: 0, canAdd: false, canEdit: true });

    // A record already holding more than the cap is a record, not an error to
    // correct here: the answer is that nothing more fits, never a negative room.
    expect(
      describeReturnCaseEvidenceRoom(
        claimFacts({ status: 'evidence_review', evidence: held(23) }),
        'buyer',
      ),
    ).toEqual({ room: 0, canAdd: false, canEdit: true });

    // A case holding nothing has nothing to take off it, however much room it has.
    expect(
      describeReturnCaseEvidenceRoom(claimFacts({ status: 'evidence_review' }), 'buyer')?.canEdit,
    ).toBe(false);
  });

  it('gives a removal the object it acts on', () => {
    // The precondition for DELETE /return-cases/:id/evidence/:evidenceId, stated at the layer
    // that has to honour it: a tile can only hand a removal the record's identity if the case
    // read carried one and the surface passed it through. Before return_case_evidence existed
    // the only removal this application had restated the case's whole list minus the first
    // address match - and on a case holding the same photograph twice that took off whichever
    // row the scan reached first, not the one the buyer pointed at.
    const caseFacts = claimFacts({
      status: 'evidence_review',
      evidence: ['https://cdn.test/same.jpg', 'https://cdn.test/same.jpg'],
    });
    const [first, second] = describeReturnCaseEvidence(caseFacts, 'buyer');

    expect(first.uri).toBe('https://cdn.test/same.jpg');
    expect(second.uri).toBe('https://cdn.test/same.jpg');
    // Two attachments, two identities. Nothing here derives one from the address, because the
    // address is the one thing that cannot tell them apart.
    expect(first.id).not.toBe(second.id);
    expect(first.id).toBe(caseFacts.evidence[0].id);
    expect(second.id).toBe(caseFacts.evidence[1].id);

    // A case that holds attachments can have one taken back off it, and the surface that offers
    // the control reaches that decision from the same record (§11 - the control appears only
    // where the record will accept the act).
    expect(describeReturnCaseEvidenceRoom(caseFacts, 'buyer')?.canEdit).toBe(true);

    // The words the control carries name which attachment it acts on, in the same ordinal the
    // attachment itself is named by - "remove" with no object is an instruction nobody can act
    // on. Only the buyer ever sees it, so there is no second wording.
    expect(returnCaseEvidenceRemoveLabel(1, 3))
      .toBe('Take evidence attachment 2 of 3 off this return');
  });

  it('names the reason a case was opened under, and says nothing about one it cannot name', () => {
    // The categories are the server's: RETURN_REQUEST_REASONS in backend
    // src/routes/returns.ts, validated by z.enum at POST /orders/:orderId/return-request.
    // Before that contract existed the route accepted up to 200 characters of prose, the
    // merchant dashboard sent a category id from its own picker, and this app sent the
    // literal string 'return' for every case it opened - which is why no surface could
    // say what a case was about.
    const damaged = describeReturnCaseReason(claimFacts({ reason: 'damaged' }));
    expect(damaged?.label).toBe('Arrived damaged');
    expect(damaged?.guidance).toContain('damaged in transit');

    // A category is named in the words every surface of this product already uses for
    // it. Two clients naming one case two ways is the defect the shared list closes.
    for (const [code, label] of [
      ['not_as_described', 'Item not as described'],
      ['wrong_item', 'Wrong item sent'],
      ['authenticity', 'Authenticity concern'],
      ['missing_contents', 'Missing contents'],
      ['changed_mind', 'Other reason'],
    ] as const) {
      expect(describeReturnCaseReason(claimFacts({ reason: code }))?.label, code).toBe(label);
    }

    // Fail-closed on a value the list does not name. A case opened before the taxonomy
    // existed keeps whatever it was given, and calling that a category would be claiming
    // a thing the record never said (§11) - the buyer's own account still carries the
    // section in that case.
    for (const unclassified of ['return', 'Not as described', 'arrived damaged yesterday', '', '   ']) {
      expect(describeReturnCaseReason(claimFacts({ reason: unclassified })), unclassified).toBeNull();
    }
  });

  it('keeps this clients reason list the one the server validates', () => {
    // The codes are the contract and each client writes its own wording for them, so the
    // lists have to be checked against each other rather than trusted. If the server
    // gains a category this app does not carry, a case opened under it would be accepted
    // on write and read back as unclassified - the exact drift a mirror only survives
    // without.
    const serverSource = fs.readFileSync(
      path.resolve(__dirname, '../../../backend/api/src/routes/returns.ts'),
      'utf8',
    );
    const declared = serverSource.match(
      /export const RETURN_REQUEST_REASONS = \[([\s\S]*?)\] as const/,
    );
    expect(declared, 'the server no longer declares the list this client mirrors').not.toBeNull();
    const codes = [...(declared as RegExpExecArray)[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
    expect(codes.length).toBeGreaterThanOrEqual(6);
    expect(RETURN_REQUEST_OPTIONS.map((option) => option.code)).toEqual(codes);

    // Every category the server accepts has to be offerable, or the picker would refuse a
    // request the API takes (§11 in the other direction: a control that cannot lead to a
    // case the record would hold).
    for (const code of codes) {
      expect(RETURN_REQUEST_OPTIONS.some((option) => option.code === code), code).toBe(true);
    }
  });

  it('keeps the evidence a reason asks for the number the server states it at', () => {
    // Naming a category only pays for itself if the record can also say what would decide
    // it. That decision is the server's - RETURN_REQUEST_MEDIA_REQUIREMENTS in backend
    // src/routes/returns.ts - and this app mirrors it so the form can ask for it before a
    // case is opened. A mirror is only safe while something checks it, and the reason this
    // one exists is that the app used to hold the policy in its own screen and hold it
    // backwards: OrderSupportScreen's map said `return: { needsPhotos: false }` while the
    // same screen showed a photograph picker for a complaint about the same damage, so no
    // return this app opened ever carried any evidence.
    const serverSource = fs.readFileSync(
      path.resolve(__dirname, '../../../backend/api/src/routes/returns.ts'),
      'utf8',
    );
    const stated = serverSource.match(
      /export const RETURN_REQUEST_MEDIA_REQUIREMENTS[^=]*= \{([\s\S]*?)\n\};/,
    );
    expect(stated, 'the server no longer states what each reason asks for as evidence').not.toBeNull();
    const requirements = new Map(
      [...(stated as RegExpExecArray)[1].matchAll(/^\s*([a-z_]+):\s*(\d+),?$/gm)].map(
        (match) => [match[1], Number(match[2])] as const,
      ),
    );
    expect(requirements.size).toBeGreaterThanOrEqual(5);

    for (const option of RETURN_REQUEST_OPTIONS) {
      const minimum = requirements.get(option.code);
      if (minimum === undefined) {
        // No entry on the server means the claim does not turn on a photograph of the item.
        // The client says the same thing by carrying nothing, rather than inventing a
        // requirement to hang a picker on.
        expect(option.evidence, option.code).toBeNull();
        continue;
      }
      expect(option.evidence?.minimumCount, option.code).toBe(minimum);
    }

    // The same claim about the item is asked the same way whether it arrives as a complaint
    // or as a return. That is the defect this section exists to remove: OrderSupportScreen
    // showed a photograph picker, with copy about photographing the damage, to a complaint
    // that an item arrived damaged, and showed nothing at all to a return opened for the same
    // item in the same condition.
    for (const claim of ['not_as_described', 'damaged', 'wrong_item'] as const) {
      const asTicket = resolveOrderSupportEvidenceAsk(claim, null);
      const asReturn = resolveOrderSupportEvidenceAsk('return', claim);
      expect(asTicket?.required, claim).toBe(true);
      expect(asReturn?.required, claim).toBe(true);
      expect(asReturn?.hintKey, claim).toBe(asTicket?.hintKey);
    }

    // A claim that turns on nothing the buyer can photograph is still offered the picker,
    // and named as optional. And a return whose reason has not been answered is not a claim
    // yet, so nothing is asked for it (§11).
    expect(resolveOrderSupportEvidenceAsk('return', 'changed_mind')?.required).toBe(false);
    expect(resolveOrderSupportEvidenceAsk('return', 'changed_mind')?.minimumCount).toBeNull();
    for (const unanswered of [
      ['return', null],
      [null, null],
      ['a_topic_this_product_does_not_have', null],
    ] as const) {
      expect(resolveOrderSupportEvidenceAsk(unanswered[0], unanswered[1]), unanswered.join('/')).toBeNull();
    }
  });

  it('only asks for evidence with copy that actually exists', () => {
    // A hint key that resolves to nothing renders the key. On a form where a person is
    // deciding what to photograph, that is a visible defect and not a translation detail, so
    // the keys the reason list hands the form are checked against the catalog the form reads.
    const catalog = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../i18n/locales/en.json'), 'utf8'),
    ) as Record<string, Record<string, Record<string, string>>>;

    for (const option of RETURN_REQUEST_OPTIONS) {
      const hintKey = option.evidence?.hintKey;
      if (!hintKey) continue;
      const key = hintKey.split('.').pop() as string;
      expect(catalog.support?.orderSupport?.[key], hintKey).toEqual(expect.any(String));
      expect((catalog.support.orderSupport[key] ?? '').trim().length).toBeGreaterThan(10);
    }
  });

  it('states a case is short of evidence only from what the record says it asked for', () => {
    // The requirement arrives on the case read (evidenceExpectationForReason in backend
    // src/routes/returns.ts). This resolver does arithmetic on that and on the attachments
    // the same read carries, and nothing else: it is not allowed to decide what a return
    // should have included.
    const short = describeReturnCaseEvidenceShortfall({
      evidenceExpectation: { minimumCount: 2 },
      evidence: evidenceItems(['https://cdn.test/damage.jpg']),
    });
    expect(short?.shortBy).toBe(1);
    expect(short?.attachedCount).toBe(1);
    expect(short?.line).toContain('2 photographs');
    expect(short?.line).toContain('1 has been attached');
    // A fact about the record, never a prediction about how the case ends.
    expect(short?.line).not.toMatch(/will|likely|refus|reject/i);

    expect(describeReturnCaseEvidenceShortfall({
      evidenceExpectation: { minimumCount: 1 },
      evidence: [],
    })?.line).toContain('1 photograph. 0 have been attached');

    // A case that holds what its reason asked for has nothing to report about evidence.
    for (const urls of [
      ['https://cdn.test/a.jpg', 'https://cdn.test/b.jpg'],
      Array.from({ length: 6 }, (_, index) => `https://cdn.test/${index}.jpg`),
    ]) {
      expect(describeReturnCaseEvidenceShortfall({
        evidenceExpectation: { minimumCount: 2 },
        evidence: evidenceItems(urls),
      })).toBeNull();
    }

    // A repeat is a row the record holds, so it counts as one attachment: the buyer sent that
    // photograph twice, and the shortfall is arithmetic on what the case holds, not on how many
    // distinct things they thought about.
    expect(describeReturnCaseEvidenceShortfall({
      evidenceExpectation: { minimumCount: 2 },
      evidence: evidenceItems(['https://cdn.test/same.jpg', 'https://cdn.test/same.jpg']),
    })).toBeNull();

    // Null and absent are the same answer to a surface: the reason asks for nothing, the
    // reason is one this client cannot read, or the read predates the field. In none of
    // those is there anything true to say (§11).
    for (const expectation of [null, undefined, { minimumCount: 0 }, { minimumCount: -1 }]) {
      expect(describeReturnCaseEvidenceShortfall({
        evidenceExpectation: expectation,
        evidence: [],
      }), JSON.stringify(expectation)).toBeNull();
    }
  });

  it('reads a request for more evidence only while the record is still waiting on one', () => {
    // POST /return-cases/:id/evidence-request records the ask as an act on the case, which is
    // where both parties read it. What a surface may show is whether that act is still what the
    // case is waiting on, and that is a fact about the order things happened in - so it is read
    // from the record the case read already carries, in the same order the account reads it, and
    // never inferred from what a seller is presumed to want (§11).
    const ask = accountEvent({
      fromStatus: 'requested',
      toStatus: 'evidence_review',
      actorRole: 'seller',
      reason: 'A photograph of the sole, please.',
      metadata: { evidenceRequested: true },
    });

    const forBuyer = describeReturnCaseEvidenceAsk({ status: 'evidence_review' }, [ask], 'buyer');
    expect(forBuyer?.note).toBe('A photograph of the sole, please.');
    expect(forBuyer?.line)
      .toBe('The seller has asked for more evidence on this return: “A photograph of the sole, please.”.');

    // Attribution is part of the fact. The same outstanding ask reads differently to the person
    // who made it, which is what keeps a seller from restating a request they can already see.
    const forSeller = describeReturnCaseEvidenceAsk({ status: 'evidence_review' }, [ask], 'seller');
    expect(forSeller?.line)
      .toBe('You asked the buyer for more evidence on this return: “A photograph of the sole, please.”.');

    // An ordinary upload is not a request. Neither is a case with nothing on its record.
    expect(describeReturnCaseEvidenceAsk(
      { status: 'evidence_review' },
      [accountEvent({ actorRole: 'buyer', reason: 'Additional evidence uploaded' })],
      'seller',
    )).toBeNull();
    expect(describeReturnCaseEvidenceAsk({ status: 'requested' }, [], 'buyer')).toBeNull();
    expect(describeReturnCaseEvidenceAsk({ status: 'requested' }, null, 'buyer')).toBeNull();

    // Answered. The next thing done to the case - the buyer sending what was asked for, an
    // attachment taken back, a decision, an escalation - is the record saying this request is no
    // longer what it is waiting on. A surface that kept repeating it would be asking the reader
    // for something the record shows has already been done.
    const answered = describeReturnCaseEvidenceAsk(
      { status: 'evidence_review' },
      [
        ask,
        accountEvent({
          fromStatus: 'evidence_review',
          toStatus: 'evidence_review',
          actorRole: 'buyer',
          reason: 'Additional evidence uploaded',
          metadata: { addedCount: 1, removedCount: 0, heldCount: 2 },
        }),
      ],
      'buyer',
    );
    expect(answered).toBeNull();

    // A case that has moved on is not waiting for anything, however recently somebody asked.
    for (const status of ['approved', 'rejected', 'reverse_shipped', 'received', 'closed'] as const) {
      expect(
        describeReturnCaseEvidenceAsk({ status }, [ask], 'buyer'),
        status,
      ).toBeNull();
    }

    // The note is what the route requires, so a record holding an ask without one is not a
    // surface's licence to invent what was wanted: the line says the request and quotes nothing.
    const bare = describeReturnCaseEvidenceAsk(
      { status: 'requested' },
      [accountEvent({
        fromStatus: 'requested',
        toStatus: 'evidence_review',
        actorRole: 'seller',
        reason: '   ',
        metadata: { evidenceRequested: true },
      })],
      'buyer',
    );
    expect(bare?.note).toBeNull();
    expect(bare?.line).toBe('The seller has asked for more evidence on this return.');
  });

  it('answers the same question for a surface that was given the row’s answer instead of the events', () => {
    // A case read carries the events, and the case's account reads them. A list of cases does not
    // read an event log per row: its read states this answer on the row itself (backend
    // routes/returns.ts, returnCaseEvidenceAskOpenSql, surfaced as listContext.evidenceRequested
    // and returnCase.evidenceRequested). Both surfaces ask this one function, because a header
    // line counting a case as the reader's work above a row that describes it differently is the
    // defect the shared server predicate exists to prevent - and it would come straight back if
    // the row and the account each worked the question out separately.
    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { stated: true })).toBe(true);
    expect(returnCaseEvidenceAskOutstanding({ status: 'requested' }, { stated: true })).toBe(true);

    // Nothing stated is nothing outstanding. An absent field, a false one, and a value that is not
    // the stated boolean all say the same thing: this case has not been asked for anything.
    for (const record of [{}, { stated: undefined }, { stated: null }, { stated: 'true' }, { stated: 1 }]) {
      expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, record)).toBe(false);
    }

    // Outside the window in which evidence can still change what a case was decided from, nothing
    // is outstanding whatever a row carried: there is nothing left for a request to ask for, and
    // this is the same bound both evidence routes enforce.
    for (const status of [
      'approved', 'reverse_shipped', 'received', 'inspected', 'remedy_proposed', 'remedy_accepted',
      'refund_confirmed', 'appealed', 'rejected', 'closed',
    ] as const) {
      expect(returnCaseEvidenceAskOutstanding({ status }, { stated: true })).toBe(false);
    }

    // Where a surface holds the record, the record is the finer fact and decides it: the request
    // stands on a case only while it is the most recent act on that case.
    const ask = accountEvent({
      fromStatus: 'requested',
      toStatus: 'evidence_review',
      actorRole: 'seller',
      reason: 'A photograph of the sole, please.',
      metadata: { evidenceRequested: true },
    });
    const uploaded = accountEvent({
      fromStatus: 'evidence_review',
      toStatus: 'evidence_review',
      actorRole: 'buyer',
      reason: 'Additional evidence uploaded',
    });

    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { events: [ask] })).toBe(true);
    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { events: [ask, uploaded] })).toBe(false);

    // A row-level summary that outstayed the record follows the record, not the other way round.
    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { events: [ask, uploaded], stated: true })).toBe(false);

    // An empty event list carries no claim of its own, in either direction.
    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { events: [] })).toBe(false);
    expect(returnCaseEvidenceAskOutstanding({ status: 'evidence_review' }, { events: [], stated: true })).toBe(true);
  });
});
