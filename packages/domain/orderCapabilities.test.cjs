'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./orderCapabilities.js');
const status = require('./orderStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const base = {
  hasOpenResolution: false,
  hasReview: false,
  hasTracking: false,
  isSubmitting: false,
};
const ctx = (over) => ({ ...base, ...over });

// ─── Buyer lifecycle ─────────────────────────────────────────────────────────

test('buyer created → pay primary, cancel available', () => {
  const r = m.resolveOrderCapabilityCore(ctx({ status: 'created', role: 'buyer' }));
  assert.equal(r.primaryAction, 'pay');
  assert.equal(r.canCancel, true);
  assert.equal(r.canConfirmDelivery, false);
  assert.equal(r.nextActionHintId, 'buyerPay');
});

test('buyer in-transit with tracking → track primary; without tracking → no primary, never confirm_delivery', () => {
  const withTrack = m.resolveOrderCapabilityCore(ctx({ status: 'in transit', role: 'buyer', hasTracking: true }));
  assert.equal(withTrack.primaryAction, 'track_order');
  assert.equal(withTrack.canConfirmDelivery, false, 'receipt confirmation must not exist during transit — it releases escrow');

  const noTrack = m.resolveOrderCapabilityCore(ctx({ status: 'in transit', role: 'buyer', hasTracking: false }));
  assert.equal(noTrack.primaryAction, null);
  assert.equal(noTrack.canTrack, false);
  assert.equal(noTrack.nextActionHintId, 'buyerInTransit');
});

test('carrier failure keeps money in flight — buyer primary is resolution, tracking stays secondary', () => {
  const open = m.resolveOrderCapabilityCore(ctx({ status: 'delivery failed', role: 'buyer', hasTracking: true, hasOpenResolution: true }));
  assert.equal(open.primaryAction, 'view_resolution');
  assert.ok(open.secondaryActions.includes('track_order'), 'tracking remains a secondary evidence action');

  const none = m.resolveOrderCapabilityCore(ctx({ status: 'returned', role: 'buyer' }));
  assert.equal(none.primaryAction, 'report_issue');
  assert.equal(none.canReportIssue, true);
});

test('buyer delivered → inspect before review; hasReview → view_review; auto feedback labelled by hint id', () => {
  const fresh = m.resolveOrderCapabilityCore(ctx({ status: 'delivered', role: 'buyer' }));
  assert.equal(fresh.primaryAction, 'inspect');
  assert.equal(fresh.canInspect, true);
  assert.equal(fresh.canConfirmDelivery, true);
  assert.equal(fresh.nextActionHintId, 'buyerDeliveredCheck');

  const reviewed = m.resolveOrderCapabilityCore(ctx({ status: 'delivered', role: 'buyer', hasReview: true }));
  assert.equal(reviewed.primaryAction, 'view_review');
  assert.equal(reviewed.nextActionHintId, 'buyerDeliveredReview');

  const auto = m.resolveOrderCapabilityCore(ctx({ status: 'delivered', role: 'buyer', hasReview: true, reviewIsAuto: true }));
  assert.equal(auto.nextActionHintId, 'buyerDeliveredAuto', 'auto feedback must not claim the buyer submitted a review');
});

// ─── Seller lifecycle ────────────────────────────────────────────────────────

test('seller paid → dispatch primary; verification hold suppresses canDispatch', () => {
  const open = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'seller' }));
  assert.equal(open.primaryAction, 'dispatch');
  assert.equal(open.canDispatch, true);
  assert.equal(open.canProposeExtension, true);
  assert.equal(open.canRespondExtension, false);

  const held = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'seller', verificationBlocksDispatch: true }));
  assert.equal(held.canDispatch, false, 'verification hold must suppress dispatch — the API answers 409 VERIFICATION_PENDING');
  // primaryAction mirrors the pre-extraction resolver exactly: the tree keys
  // on status, the flag gates the affordance. Clients render the flag.
  assert.equal(held.primaryAction, 'dispatch');
});

test('pending extension flips propose/respond between the parties', () => {
  const ext = { id: 'e1', days: 3, proposedShipBy: '2026-12-01', proposedBy: 's', status: 'pending', createdAt: '2026-11-01' };
  const seller = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'seller', dispatchExtension: ext }));
  assert.equal(seller.canProposeExtension, false, 'a pending extension blocks proposing another');
  const buyer = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'buyer', dispatchExtension: ext }));
  assert.equal(buyer.canRespondExtension, true);
  const accepted = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'buyer', dispatchExtension: { ...ext, status: 'accepted' } }));
  assert.equal(accepted.canRespondExtension, false, 'only pending extensions are respondable');
});

test('seller carrier failure → tracking primary when evidence exists', () => {
  const r = m.resolveOrderCapabilityCore(ctx({ status: 'in transit', role: 'seller', hasTracking: true }));
  // 'in transit' is not a carrier-failure status — seller gets no primary there
  assert.equal(r.primaryAction, null);
  const failed = m.resolveOrderCapabilityCore(ctx({ status: 'delivery failed', role: 'seller', hasTracking: true }));
  assert.equal(failed.primaryAction, 'track_order');
});

// ─── Terminal / cancelled ────────────────────────────────────────────────────

test('cancelled order offers no report/issue/contact and no primary', () => {
  for (const role of ['buyer', 'seller']) {
    const r = m.resolveOrderCapabilityCore(ctx({ status: 'cancelled', role }));
    assert.equal(r.canContact, false);
    assert.equal(r.canReportIssue, false);
    assert.equal(r.primaryAction, null);
    assert.equal(r.nextActionHintId, null);
  }
});

test('open resolution pre-empts the hint and injects view_resolution secondary', () => {
  const r = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'buyer', hasOpenResolution: true }));
  assert.equal(r.nextActionHintId, 'issueOpen');
  assert.ok(r.secondaryActions.includes('view_resolution'));
});

// ─── Snapshot / ship-by derivation ───────────────────────────────────────────

test('shipByDate: server field wins over snapshot; serviceName falls back to carrierId', () => {
  const snap = {
    quoteId: null, quoteHash: null, carrierId: 'ups', serviceCode: null,
    serviceName: null, deliveryMode: 'integrated',
    etaMinDays: 2, etaMaxDays: 4, trackingIncluded: true,
    shipByDate: '2026-11-20', destinationSummary: null, parcelProfile: null,
  };
  const r = m.resolveOrderCapabilityCore(ctx({
    status: 'paid', role: 'seller', fulfilmentSnapshot: snap, shipByDate: '2026-11-25',
  }));
  assert.equal(r.shipByDate, '2026-11-25', 'server-computed deadline (extension-aware) beats the purchase snapshot');
  assert.equal(r.serviceName, 'ups', 'carrierId is the service-name fallback');
  assert.equal(r.deliveryMode, 'integrated');
  assert.deepEqual([r.etaMinDays, r.etaMaxDays], [2, 4]);

  const fallback = m.resolveOrderCapabilityCore(ctx({ status: 'paid', role: 'seller', fulfilmentSnapshot: snap }));
  assert.equal(fallback.shipByDate, '2026-11-20');
});

// ─── Hint vocabulary ─────────────────────────────────────────────────────────

test('every hint id the resolver can emit is in NEXT_ACTION_HINT_IDS', () => {
  const statuses = ['created', 'paid', 'processing', 'shipped', 'in transit', 'out for delivery', 'delivered', 'completed', 'cancelled', 'refunded', 'refunding', 'delivery failed', 'returned'];
  const emitted = new Set();
  for (const statusKey of statuses) {
    for (const role of ['buyer', 'seller']) {
      for (const flags of [
        { hasOpenResolution: false, hasReview: false, hasTracking: false },
        { hasOpenResolution: true, hasReview: false, hasTracking: true },
        { hasOpenResolution: false, hasReview: true, hasTracking: true },
        { hasOpenResolution: false, hasReview: true, reviewIsAuto: true, hasTracking: true },
      ]) {
        const id = m.resolveOrderCapabilityCore(ctx({ status: statusKey, role, ...flags })).nextActionHintId;
        if (id !== null) emitted.add(id);
      }
    }
  }
  for (const id of emitted) {
    assert.ok(m.NEXT_ACTION_HINT_IDS.includes(id), `hint id '${id}' missing from NEXT_ACTION_HINT_IDS`);
  }
  // And the vocabulary covers every id the state machine can produce today.
  assert.deepEqual([...emitted].sort(), [...m.NEXT_ACTION_HINT_IDS].sort());
});

// ─── Explanation vocabulary ──────────────────────────────────────────────────

test('explanation ids cover the authored states and match the clients\' i18n leaf names', () => {
  assert.equal(m.resolveExplanationId('created', 'buyer'), 'createdBuyer');
  assert.equal(m.resolveExplanationId('created', 'seller'), 'createdSeller');
  assert.equal(m.resolveExplanationId('paid', 'seller'), 'paidSeller');
  assert.equal(m.resolveExplanationId('paid', 'buyer'), 'paidBuyer');
  assert.equal(m.resolveExplanationId('in transit', 'buyer'), 'inTransit');
  assert.equal(m.resolveExplanationId('shipped', 'seller'), 'inTransit');
  assert.equal(m.resolveExplanationId('out for delivery', 'buyer'), 'outForDelivery');
  assert.equal(m.resolveExplanationId('delivered', 'buyer'), 'deliveredBuyer');
  assert.equal(m.resolveExplanationId('delivered', 'seller'), 'deliveredSeller');
  assert.equal(m.resolveExplanationId('completed', 'buyer'), 'completed');
  assert.equal(m.resolveExplanationId('cancelled', 'seller'), 'cancelled');
  assert.equal(m.resolveExplanationId('refunded', 'buyer'), 'refunded');
  assert.equal(m.resolveExplanationId('refunding', 'buyer'), 'refunding', 'money still moving — never an empty explanation');
  assert.equal(m.resolveExplanationId('returned', 'seller'), 'returned');
  assert.equal(m.resolveExplanationId('delivery failed', 'buyer'), 'deliveryFailed');
  assert.equal(m.resolveExplanationId('mystery state', 'buyer'), null);
});

test('every explanation id is in EXPLANATION_IDS and en.json carries the leaf', () => {
  const en = JSON.parse(read('frontend/src/i18n/locales/en.json'));
  const leaves = en.orders?.explanation ?? {};
  for (const id of m.EXPLANATION_IDS) {
    assert.ok(typeof leaves[id] === 'string' && leaves[id].length > 0,
      `orders.explanation.${id} missing from en.json — clients would render the raw key`);
  }
});

// ─── Client parity guards ────────────────────────────────────────────────────

test('both clients resolve capabilities through the domain core — no private copies regrow', () => {
  const fe = read('frontend/src/components/orders/orderCapabilities.ts');
  const we = read('web/src/components/orders/capabilities/orderActionCapabilities.ts');
  for (const [name, src] of [['frontend', fe], ['web', we]]) {
    assert.ok(
      src.includes('resolveOrderCapabilityCore'),
      `${name} orderCapabilities must delegate to packages/domain/orderCapabilities`,
    );
    assert.ok(
      !/canDispatch\s*=\s*ctx\.role/.test(src),
      `${name} must not re-derive canDispatch locally — the rule lives in the domain core`,
    );
  }
  // The experience projections share the explanation decision too.
  const feExp = fe;
  const weExp = read('web/src/components/orders/capabilities/orderAttentionExperience.ts');
  assert.ok(feExp.includes('resolveExplanationId'), 'frontend getExplanation must use the domain id resolver');
  assert.ok(weExp.includes('resolveExplanationId'), 'web getExplanation must use the domain id resolver');
});

test('domain core status sets stay aligned with orderStatus vocabulary', () => {
  // The core consumes orderStatus.js sets — a drift there would silently
  // change action resolution. Pin the imports the module actually uses.
  const src = read('packages/domain/orderCapabilities.js');
  for (const name of ['normaliseOrderStatus', 'CANCELLED_STATUSES', 'IN_TRANSIT_STATUSES', 'CARRIER_FAILURE_STATUSES']) {
    assert.ok(src.includes(name), `orderCapabilities.js must consume ${name} from orderStatus`);
    assert.ok(status[name] !== undefined, `orderStatus.js no longer exports ${name}`);
  }
});

// ─── ETA window rule ──────────────────────────────────────────────────────────
// Ten call sites used to convert the same two day bounds by hand. These pin the
// one rule those call sites now share.

test('eta window: both bounds, different → range', () => {
  assert.deepEqual(m.resolveEtaWindow({ minDays: 2, maxDays: 4 }), { kind: 'range', minDays: 2, maxDays: 4 });
});

test('eta window: equal bounds → single, not a degenerate range', () => {
  assert.deepEqual(m.resolveEtaWindow({ minDays: 3, maxDays: 3 }), { kind: 'single', days: 3 });
});

test('eta window: one bound stated is still an answer', () => {
  // The seller-fulfilment copy required BOTH bounds, so a seller who quoted a
  // single number got no ETA on their own dispatch panel, and the web receipt
  // showed none either. A stated bound states a window.
  assert.deepEqual(m.resolveEtaWindow({ minDays: 5, maxDays: null }), { kind: 'single', days: 5 });
  assert.deepEqual(m.resolveEtaWindow({ minDays: null, maxDays: 5 }), { kind: 'single', days: 5 });
  assert.deepEqual(m.resolveEtaWindow({}), null);
  assert.equal(m.resolveEtaWindow(null), null);
});

test('eta window: inverted bounds read as the window the seller meant', () => {
  assert.deepEqual(m.resolveEtaWindow({ minDays: 6, maxDays: 2 }), { kind: 'range', minDays: 2, maxDays: 6 });
  assert.deepEqual(m.resolveEtaWindow({ minDays: 4, maxDays: 4 }), { kind: 'single', days: 4 });
});

test('eta window: a fractional quote never promises an earlier delivery', () => {
  // 2.5 quoted days must not render as "2 days".
  assert.deepEqual(m.resolveEtaWindow({ minDays: 2.1, maxDays: 3.4 }), { kind: 'range', minDays: 3, maxDays: 4 });
  assert.deepEqual(m.resolveEtaWindow({ minDays: 2.5, maxDays: 2.5 }), { kind: 'single', days: 3 });
});

test('eta window: unstated is unstated — no invented zero, no coercion of junk', () => {
  for (const junk of [undefined, null, NaN, Infinity, -1, -0.5, '3', '', {}, true]) {
    assert.equal(m.resolveEtaWindow({ minDays: junk, maxDays: junk }), null, `${String(junk)} is not a day bound`);
  }
  // Zero is a stated same-day window, not an absence.
  assert.deepEqual(m.resolveEtaWindow({ minDays: 0, maxDays: 0 }), { kind: 'single', days: 0 });
});

// ─── Dispatch deadline rule ───────────────────────────────────────────────────
// Three surfaces each measured days-left with their own rolling 24-hour clock,
// so one order could read as "Ship tomorrow" on one screen and "Dispatch today"
// on another while the seller was looking at both.

const AT_NOON = Date.UTC(2026, 11, 3, 12, 0, 0); // 2026-12-03T12:00Z

test('dispatch deadline: a date is counted in dates, not in rolling hours', () => {
  // A deadline at 09:00 on the same calendar day is today's business even at 09:01 —
  // the old Math.ceil over an instant difference called that "1 day left".
  assert.equal(m.resolveDispatchDeadline({ shipByDate: '2026-12-03T09:00:00Z', now: Date.UTC(2026, 11, 3, 9, 1, 0) }).daysLeft, 0);
  assert.equal(m.resolveDispatchDeadline({ shipByDate: '2026-12-03T09:00:00Z', now: Date.UTC(2026, 11, 3, 23, 59, 0) }).daysLeft, 0);
  // Stable across the whole of the deadline day, so a screen cannot flip its own answer.
  assert.equal(m.resolveDispatchDeadline({ shipByDate: '2026-12-04T00:30:00Z', now: Date.UTC(2026, 11, 3, 12, 0, 0) }).daysLeft, 1);
});

test('dispatch deadline: overdue is a past calendar day', () => {
  const r = m.resolveDispatchDeadline({ shipByDate: '2026-12-01T23:00:00Z', now: AT_NOON });
  assert.equal(r.daysLeft, -2);
  assert.equal(r.isOverdue, true);
  assert.equal(r.isUrgent, false, 'past due is not "urgent" — it is already missed');
});

test('dispatch deadline: urgent means today or tomorrow only', () => {
  for (const [iso, expected] of [['2026-12-03T00:00:00Z', true], ['2026-12-04T00:00:00Z', true], ['2026-12-05T00:00:00Z', false]]) {
    const r = m.resolveDispatchDeadline({ shipByDate: iso, now: AT_NOON });
    assert.equal(r.isUrgent, expected, `${iso} urgent=${expected}`);
  }
});

test('dispatch deadline: unstated is null — the client does not invent a deadline', () => {
  for (const junk of [undefined, null, '', 'not a date', 1732348800000]) {
    assert.equal(m.resolveDispatchDeadline({ shipByDate: junk }), null, `${String(junk)} is not a stated deadline`);
  }
});

test('dispatch deadline: no surface re-derives it', () => {
  const surfaces = [
    'frontend/src/components/orders/OrderLedgerRow.tsx',
    'frontend/src/components/chat/ChatTransactionStrip.tsx',
    'frontend/src/hooks/sellerfulfilment/useSellerFulfilmentViewModel.ts',
    'frontend/src/components/sellerfulfilment/fulfilmentViewModels.ts',
  ];
  for (const rel of surfaces) {
    const src = read(rel);
    assert.ok(src.includes('resolveDispatchDeadline'), `${rel} must resolve the deadline through the domain rule`);
    assert.ok(
      !/Math\.ceil\(\s*\(?new Date/.test(src),
      `${rel} must not measure a deadline with its own clock arithmetic`,
    );
  }
});

test('eta window: no client re-derives the rule', () => {  const clients = [
    'frontend/src/components/orders/orderCapabilities.ts',
    'frontend/src/utils/orderDetailLogic.ts',
    'frontend/src/components/sellerfulfilment/fulfilmentViewModels.ts',
    'frontend/src/utils/checkoutFlow.ts',
    'frontend/src/screens/PostageScreen.tsx',
    'web/src/components/orders/capabilities/orderActionCapabilities.ts',
    'web/src/components/orders/OrderReceipt.tsx',
    'web/src/components/settings/PostageView.tsx',
    'web/src/lib/data/fixtures-checkout.ts',
  ];
  for (const rel of clients) {
    const src = read(rel);
    assert.ok(src.includes('resolveEtaWindow'), `${rel} must resolve the window through the domain rule`);
    // Wording may differ per client; deciding single-vs-range may not.
    assert.ok(
      !/etaMinDays\s*===\s*(?:snapshot\.)?etaMaxDays|etaMinDays\s*!==\s*etaMaxDays|minDays\s*===\s*maxDays|min !== max|minDays !== maxDays/.test(src),
      `${rel} must not compare the day bounds itself`,
    );
  }
});
