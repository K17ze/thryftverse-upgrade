/**
 * The *production* canonical-lifecycle resolver, exercised directly.
 *
 * `auctionLifecycleClosure.test.ts` keeps a local mirror of this function "to
 * avoid importing config.ts", so its 69 passing assertions never ran the shipped
 * code. That is how the post-auction half of the auction department went dead
 * without a red test: production only ever returned
 * `upcoming | live | ended | cancelled | settled`, while the app gates the
 * winner-pay, accept-highest-bid and second-chance surfaces on the four
 * persisted outcomes below. Nothing could emit them, so nothing could reach
 * them.
 *
 * This file imports `lib/auctionClock.js` itself. It has no env dependency, so
 * there is no reason to mirror it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isPostAuctionLifecycle,
  resolveCanonicalLifecycle,
  type CanonicalLifecycleInput,
} from '../lib/auctionClock.js';

const PAST = new Date('2026-11-01T10:00:00.000Z');
const BEFORE_PAST = new Date('2026-11-01T09:00:00.000Z');
const NOW = new Date('2026-11-01T12:00:00.000Z');
const FUTURE = new Date('2026-11-01T14:00:00.000Z');
const AFTER_FUTURE = new Date('2026-11-01T15:00:00.000Z');

function resolve(overrides: Partial<CanonicalLifecycleInput> = {}) {
  return resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: BEFORE_PAST,
    endsAt: PAST,
    now: NOW,
    ...overrides,
  });
}

test('the four persisted post-end outcomes reach the payload', () => {
  for (const status of [
    'awaiting_payment',
    'reserve_not_met',
    'payment_expired',
    'second_chance_offered',
  ] as const) {
    const result = resolve({ status });
    assert.equal(result.lifecycle, status, `status ${status} must be emitted verbatim`);
    assert.equal(result.terminalReason, status, `status ${status} must name its reason`);
  }
});

test('a post-end outcome outranks the winner terminal the date branch used to return', () => {
  // Before this change a winner whose lot was awaiting payment resolved to
  // 'ended' + 'buy_now', and the dock therefore never offered "Pay now".
  const result = resolve({ status: 'awaiting_payment', winnerBidderId: 'u_winner' });
  assert.equal(result.lifecycle, 'awaiting_payment');
});

test('cancellation and settlement still outrank a post-end status', () => {
  assert.equal(
    resolve({ status: 'awaiting_payment', cancelledAt: NOW.toISOString() }).lifecycle,
    'cancelled',
  );
  assert.equal(
    resolve({ status: 'reserve_not_met', settledAt: NOW.toISOString() }).lifecycle,
    'settled',
  );
});

test('a post-end status applies even before the scheduled end has passed', () => {
  // The sweep can close a lot early (Buy Now, reserve miss). The clock must not
  // overrule the row about how it actually ended.
  const result = resolve({ status: 'reserve_not_met', endsAt: FUTURE, startsAt: PAST });
  assert.equal(result.lifecycle, 'reserve_not_met');
});

test('absent or non-post-end statuses keep the original clock behaviour', () => {
  assert.equal(resolve({ status: null }).lifecycle, 'ended');
  assert.equal(resolve({ status: 'live', winnerBidderId: null, endsAt: PAST }).lifecycle, 'ended');
  assert.equal(resolve({ status: 'live', winnerBidderId: 'u' }).terminalReason, 'buy_now');
  assert.equal(resolve({ status: 'cancelled_elsewhere', endsAt: PAST }).lifecycle, 'ended');
  assert.equal(resolve({ status: undefined, endsAt: AFTER_FUTURE, startsAt: FUTURE }).lifecycle, 'upcoming');
  assert.equal(resolve({ status: 'Live', endsAt: FUTURE, startsAt: PAST }).lifecycle, 'live');
});

test('status matching is case- and whitespace-insensitive', () => {
  assert.equal(resolve({ status: '  Awaiting_Payment ' }).lifecycle, 'awaiting_payment');
});

test('invalid schedules fail closed instead of falling through to live', () => {
  assert.throws(
    () => resolve({ startsAt: 'not-a-timestamp' }),
    /AUCTION_SCHEDULE_INVALID/,
  );
  assert.throws(
    () => resolve({ endsAt: 'not-a-timestamp' }),
    /AUCTION_SCHEDULE_INVALID/,
  );
  assert.throws(
    () => resolve({ startsAt: FUTURE, endsAt: FUTURE }),
    /AUCTION_SCHEDULE_INVALID/,
  );
  assert.throws(
    () => resolve({ now: new Date(Number.NaN) }),
    /AUCTION_SCHEDULE_INVALID/,
  );
});

test('isPostAuctionLifecycle covers every closed state and nothing open', () => {
  for (const closed of [
    'ended',
    'settled',
    'cancelled',
    'awaiting_payment',
    'reserve_not_met',
    'payment_expired',
    'second_chance_offered',
  ] as const) {
    assert.equal(isPostAuctionLifecycle(closed), true, `${closed} must be closed`);
  }
  for (const open of ['live', 'upcoming'] as const) {
    assert.equal(isPostAuctionLifecycle(open), false, `${open} must stay open`);
  }
});
