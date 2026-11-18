'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./orderStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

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
