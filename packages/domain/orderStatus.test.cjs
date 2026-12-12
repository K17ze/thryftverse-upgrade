'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./orderStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/**
 * Quoted members of a declared list. Line comments are stripped first: these
 * blocks are commented with the very words being listed ('refunded'/'refunding'
 * appear in prose next to the entries), and a gate that reads prose as members
 * fails for the wrong reason.
 */
const listMembers = (block) =>
  [...block.replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)].map((match) => match[1]);

test('normaliseOrderStatus folds case, separators and whitespace', () => {
  assert.equal(m.normaliseOrderStatus('  In_Transit  '), 'in transit');
  assert.equal(m.normaliseOrderStatus('OUT-FOR-DELIVERY'), 'out for delivery');
  assert.equal(m.normaliseOrderStatus(''), '');
});

test('classifyOrder maps the lifecycle buckets and nothing else', () => {
  assert.equal(m.classifyOrder('delivered'), 'completed');
  assert.equal(m.classifyOrder('completed'), 'completed');
  assert.equal(m.classifyOrder('cancelled'), 'cancelled');
  assert.equal(m.classifyOrder('refunding'), 'cancelled');
  assert.equal(m.classifyOrder('paid'), 'active');
  // Carrier failure stays active — money is still in flight.
  assert.equal(m.classifyOrder('delivery failed'), 'active');
  assert.equal(m.classifyOrder('mystery'), 'unknown');
});

test('terminal and cancelled predicates agree with the sets', () => {
  assert.equal(m.isTerminalStatus('delivered'), true);
  assert.equal(m.isTerminalStatus('paid'), false);
  assert.equal(m.isCancelledStatus('refunding'), true);
  assert.equal(m.isCancelledStatus('returned'), false);
});

test('needsAction is role-aware over the two needs-action sets', () => {
  assert.equal(m.needsBuyerAction('created'), true);
  assert.equal(m.needsBuyerAction('paid'), false);
  assert.equal(m.needsSellerAction('paid'), true);
  assert.equal(m.needsAction('created', 'buyer'), true);
  assert.equal(m.needsAction('created', 'seller'), false);
});

test('in-transit and carrier-failure sets stay disjoint', () => {
  assert.equal(m.isInTransitStatus('shipped'), true);
  assert.equal(m.isInTransitStatus('delivery failed'), false);
  assert.equal(m.isCarrierFailureStatus('returned'), true);
  assert.equal(m.isCarrierFailureStatus('in transit'), false);
});

test('getStatusTone orders the precedence the clients relied on', () => {
  assert.equal(m.getStatusTone('refunding'), 'pending');
  assert.equal(m.getStatusTone('delivery failed'), 'danger');
  assert.equal(m.getStatusTone('cancelled'), 'danger');
  assert.equal(m.getStatusTone('delivered'), 'success');
  assert.equal(m.getStatusTone('created'), 'pending');
  assert.equal(m.getStatusTone('paid'), 'pending');
  assert.equal(m.getStatusTone('shipped'), 'active');
  assert.equal(m.getStatusTone('mystery'), 'muted');
});

test('the sets are the vocabulary both clients mirrored', () => {
  assert.deepEqual([...m.TERMINAL_STATUSES].sort(), ['cancelled', 'completed', 'delivered', 'refunded', 'returned']);
  assert.deepEqual([...m.CANCELLED_STATUSES].sort(), ['cancelled', 'refunded', 'refunding']);
  assert.equal(m.ACTIVE_STATUSES.size, 9);
  assert.equal(m.IN_TRANSIT_STATUSES.size, 3);
});

// ─── Backend SQL mirror parity ──────────────────────────────────────────────
// backend/api/src/index.ts cannot import this module into SQL text, so it
// carries a hand-written mirror: `classificationSets` (active/completed/
// cancelled) for the orders-list classification filter and inline
// `LOWER(o.status) = '…'` literals for needs_action. The backend persists
// underscored forms ('delivery_failed') where clients see spaced ones
// ('delivery failed') — the same vocabulary under the storage convention, so
// parity is asserted AFTER normaliseOrderStatus, never byte-for-byte.

test('backend classificationSets mirror the domain lifecycle buckets', () => {
  const src = read('backend/api/src/index.ts');
  const blockMatch = src.match(/const classificationSets[\s\S]*?\n    \};/);
  assert.ok(blockMatch, 'backend classificationSets literal not found — the SQL mirror moved; update this parity test');
  const bucket = (name) => {
    const bm = blockMatch[0].match(new RegExp(`${name}:\\s*\\[([\\s\\S]*?)\\]`));
    assert.ok(bm, `${name} bucket missing from classificationSets`);
    return [...bm[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  const norm = (s) => m.normaliseOrderStatus(s);
  assert.deepEqual(
    new Set(bucket('active').map(norm)),
    m.ACTIVE_STATUSES,
    'backend active classification set drifted from domain ACTIVE_STATUSES',
  );
  assert.deepEqual(
    new Set(bucket('completed').map(norm)),
    m.COMPLETED_STATUSES,
    'backend completed classification set drifted from domain COMPLETED_STATUSES',
  );
  assert.deepEqual(
    new Set(bucket('cancelled').map(norm)),
    m.CANCELLED_STATUSES,
    'backend cancelled classification set drifted from domain CANCELLED_STATUSES',
  );
});

test('backend needs_action literals mirror the domain needs-action sets', () => {
  const src = read('backend/api/src/index.ts');
  const blockMatch = src.match(/classification === 'needs_action'[\s\S]*?\} else if \(classification\)/);
  assert.ok(blockMatch, 'backend needs_action branch not found — the SQL mirror moved; update this parity test');
  const branchLiterals = (from, to) => {
    const bm = blockMatch[0].match(new RegExp(`${from}[\\s\\S]*?${to}`));
    assert.ok(bm, `needs_action branch '${from}' not found`);
    return [...bm[0].matchAll(/LOWER\(o\.status\) = '([^']+)'/g)].map((x) => x[1]);
  };
  const norm = (s) => m.normaliseOrderStatus(s);
  assert.deepEqual(
    new Set(branchLiterals("role === 'buyer'", "role === 'seller'").map(norm)),
    m.NEEDS_ACTION_BUYER_STATUSES,
    'backend buyer needs_action literal drifted from domain NEEDS_ACTION_BUYER_STATUSES',
  );
  assert.deepEqual(
    new Set(branchLiterals("role === 'seller'", '\\} else \\{').map(norm)),
    m.NEEDS_ACTION_SELLER_STATUSES,
    'backend seller needs_action literal drifted from domain NEEDS_ACTION_SELLER_STATUSES',
  );
});

// ─── The two vocabularies, checked against the systems that persist them ────
// An order status and a parcel event are different facts about different
// things. Until now nothing in the repository compared the client vocabulary
// with the vocabulary the API and the schema actually persist, so a status
// could appear on one side and not the other, and carrier spellings could sit
// inside the order vocabulary unremarked. These gates are what closes that.

test('the order vocabulary is the API order-status vocabulary', () => {
  const src = read('backend/api/src/index.ts');
  const block = src.match(/const COMMERCE_ORDER_STATUSES = \[[\s\S]*?\] as const;/);
  assert.ok(block, 'backend COMMERCE_ORDER_STATUSES literal not found — the persisted order vocabulary moved; update this gate');
  assert.deepEqual(
    new Set(listMembers(block[0]).map(m.normaliseOrderStatus)),
    m.PERSISTED_ORDER_STATUSES,
    'the API can persist an order status this file does not name, or names one it cannot persist',
  );
});

test('the carrier vocabulary is the persisted parcel-event vocabulary', () => {
  const sql = read('backend/api/src/db/migrations/325_order_parcel_events_lost_damaged.sql');
  const constraint = sql.match(/ADD CONSTRAINT order_parcel_events_event_type_check CHECK \(([\s\S]*?)\);/);
  assert.ok(constraint, 'parcel event_type CHECK not found — a later migration re-declared it; point this gate at the newest one');
  assert.deepEqual(
    new Set(listMembers(constraint[1])),
    m.PARCEL_EVENT_TYPES,
    'the event types the schema admits and the clients read have drifted apart',
  );
});

test("the API's PARCEL_EVENT_TYPES constant is missing a type the schema admits", () => {
  const src = read('backend/api/src/index.ts');
  const block = src.match(/const PARCEL_EVENT_TYPES = \[[\s\S]*?\] as const;/);
  assert.ok(block, 'backend PARCEL_EVENT_TYPES literal not found — update this gate');
  const apiList = new Set(listMembers(block[0]));
  // The one gap is named rather than averaged away: 'handoff_asserted' is a
  // persisted seller assertion (migration 171) that the API's own constant
  // never listed. A client that follows the constant would silently drop the
  // seller's handoff row from a timeline.
  assert.deepEqual(
    [...m.PARCEL_EVENT_TYPES].filter((event) => !apiList.has(event)),
    ['handoff_asserted'],
    'the gap between the schema-admitted events and the API constant changed shape',
  );
  assert.deepEqual([...apiList].filter((event) => !m.PARCEL_EVENT_TYPES.has(event)), []);
});

test('a carrier fact is not an order status', () => {
  // The order table has no column value for these. A surface that branches on
  // them as statuses is reading a vocabulary the order row cannot answer from.
  for (const event of ['picked_up', 'in_transit', 'out_for_delivery', 'collection_confirmed', 'handoff_asserted', 'lost', 'damaged']) {
    assert.equal(
      m.PERSISTED_ORDER_STATUSES.has(m.normaliseOrderStatus(event)),
      false,
      `${event} is a parcel event; it must not sit in the order vocabulary`,
    );
  }
  // 'delivered' and 'returned' do exist in both — legitimately: the trade
  // reached that state AND the carrier said so. Only the progress, custody and
  // loss facts are exclusive to the carrier.
  assert.ok(m.PERSISTED_ORDER_STATUSES.has('delivered'));
  assert.ok(m.PARCEL_EVENT_TYPES.has('delivered'));
});

test('the legacy aliases are accepted on input and produced by nothing', () => {
  for (const alias of m.LEGACY_ORDER_STATUS_ALIASES) {
    assert.equal(m.PERSISTED_ORDER_STATUSES.has(alias), false, `${alias} is documented as an alias, not a persisted status`);
    assert.ok(m.ACTIVE_STATUSES.has(alias), `${alias} stays classified so older rows and the API SQL filter keep resolving`);
  }
});

test('the dispatch queue is the shared answer, not a private set', () => {
  assert.equal(m.awaitsDispatch('paid'), true);
  assert.equal(m.awaitsDispatch('created'), false);
  assert.equal(m.awaitsDispatch('shipped'), false);
  assert.equal(m.awaitsDispatch('in transit'), false);
  assert.equal(m.awaitsDispatch('out_for_delivery'), false);
  assert.equal(m.awaitsDispatch('delivery failed'), false);
  assert.equal(m.awaitsDispatch('cancelled'), false);
  assert.equal(m.awaitsDispatch('refunding'), false);
  assert.equal(m.awaitsDispatch('delivered'), false);
  // The two aliases that sit before the handoff keep their queue.
  assert.equal(m.awaitsDispatch('processing'), true);
  assert.equal(m.awaitsDispatch('preparing'), true);
  // The alias split is the point: pre-dispatch aliases are a queue, carrier
  // aliases are not.
  assert.deepEqual(
    [...m.LEGACY_ORDER_STATUS_ALIASES].filter((s) => m.awaitsDispatch(s)).sort(),
    [...m.PRE_DISPATCH_ALIASES].sort(),
  );
});

test('shipment progress is null when there is no live shipment', () => {
  const events = [{ eventType: 'in_transit', occurredAt: '2026-11-20T10:00:00.000Z' }];
  assert.equal(m.resolveShipmentProgress('created', events), null);
  assert.equal(m.resolveShipmentProgress('paid', events), null);
  assert.equal(m.resolveShipmentProgress('delivered', events), null);
  assert.equal(m.resolveShipmentProgress('refunding', events), null);
});

test('shipment progress names what the carrier has not yet said', () => {
  const progress = m.resolveShipmentProgress('shipped', []);
  assert.equal(progress.stage, 'awaiting_carrier_scan');
  assert.equal(progress.lastEvent, null);
  assert.equal(progress.isStale, false);
  // A seller-asserted handoff is not a carrier scan: the parcel is still
  // waiting to be scanned, and the timeline keeps the assertion as its own row.
  const asserted = m.resolveShipmentProgress('shipped', [
    { eventType: 'handoff_asserted', occurredAt: '2026-11-25T10:00:00.000Z' },
  ]);
  assert.equal(asserted.stage, 'awaiting_carrier_scan');
  // The order row itself already carries a carrier failure.
  assert.equal(m.resolveShipmentProgress('delivery failed', []).stage, 'failed');
});

test('shipment progress follows the newest carrier row that speaks about the box', () => {
  const now = Date.parse('2026-11-27T10:00:00.000Z');
  const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();

  assert.equal(
    m.resolveShipmentProgress('shipped', [{ eventType: 'picked_up', occurredAt: hoursAgo(10) }], { now }).stage,
    'with_carrier',
  );
  assert.equal(
    m.resolveShipmentProgress('shipped', [{ eventType: 'in_transit', occurredAt: hoursAgo(10) }], { now }).stage,
    'in_transit',
  );
  // Received order beats an older transit row: newest by the carrier's own clock.
  const mixed = m.resolveShipmentProgress('shipped', [
    { eventType: 'in_transit', occurredAt: hoursAgo(30) },
    { eventType: 'out_for_delivery', occurredAt: hoursAgo(2) },
  ], { now });
  assert.equal(mixed.stage, 'out_for_delivery');
  assert.equal(mixed.isStale, false);
});

test('a parcel that went quiet while moving is stale; a parcel with an outcome is not', () => {
  const now = Date.parse('2026-11-27T10:00:00.000Z');
  const hoursAgo = (h) => new Date(now - h * 3600000).toISOString();

  const quiet = m.resolveShipmentProgress('shipped', [{ eventType: 'in_transit', occurredAt: hoursAgo(60) }], { now });
  assert.equal(quiet.stage, 'in_transit');
  assert.equal(quiet.isStale, true);
  assert.equal(m.resolveShipmentProgress('shipped', [{ eventType: 'in_transit', occurredAt: hoursAgo(40) }], { now }).isStale, false);

  // The correction this boundary exists for: the carrier delivered the parcel,
  // the order row has not caught up. "Tracking may be delayed" is the wrong
  // sentence for a parcel that has an outcome.
  const delivered = m.resolveShipmentProgress('shipped', [
    { eventType: 'in_transit', occurredAt: hoursAgo(70) },
    { eventType: 'delivered', occurredAt: hoursAgo(60) },
  ], { now });
  assert.equal(delivered.stage, 'delivered');
  assert.equal(delivered.isStale, false);

  const lost = m.resolveShipmentProgress('shipped', [{ eventType: 'delivery_failed', occurredAt: hoursAgo(60) }], { now });
  assert.equal(lost.stage, 'failed');
  assert.equal(lost.isStale, false);
});

test('a carrier row is evidence of what happened, not of when', () => {
  const now = Date.parse('2026-11-27T10:00:00.000Z');
  const unreadable = m.resolveShipmentProgress('shipped', [
    { eventType: 'in_transit', occurredAt: new Date(now - 100 * 3600000).toISOString() },
    { eventType: 'out_for_delivery', occurredAt: 'not-a-date', receivedAt: 'also-not-a-date' },
  ], { now });
  // The unreadable row still describes the box, so it is the position; it just
  // cannot anchor a claim about silence, so staleness stays false.
  assert.equal(unreadable.stage, 'out_for_delivery');
  assert.equal(unreadable.isStale, false);
});

test('the discrete carrier failure kind survives both storage shapes', () => {
  assert.equal(m.resolveParcelFailureKind({ eventType: 'lost' }), 'lost');
  assert.equal(m.resolveParcelFailureKind({ eventType: 'damaged' }), 'damaged');
  assert.equal(m.resolveParcelFailureKind({ eventType: 'delivery_failed', payload: { carrierEventType: 'damaged' } }), 'damaged');
  assert.equal(m.resolveParcelFailureKind({ eventType: 'delivery_failed' }), null);
  assert.equal(m.resolveParcelFailureKind({ eventType: 'delivery_failed', payload: null }), null);
  assert.equal(m.resolveShipmentProgress('shipped', [
    { eventType: 'delivery_failed', occurredAt: '2026-11-26T10:00:00.000Z', payload: { carrierEventType: 'lost' } },
  ], { now: Date.parse('2026-11-27T10:00:00.000Z') }).failureKind, 'lost');
});
