import assert from 'node:assert/strict';
import test from 'node:test';

// One clock for an auction deadline. These exercise lib/auctionClock.ts: the
// clock reader, the lifecycle precedence the bid / retract / pre-bid / buy-now /
// detail routes run, and the anti-sniping window a last-second bid is judged
// against. Everything here is the real production implementation — the module is
// in lib/ precisely so the rules that index.ts and routes/ share can be tested
// without booting either (the same reason auctionBidRetraction.test.ts imports
// evaluateBidRetractionWindow directly).
import {
  readDatabaseNow,
  resolveCanonicalLifecycle,
  resolveAntiSnipeExtension,
  type ClockQueryRunner,
} from '../lib/auctionClock.js';
import { evaluateBidRetractionWindow } from '../lib/auctionProxyBidding.js';

const ISO = (ms: number) => new Date(ms).toISOString();

/** A fake runner that answers `SELECT NOW()` with a chosen instant, exactly as
 *  node-postgres would: a Date for a `timestamptz`, a string where the query
 *  casts it. */
function clockRunner(now: Date, opts: { castToString?: boolean } = {}): ClockQueryRunner & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async query<T = any>(text: string) {
      asked.push(text);
      const value = opts.castToString ? now.toISOString() : now;
      return { rows: [{ now: value } as unknown as T] };
    },
  };
}

const emptyRunner: ClockQueryRunner = {
  async query<T = any>() {
    return { rows: [] as T[] };
  },
};

// ── The clock is read, never invented ────────────────────────────────────────

test('readDatabaseNow returns the instant the database reports, in both wire forms', async () => {
  const instant = new Date('2026-10-24T12:00:00.000Z');

  const viaDate = await readDatabaseNow(clockRunner(instant));
  assert.equal(viaDate.toISOString(), '2026-10-24T12:00:00.000Z');

  const viaString = await readDatabaseNow(clockRunner(instant, { castToString: true }));
  assert.equal(viaString.toISOString(), '2026-10-24T12:00:00.000Z');
});

test('readDatabaseNow asks the database for its clock instead of reading this process', async () => {
  const runner = clockRunner(new Date('2026-10-24T12:00:00.000Z'));
  await readDatabaseNow(runner);
  // The whole point of the module: the value comes from the database's own
  // clock function, through the runner the caller is already using.
  assert.deepEqual(runner.asked, ['SELECT NOW()::timestamptz AS now']);
});

test('readDatabaseNow fails closed when the clock cannot be read', async () => {
  // No `?? new Date()` escape here, unlike the search-watermark call sites that
  // tolerate an approximate clock: a bidding gate may not invent one.
  await assert.rejects(() => readDatabaseNow(emptyRunner), /AUCTION_CLOCK_UNAVAILABLE/);

  const nullRow: ClockQueryRunner = {
    async query<T = any>() {
      return { rows: [{ now: null } as unknown as T] };
    },
  };
  await assert.rejects(() => readDatabaseNow(nullRow), /AUCTION_CLOCK_UNAVAILABLE/);
});

// ── The defect this module exists to remove ──────────────────────────────────
// A host clock running ahead of the database clock. The rails list the lot with
// `a.ends_at > NOW()` (database clock); the gate beside that query used to ask
// `Date.now()` (process clock). One user, one screen, two answers.

test('a lot the database still considers open is refused by the process clock', () => {
  const dbNow = new Date('2026-10-24T12:00:00.000Z');
  const endsAt = ISO(dbNow.getTime() + 20_000); // open for 20 more database seconds
  const hostNow = new Date(dbNow.getTime() + 60_000); // this host is 60s fast

  const underDatabaseClock = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: ISO(dbNow.getTime() - 3_600_000),
    endsAt,
    now: dbNow,
  });
  const underProcessClock = resolveCanonicalLifecycle({
    cancelledAt: null,
    settledAt: null,
    winnerBidderId: null,
    startsAt: ISO(dbNow.getTime() - 3_600_000),
    endsAt,
    now: hostNow,
  });

  assert.deepEqual(underDatabaseClock, { lifecycle: 'live', terminalReason: null });
  assert.deepEqual(underProcessClock, { lifecycle: 'ended', terminalReason: 'scheduled_end' });
});

test('one clock answers liveness, the extension window and the retract window together', () => {
  const dbNow = new Date('2026-10-24T12:00:00.000Z');
  const startsAt = ISO(dbNow.getTime() - 3_600_000);
  const endsAt = ISO(dbNow.getTime() + 120_000); // two database-minutes left
  const hostNow = new Date(dbNow.getTime() + 180_000); // host three minutes fast

  // Under the database clock the lot is live, a bid lands inside the 300s
  // extension window, and retraction is inside the final-window rule.
  assert.equal(
    resolveCanonicalLifecycle({
      cancelledAt: null,
      settledAt: null,
      winnerBidderId: null,
      startsAt,
      endsAt,
      now: dbNow,
    }).lifecycle,
    'live',
  );
  const extended = resolveAntiSnipeExtension({
    enabled: true,
    windowSeconds: 300,
    extensionSeconds: 300,
    maxExtensions: 10,
    extensionCount: 0,
    endsAt,
    now: dbNow,
  });
  assert.equal(extended.applies, true);

  // Under the fast host clock the same bid is outside the window, because the
  // close it is being measured against has already passed on that clock.
  assert.equal(
    resolveCanonicalLifecycle({
      cancelledAt: null,
      settledAt: null,
      winnerBidderId: null,
      startsAt,
      endsAt,
      now: hostNow,
    }).lifecycle,
    'ended',
  );
  assert.equal(
    resolveAntiSnipeExtension({
      enabled: true,
      windowSeconds: 300,
      extensionSeconds: 300,
      maxExtensions: 10,
      extensionCount: 0,
      endsAt,
      now: hostNow,
    }).applies,
    false,
  );
});

// ── Anti-sniping: the boundaries the route relies on ─────────────────────────

const PLATFORM = {
  enabled: true,
  windowSeconds: 300,
  extensionSeconds: 300,
  maxExtensions: 10,
};

test('the extension applies strictly inside the window and not at the boundary past it', () => {
  const now = new Date('2026-10-24T12:00:00.000Z');
  const decide = (msRemaining: number) =>
    resolveAntiSnipeExtension({
      ...PLATFORM,
      extensionCount: 0,
      endsAt: ISO(now.getTime() + msRemaining),
      now,
    });

  assert.equal(decide(1).applies, true, 'one millisecond of room is still in-window');
  assert.equal(decide(300_000).applies, true, 'exactly at the window edge is in-window');
  assert.equal(decide(300_001).applies, false, 'outside the window the close is not moved');
  assert.equal(decide(0).applies, false, 'a bid that lands on the close does not extend it');
  assert.equal(decide(-1_000).applies, false, 'a bid after the close does not extend it');
});

test('the per-lot cap is a hard bound, and a capped bid reports no extension', () => {
  const now = new Date('2026-10-24T12:00:00.000Z');
  const endsAt = ISO(now.getTime() + 60_000);

  const atCap = resolveAntiSnipeExtension({
    ...PLATFORM,
    maxExtensions: 10,
    extensionCount: 10,
    endsAt,
    now,
  });
  assert.deepEqual(atCap, {
    applies: false,
    newEndsAt: null,
    extendedBySeconds: null,
    extensionCount: 10,
  });

  const sellerOptedOut = resolveAntiSnipeExtension({
    enabled: false,
    windowSeconds: 300,
    extensionSeconds: 300,
    maxExtensions: 10,
    extensionCount: 0,
    endsAt,
    now,
  });
  assert.equal(sellerOptedOut.applies, false);

  // Columns a legacy row may carry as NULL: absence means "no extension", never
  // "extend by nothing and count it".
  const unsetColumns = resolveAntiSnipeExtension({
    enabled: null,
    windowSeconds: null,
    extensionSeconds: null,
    maxExtensions: null,
    extensionCount: null,
    endsAt,
    now,
  });
  assert.deepEqual(unsetColumns, {
    applies: false,
    newEndsAt: null,
    extendedBySeconds: null,
    extensionCount: 0,
  });
});

test('a new deadline is the row instant plus the configured step, never a wall clock', () => {
  const endsAt = '2026-10-24T12:05:00.000Z';

  // Two bids at different instants inside the window extend the close by the
  // same amount: the deadline never creeps with the arrival time of the bid.
  const first = resolveAntiSnipeExtension({
    ...PLATFORM,
    extensionCount: 0,
    endsAt,
    now: new Date('2026-10-24T12:04:59.000Z'),
  });
  const later = resolveAntiSnipeExtension({
    ...PLATFORM,
    extensionCount: 1,
    endsAt,
    now: new Date('2026-10-24T12:02:10.000Z'),
  });

  assert.equal(first.newEndsAt, '2026-10-24T12:10:00.000Z');
  assert.equal(later.newEndsAt, '2026-10-24T12:10:00.000Z');
  assert.equal(first.extendedBySeconds, 300);
  assert.equal(later.extendedBySeconds, 300);
  assert.equal(first.extensionCount, 1);
  assert.equal(later.extensionCount, 2);
});

// ── Lifecycle precedence, unchanged by the clock change ──────────────────────

test('terminal states outrank the calendar, whichever clock is supplied', () => {
  const now = new Date('2026-10-24T12:00:00.000Z');
  const open = {
    startsAt: ISO(now.getTime() - 3_600_000),
    endsAt: ISO(now.getTime() + 3_600_000),
    now,
  };

  assert.deepEqual(
    resolveCanonicalLifecycle({ ...open, cancelledAt: ISO(now.getTime() - 1000), settledAt: null, winnerBidderId: null }),
    { lifecycle: 'cancelled', terminalReason: 'cancelled' },
  );
  assert.deepEqual(
    resolveCanonicalLifecycle({ ...open, cancelledAt: null, settledAt: ISO(now.getTime() - 1000), winnerBidderId: null }),
    { lifecycle: 'settled', terminalReason: 'settled' },
  );
  // Buy Now is terminal even though the scheduled end has not arrived.
  assert.deepEqual(
    resolveCanonicalLifecycle({ ...open, cancelledAt: null, settledAt: null, winnerBidderId: 'bidder-7' }),
    { lifecycle: 'ended', terminalReason: 'buy_now' },
  );
  assert.deepEqual(
    resolveCanonicalLifecycle({
      cancelledAt: null,
      settledAt: null,
      winnerBidderId: null,
      startsAt: ISO(now.getTime() + 60_000),
      endsAt: ISO(now.getTime() + 3_600_000),
      now,
    }),
    { lifecycle: 'upcoming', terminalReason: null },
  );
});

test('the retract window is answered under the clock it is handed, not a local one', () => {
  // GET /auctions/:id/bid-terms predicts what POST .../bids/:bidId/retract
  // enforces. Both call sites now pass the database clock, so the affordance
  // the bid sheet shows and the answer the route gives cannot disagree because
  // one of them read this process's clock. The rule itself (outside the final
  // twelve hours any bid is retractable; inside them only a bid placed within
  // the last hour) is lib/auctionProxyBidding.ts's and unchanged here - what is
  // under test is which clock it is measured in.
  const dbNow = new Date('2026-10-24T12:00:00.000Z');
  const endsAt = ISO(dbNow.getTime() + 13 * 3_600_000); // thirteen database-hours out
  const bidCreatedAt = ISO(dbNow.getTime() - 2 * 3_600_000); // placed two hours ago

  assert.equal(
    evaluateBidRetractionWindow({ endsAt, bidCreatedAt, now: dbNow }),
    'allowed',
    'outside the final twelve hours, the bid age does not matter',
  );
  assert.equal(
    evaluateBidRetractionWindow({ endsAt, bidCreatedAt, now: new Date(dbNow.getTime() + 2 * 3_600_000) }),
    'window_closed',
    'two hours of host drift puts the same bid inside the close window and outside the recent-bid rule',
  );
});
