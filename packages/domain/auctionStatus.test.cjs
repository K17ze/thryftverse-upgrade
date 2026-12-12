'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./auctionStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const CLOCK = 'backend/api/src/lib/auctionClock.ts';

/**
 * Quoted members of a declared union or array. Line comments are stripped first: the
 * authority documents itself with the very words it lists, and a gate that reads prose
 * as members fails for the wrong reason.
 */
const listMembers = (block) =>
  [...block.replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)]
    .map((match) => match[1]);

const declaredUnion = (source, name) => {
  const found = source.match(new RegExp(`export type ${name} =([\\s\\S]*?);`));
  assert.ok(found, `${name} was not found in ${CLOCK} — the authority moved; update this gate`);
  return listMembers(found[1]);
};

test('the status vocabulary is the authority\'s CanonicalLifecycle, member for member', () => {
  const authority = declaredUnion(read(CLOCK), 'CanonicalLifecycle');
  for (const status of authority) {
    assert.ok(m.CANONICAL_AUCTION_STATUSES.has(status), `${status} exists in the resolver but not in the client vocabulary`);
  }
  for (const status of m.CANONICAL_AUCTION_STATUSES) {
    assert.ok(authority.includes(status), `${status} is in the client vocabulary but the resolver cannot produce it`);
  }
  assert.equal(m.AUCTION_STATUS_ORDER.length, new Set(m.AUCTION_STATUS_ORDER).size);
  assert.equal(new Set(m.AUCTION_STATUS_ORDER).size, authority.length);
  // 'unknown' is a client sentinel for a payload that said nothing, never a state the API can send.
  assert.equal(m.CANONICAL_AUCTION_STATUSES.has('unknown'), false);
  assert.ok(m.AUCTION_STATUSES.includes('unknown'));
});

test('the terminal-reason vocabulary is the authority\'s TerminalReason', () => {
  const authority = declaredUnion(read(CLOCK), 'TerminalReason').filter((value) => value !== 'null');
  for (const reason of authority) {
    assert.ok(m.AUCTION_TERMINAL_REASONS.has(reason), `${reason} is emitted by the resolver but the client cannot name it`);
  }
  for (const reason of m.AUCTION_TERMINAL_REASONS) {
    assert.ok(authority.includes(reason), `${reason} is in the client vocabulary but the resolver never produces it`);
  }
});

test('the outcomes that outrank the clock are the authority\'s POST_END_STATUSES', () => {
  const source = read(CLOCK);
  const found = source.match(/const POST_END_STATUSES = \[([\s\S]*?)\]/);
  assert.ok(found, 'POST_END_STATUSES was not found — the authority moved; update this gate');
  const authority = listMembers(found[1]);
  assert.deepEqual([...m.AUCTION_PERSISTED_OUTCOME_STATUSES].sort(), authority.slice().sort());
});

test('isAuctionPostAuctionStatus is the authority\'s isPostAuctionLifecycle', () => {
  const source = read(CLOCK);
  const found = source.match(/export function isPostAuctionLifecycle\([\s\S]*?\{([\s\S]*?)\n\}/);
  assert.ok(found, 'isPostAuctionLifecycle was not found — the authority moved; update this gate');
  const authority = [...found[1].matchAll(/lifecycle === '([^']+)'/g)].map((match) => match[1]);
  for (const status of authority) {
    assert.equal(m.isAuctionPostAuctionStatus(status), true, `${status} is post-auction in the resolver`);
  }
  for (const status of m.AUCTION_STATUS_ORDER) {
    assert.equal(
      m.isAuctionPostAuctionStatus(status),
      authority.includes(status),
      `${status} disagrees with the resolver's classification`,
    );
  }
  // Every state the app is asked to render is classified; nothing is left to a caller's guess.
  assert.equal(m.AUCTION_STATUS_ORDER.filter((status) => m.isAuctionPostAuctionStatus(status) === undefined).length, 0);
});

test('a bid is accepted only while the lot is live, exactly as the bid-terms gate reads it', () => {
  const source = read('backend/api/src/routes/auctionBidTerms.ts');
  assert.ok(
    /lifecycle !== 'live'/.test(source),
    'the bid-terms gate no longer compares against a single state — re-read it before widening isAuctionBiddingOpen',
  );
  assert.equal(m.isAuctionBiddingOpen('live'), true);
  for (const status of m.AUCTION_STATUS_ORDER) {
    if (status === 'live') continue;
    assert.equal(m.isAuctionBiddingOpen(status), false, `${status} cannot hold a bid`);
  }
  assert.equal(m.isAuctionBiddingOpen('unknown'), false);
});

test('a pre-bid is refused for exactly the states the placement gate refuses it with 409', () => {
  const source = read('backend/api/src/__tests__/auctionPreBids.test.ts');
  const found = source.match(
    /only scheduled lots accept pre-bids[\s\S]*?for \(const lifecycle of \[([^\]]+)\]\)/,
  );
  assert.ok(found, 'the pre-bid placement gate no longer enumerates the states it refuses; re-read it');
  const refused = listMembers(found[1]);
  assert.ok(refused.length > 0);
  for (const status of refused) {
    assert.ok(m.CANONICAL_AUCTION_STATUSES.has(status), `${status} is a state the gate tests but the vocabulary lacks`);
    assert.equal(m.isAuctionPreBidOpen(status), false, `${status} was offered a pre-bid the API answers 409 for`);
  }
  assert.equal(m.isAuctionPreBidOpen('upcoming'), true);
  // Outcomes a row can persist are past the opening too, even though that test does not name them.
  for (const status of m.AUCTION_PERSISTED_OUTCOME_STATUSES) {
    assert.equal(m.isAuctionPreBidOpen(status), false);
  }
});

test('the vocabulary normalises the way the authority normalises, and fails closed', () => {
  assert.equal(m.normaliseAuctionStatus('  Live  '), 'live');
  assert.equal(m.normaliseAuctionStatus('AWAITING_PAYMENT'), 'awaiting_payment');
  assert.equal(m.normaliseAuctionStatus('Reserve_Not_Met'), 'reserve_not_met');
  for (const status of m.AUCTION_STATUS_ORDER) {
    assert.equal(m.normaliseAuctionStatus(status.toUpperCase()), status);
  }
  assert.equal(m.normaliseAuctionStatus('cancelled_elsewhere'), 'unknown');
  assert.equal(m.normaliseAuctionStatus(''), 'unknown');
  assert.equal(m.normaliseAuctionStatus(null), 'unknown');
  assert.equal(m.normaliseAuctionStatus(undefined), 'unknown');
  assert.equal(m.normaliseAuctionStatus(7), 'unknown');
});

test('the alias the native app carried resolves to the state it named', () => {
  assert.equal(m.normaliseAuctionStatus('second_chance'), 'second_chance_offered');
  assert.equal(m.normaliseAuctionStatus('Second_Chance '), 'second_chance_offered');
  assert.equal(m.normaliseAuctionTerminalReason('second_chance'), 'second_chance_offered');
  for (const [alias, resolved] of [['second_chance', 'second_chance_offered']]) {
    assert.equal(m.CANONICAL_AUCTION_STATUSES.has(alias), false, `${alias} is an alias, not a state`);
    assert.ok(m.CANONICAL_AUCTION_STATUSES.has(resolved));
  }
  // A bid-retraction reason and an event type are not terminal reasons for a lot.
  assert.equal(m.normaliseAuctionTerminalReason('seller_cancelled'), null);
  assert.equal(m.normaliseAuctionTerminalReason('seller_accepted_below_reserve'), null);
  assert.equal(m.normaliseAuctionTerminalReason(''), null);
  assert.equal(m.normaliseAuctionTerminalReason(null), null);
});

test('cancelled and settled outrank every other reading, as they do in the resolver', () => {
  const settled = {
    cancelledAt: '2026-04-01T00:00:00.000Z',
    settledAt: '2026-04-02T00:00:00.000Z',
    declaredStatus: 'live',
    status: 'awaiting_payment',
    winnerBidderId: 'u-1',
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
    nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
  };
  assert.deepEqual(m.resolveAuctionStatus({ ...settled, settledAt: null }), {
    status: 'cancelled',
    terminalReason: 'cancelled',
  });
  assert.deepEqual(m.resolveAuctionStatus({ ...settled, cancelledAt: null }), {
    status: 'settled',
    terminalReason: 'settled',
  });
});

test('a lifecycle the API resolved is not re-derived from a device clock', () => {
  // The two-clocks defect: the row says ended, the device clock is behind the deadline.
  assert.deepEqual(
    m.resolveAuctionStatus({
      declaredStatus: 'ended',
      startsAt: '2026-04-01T00:00:00.000Z',
      endsAt: '2026-04-03T00:00:00.000Z',
      nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
    }),
    { status: 'ended', terminalReason: null },
  );
  // The reason is the authority's pairing, not a value the payload happened to carry.
  assert.deepEqual(
    m.resolveAuctionStatus({
      declaredStatus: 'awaiting_payment',
      terminalReason: 'second_chance',
      startsAt: '2026-04-01T00:00:00.000Z',
      endsAt: '2026-04-03T00:00:00.000Z',
      nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
    }),
    { status: 'awaiting_payment', terminalReason: 'awaiting_payment' },
  );
  assert.deepEqual(
    m.resolveAuctionStatus({
      declaredStatus: 'second_chance_offered',
      terminalReason: 'second_chance',
      startsAt: '2026-04-01T00:00:00.000Z',
      endsAt: '2026-04-03T00:00:00.000Z',
      nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
    }),
    { status: 'second_chance_offered', terminalReason: 'second_chance_offered' },
  );
});

test('a persisted outcome outranks the clock, and a winner outranks the schedule', () => {
  const base = {
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
    nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
  };
  assert.deepEqual(m.resolveAuctionStatus({ ...base, status: 'payment_expired' }), {
    status: 'payment_expired',
    terminalReason: 'payment_expired',
  });
  // 'live' in a column is the value the resolver refuses to believe over its own clock.
  assert.deepEqual(m.resolveAuctionStatus({ ...base, status: 'live' }), {
    status: 'live',
    terminalReason: null,
  });
  assert.deepEqual(m.resolveAuctionStatus({ ...base, winnerBidderId: 'u-9' }), {
    status: 'ended',
    terminalReason: 'buy_now',
  });
});

test('a winner outranks a declared phase, because the money is the stronger evidence', () => {
  const base = {
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
    nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
  };
  // A payload that calls a lot live while naming a winner: the bid box is the cost.
  assert.deepEqual(m.resolveAuctionStatus({ ...base, declaredStatus: 'live', winnerBidderId: 'u-1' }), {
    status: 'ended',
    terminalReason: 'buy_now',
  });
  // An outcome the row recorded is still stronger than the winner's own name for it.
  assert.deepEqual(
    m.resolveAuctionStatus({ ...base, declaredStatus: 'awaiting_payment', winnerBidderId: 'u-1' }),
    { status: 'awaiting_payment', terminalReason: 'awaiting_payment' },
  );
  assert.deepEqual(
    m.resolveAuctionStatus({ ...base, declaredStatus: 'second_chance_offered', winnerBidderId: 'u-1' }),
    { status: 'second_chance_offered', terminalReason: 'second_chance_offered' },
  );
  // And neither outranks a cancellation or a settlement.
  assert.deepEqual(
    m.resolveAuctionStatus({ ...base, cancelledAt: '2026-04-02T00:00:00.000Z', declaredStatus: 'live', winnerBidderId: 'u-1' }),
    { status: 'cancelled', terminalReason: 'cancelled' },
  );
});

test('a buy-now reason ends the lot even where a projection omitted the winner', () => {
  const base = {
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
    nowMs: Date.parse('2026-04-02T00:00:00.000Z'),
  };
  assert.deepEqual(m.resolveAuctionStatus({ ...base, declaredStatus: 'live', terminalReason: 'buy_now' }), {
    status: 'ended',
    terminalReason: 'buy_now',
  });
  // A recorded outcome still reads as itself.
  assert.deepEqual(
    m.resolveAuctionStatus({ ...base, declaredStatus: 'awaiting_payment', terminalReason: 'buy_now' }),
    { status: 'awaiting_payment', terminalReason: 'awaiting_payment' },
  );
  // Any other reason is not evidence that bidding ended.
  assert.deepEqual(m.resolveAuctionStatus({ ...base, declaredStatus: 'live', terminalReason: 'scheduled_end' }), {
    status: 'live',
    terminalReason: null,
  });
});

test('only the states that expire are re-answered by the caller’s clock', () => {
  const source = read(CLOCK);
  // The states the authority can produce from a date comparison alone.
  const fromDates = [...source.match(/export function resolveCanonicalLifecycle[\s\S]*?\n\}/)[0]
    .matchAll(/return \{ lifecycle: '([^']+)', terminalReason: null \}/g)]
    .map((match) => match[1]);
  assert.deepEqual(fromDates.slice().sort(), ['live', 'upcoming']);
  for (const status of fromDates) {
    assert.ok(m.AUCTION_EXPIRING_STATUSES.has(status), `${status} is produced from a date comparison but is not marked as expiring`);
  }
  for (const status of m.AUCTION_STATUS_ORDER) {
    // A state is either over — monotonic, believed by every reader — or it is a phase a
    // clock asserted about one instant. Nothing is both, and nothing is neither.
    assert.equal(
      m.AUCTION_EXPIRING_STATUSES.has(status),
      !m.isAuctionPostAuctionStatus(status),
      `${status} is neither monotonic nor expiring, so a caller has to guess which it may repeat`,
    );
  }
});

test('a payload that said live is ended once its deadline has passed', () => {
  const base = {
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
    declaredStatus: 'live',
    terminalReason: null,
  };
  // The lot opens while the user is looking at it.
  assert.equal(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-04-01T01:00:00.000Z') }).status, 'live');
  // The countdown reaching zero is the app's own truth, not a wait for the next read.
  assert.deepEqual(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-04-04T00:00:00.000Z') }), {
    status: 'ended',
    terminalReason: 'scheduled_end',
  });
  // A scheduled lot the user is watching does open on its own.
  assert.equal(
    m.resolveAuctionStatus({ ...base, declaredStatus: 'upcoming', nowMs: Date.parse('2026-04-02T00:00:00.000Z') }).status,
    'live',
  );
  // A monotonic state is never re-opened by a clock that disagrees.
  assert.equal(m.resolveAuctionStatus({ ...base, declaredStatus: 'ended', nowMs: Date.parse('2026-04-02T00:00:00.000Z') }).status, 'ended');
  assert.equal(m.resolveAuctionStatus({ ...base, declaredStatus: 'settled', nowMs: Date.parse('2026-04-02T00:00:00.000Z') }).status, 'settled');
  assert.equal(m.resolveAuctionStatus({ ...base, declaredStatus: 'cancelled', nowMs: Date.parse('2026-04-02T00:00:00.000Z') }).status, 'cancelled');
});

test('the clock answers the clock questions', () => {
  const base = {
    startsAt: '2026-04-01T00:00:00.000Z',
    endsAt: '2026-04-03T00:00:00.000Z',
  };
  assert.deepEqual(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-03-31T00:00:00.000Z') }), {
    status: 'upcoming',
    terminalReason: null,
  });
  assert.deepEqual(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-04-02T00:00:00.000Z') }), {
    status: 'live',
    terminalReason: null,
  });
  // The deadline instant itself is past: the resolver answers ended at ends_at <= now.
  assert.deepEqual(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-04-03T00:00:00.000Z') }), {
    status: 'ended',
    terminalReason: 'scheduled_end',
  });
  assert.deepEqual(m.resolveAuctionStatus({ ...base, nowMs: Date.parse('2026-04-04T00:00:00.000Z') }), {
    status: 'ended',
    terminalReason: 'scheduled_end',
  });
});

test('an unusable schedule is unknown, never live and never a NaN countdown', () => {
  const nowMs = Date.parse('2026-04-02T00:00:00.000Z');
  for (const broken of [
    { startsAt: 'not a date', endsAt: '2026-04-03T00:00:00.000Z', nowMs },
    { startsAt: '2026-04-01T00:00:00.000Z', endsAt: null, nowMs },
    { startsAt: '2026-04-01T00:00:00.000Z', endsAt: '2026-04-01T00:00:00.000Z', nowMs },
    { startsAt: '2026-04-03T00:00:00.000Z', endsAt: '2026-04-01T00:00:00.000Z', nowMs },
    { startsAt: '2026-04-01T00:00:00.000Z', endsAt: '2026-04-03T00:00:00.000Z', nowMs: undefined },
    { startsAt: null, endsAt: null, nowMs },
  ]) {
    assert.equal(m.isAuctionScheduleValid(broken), false);
    assert.deepEqual(m.resolveAuctionStatus(broken), { status: 'unknown', terminalReason: null });
  }
  assert.equal(
    m.isAuctionScheduleValid({
      startsAt: '2026-04-01T00:00:00.000Z',
      endsAt: '2026-04-03T00:00:00.000Z',
      nowMs,
    }),
    true,
  );
});

test('the state→reason pairing is the one the resolver returns', () => {
  const body = read(CLOCK).match(/export function resolveCanonicalLifecycle\([\s\S]*?\n\}/);
  assert.ok(body, 'resolveCanonicalLifecycle was not found — the authority moved; update this gate');
  const emitted = [...body[0].matchAll(/return \{ lifecycle: '([^']+)', terminalReason: (?:'([^']+)'|null) \}/g)]
    .map((match) => ({ status: match[1], reason: match[2] ?? null }));
  assert.ok(emitted.length >= 6, 'the resolver no longer reads as a table of returns; re-read it before trusting this gate');

  for (const status of m.AUCTION_STATUS_ORDER) {
    const allowed = m.AUCTION_STATUS_TERMINAL_REASONS[status];
    assert.ok(Array.isArray(allowed), `${status} has no pairing entry, so a caller would improvise one`);
    for (const reason of allowed) {
      assert.ok(m.AUCTION_TERMINAL_REASONS.has(reason), `${status} pairs a reason outside the vocabulary`);
    }
    // Anything the resolver actually returns for this state must be something the table allows.
    for (const pair of emitted.filter((entry) => entry.status === status)) {
      if (pair.reason === null) continue;
      assert.ok(allowed.includes(pair.reason), `${status} is returned with ${pair.reason}, which the table does not allow`);
    }
  }
  // An auction that is not over has no terminal reason.
  assert.deepEqual([...m.AUCTION_STATUS_TERMINAL_REASONS.live], []);
  assert.deepEqual([...m.AUCTION_STATUS_TERMINAL_REASONS.upcoming], []);
  // 'ended' is the one state where the reason is the whole difference between outcomes.
  assert.deepEqual([...m.AUCTION_STATUS_TERMINAL_REASONS.ended].sort(), ['buy_now', 'scheduled_end']);

  // A reason that names a different state is dropped, and a single-pairing state re-derives its own.
  assert.equal(m.resolveAuctionTerminalReason('awaiting_payment', 'second_chance'), 'awaiting_payment');
  assert.equal(m.resolveAuctionTerminalReason('live', 'second_chance_offered'), null);
  assert.equal(m.resolveAuctionTerminalReason('upcoming', 'buy_now'), null);
  assert.equal(m.resolveAuctionTerminalReason('ended', 'buy_now'), 'buy_now');
  assert.equal(m.resolveAuctionTerminalReason('ended', null), null);
  assert.equal(m.resolveAuctionTerminalReason('unknown', 'scheduled_end'), null);
});

// The catalogue the app actually ships, read the way a client reads it: the `commerce`
// namespace, then `auction.` + the path the module names. i18next here has no
// parseMissingKeyHandler, so a key nothing authored resolves to its own path on screen —
// which is why "the module named a key" is not the gate, "the catalogue has copy for it" is.
const CATALOGUE = JSON.parse(read('frontend/src/i18n/locales/en.json')).commerce.auction;

function catalogueCopy(keyPath) {
  return keyPath
    .split('.')
    .reduce((node, segment) => (node && typeof node === 'object' ? node[segment] : undefined), CATALOGUE);
}

test('the viewer vocabulary is the wire union, and the state that renders nothing has no entry', () => {
  const contracts = read('packages/contracts/auctions.d.ts');
  const found = contracts.match(/export type AuctionViewerStateContract =([\s\S]*?);/);
  assert.ok(found, 'AuctionViewerStateContract was not found — the per-viewer vocabulary moved');
  const members = listMembers(found[1]);
  assert.ok(members.length >= 6, `expected the full per-viewer union, read ${JSON.stringify(members)}`);
  for (const member of members) {
    if (member === 'not_participating') {
      assert.equal(
        Object.prototype.hasOwnProperty.call(m.AUCTION_VIEWER_LABEL_KEYS, member),
        false,
        'a viewer who is not in the auction has no standing to name, so the rails must render nothing',
      );
      continue;
    }
    const key = m.AUCTION_VIEWER_LABEL_KEYS[member];
    assert.ok(key, `${member} has no catalogue entry, so the rails would draw a standing they cannot name`);
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} is named by the module but the shipped catalogue has no body for it`);
    assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
  }
  // Nothing on the client side may name a standing the wire does not have.
  for (const named of Object.keys(m.AUCTION_VIEWER_LABEL_KEYS)) {
    assert.ok(members.includes(named), `${named} is named as a viewer standing that the wire contract does not define`);
  }
});

test('every state names copy the shipped catalogue actually has', () => {
  for (const status of m.AUCTION_STATUS_ORDER) {
    const key = m.auctionStatusLabelKey(status);
    assert.ok(key, `${status} has no catalogue entry, so a surface would show a state word it invented`);
    assert.equal(key, m.AUCTION_STATUS_LABEL_KEYS[status]);
    const copy = catalogueCopy(key);
    assert.equal(
      typeof copy,
      'string',
      `${key} is named by the module but the shipped catalogue has no body for it, so the row would print the key itself`,
    );
    assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
  }
  assert.equal(m.AUCTION_STATUS_ORDER.length, Object.keys(m.AUCTION_STATUS_LABEL_KEYS).length);
  assert.equal(m.auctionStatusLabelKey('unknown'), null);
  assert.equal(m.auctionStatusLabelKey('nonsense'), null);
});

/* A lot's activity line names the commitments it accepts. Its heading used to be written in the
 * transaction surface out of two booleans its parent handed it, and the pre-bid tally was built as
 * `n === 1 ? 'pre-bid' : 'pre-bids'` — English plural grammar on the one line that states how many
 * people have committed to this lot. */
test('the activity vocabulary a lot shows follows the gates that decide what it accepts', () => {
  const entryFor = (keyPath) => {
    const direct = catalogueCopy(keyPath);
    if (typeof direct === 'string') return { forms: [direct], takesCount: false };
    const one = catalogueCopy(`${keyPath}_one`);
    const other = catalogueCopy(`${keyPath}_other`);
    if (typeof one === 'string' && typeof other === 'string') return { forms: [one, other], takesCount: true };
    return null;
  };

  for (const status of m.AUCTION_STATUS_ORDER) {
    const frame = m.resolveAuctionActivityFrame(status);
    const expected = status === 'upcoming' ? 'preBids' : status === 'live' ? 'liveBids' : 'bidActivity';
    assert.equal(frame.kind, expected, `${status} must earn the ${expected} frame — the gates already say which commitments it accepts`);
    // A live lot and a closed lot count the same book: stopping the clock does not make the count a
    // different fact. Only the frame whose whole subject is future commitments counts something else.
    assert.equal(frame.tallyKey, expected === 'preBids' ? 'activity.preBidsCount' : 'activity.bids');

    for (const key of [frame.labelKey, frame.tallyKey]) {
      const entry = entryFor(key);
      assert.ok(entry, `${key} is named by the module but the shipped catalogue has no copy for it`);
      for (const form of entry.forms) assert.ok(form.trim().length > 0, `${key} resolves to empty copy`);
      if (key === frame.tallyKey) {
        assert.ok(entry.takesCount, `${key} is a tally, so it needs plural forms rather than one sentence`);
        for (const form of entry.forms) {
          assert.ok(form.includes('{{count}}'), `${key} must take the number, found ${JSON.stringify(form)}`);
        }
      }
    }
    if (frame.emptyKey) {
      assert.equal(typeof catalogueCopy(frame.emptyKey), 'string', `${frame.emptyKey} has no copy`);
    }
  }

  // An unrecognised status is shown as the record, under the name that makes no claim about it still
  // being open — it is not treated as a scheduled lot, which would offer pre-bids it cannot accept.
  assert.equal(m.resolveAuctionActivityFrame('nonsense').kind, 'bidActivity');
  assert.equal(m.resolveAuctionActivityFrame(null).kind, 'bidActivity');

  // The two frames that count the same book name the same entry, so the transaction line above the
  // record section and the section itself cannot describe one subject two different ways.
  assert.equal(
    m.AUCTION_ACTIVITY_FRAMES.liveBids.tallyKey,
    m.AUCTION_ACTIVITY_FRAMES.bidActivity.tallyKey,
  );
});

test('only the frame whose subject is future commitments treats an empty count as a statement', () => {
  // A scheduled lot with no pre-bids says so: its whole row is about commitments that have not
  // happened yet, and a blank there reads as a broken cell. A running or closed lot states "0 bids" —
  // the record exists, and an empty space in it is not a claim of absence.
  assert.equal(m.AUCTION_ACTIVITY_FRAMES.preBids.emptyKey, 'activity.noPreBidsYet');
  assert.equal(m.AUCTION_ACTIVITY_FRAMES.liveBids.emptyKey, null);
  assert.equal(m.AUCTION_ACTIVITY_FRAMES.bidActivity.emptyKey, null);

  // The disclosure counts what it will open, in a plural frame, and offers the archive without a
  // number when it has none to state.
  assert.equal(catalogueCopy('activity.viewAllBids_one'), 'View all {{count}} bid');
  assert.equal(catalogueCopy('activity.viewAllBids_other'), 'View all {{count}} bids');
  assert.equal(catalogueCopy('activity.viewBidHistory'), 'View bid history');

  // Both values the bidder is entitled to read back belong to the bidding flow's own block, whose
  // context labels already carried the minimum in every locale; the maximum now lives beside it rather
  // than in the panel that prints it. These are the only entries the auction surfaces take from
  // outside `auction.*`, which is why they are checked here against that block.
  const biddingFlow = JSON.parse(read('frontend/src/i18n/locales/en.json')).commerce.bidSheet;
  assert.equal(typeof biddingFlow?.context?.minToLead, 'string');
  assert.equal(typeof biddingFlow?.context?.yourMaxBid, 'string');
});

test('the relative-deadline entries take numbers, not prose', () => {
  for (const name of Object.keys(m.AUCTION_TIME_LABEL_KEYS)) {
    const key = m.AUCTION_TIME_LABEL_KEYS[name];
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} is named by the module but the shipped catalogue has no body for it`);
    if (name === 'startsIn' || name === 'endsIn') {
      assert.ok(copy.includes('{{text}}'), `${key} must take the duration as a parameter, not bake it into the sentence`);
    } else if (name !== 'deadlineUnavailable') {
      assert.ok(
        /\{\{(days|hours|minutes)\}\}/.test(copy),
        `${key} must take the numbers, so a language can order them; the value found was ${JSON.stringify(copy)}`,
      );
    }
  }
});

test('the price standing reads the resolver\'s classification of what is over', () => {
  const source = read(CLOCK);
  const found = source.match(/export function isPostAuctionLifecycle\([\s\S]*?\{([\s\S]*?)\n\}/);
  assert.ok(found, 'isPostAuctionLifecycle was not found — the authority moved; update this gate');
  const authority = [...found[1].matchAll(/lifecycle === '([^']+)'/g)].map((match) => match[1]);
  assert.ok(authority.length >= 4, `expected the resolver's post-auction states, read ${JSON.stringify(authority)}`);
  for (const status of m.AUCTION_STATUS_ORDER) {
    const over = authority.includes(status);
    assert.equal(
      m.resolveAuctionPriceStanding({ effectiveState: status, bidCount: 3 }),
      over ? 'final' : status === 'upcoming' ? 'starting' : 'current',
      `${status} decided its own price standing instead of reading the resolver's classification`,
    );
    assert.equal(
      m.resolveAuctionPriceStanding({ effectiveState: status, bidCount: 0 }),
      over ? 'no_bids' : 'starting',
      `${status} named a price the lot never reached`,
    );
  }
  // Only the four standings this vocabulary has, never one invented at a call site.
  for (const bidCount of [0, 3]) {
    for (const status of [...m.AUCTION_STATUS_ORDER, 'unknown', 'nonsense']) {
      assert.ok(
        m.AUCTION_PRICE_STANDINGS.includes(m.resolveAuctionPriceStanding({ effectiveState: status, bidCount })),
        `${status} resolved to a standing outside the vocabulary`,
      );
    }
  }
});

test('every price standing names copy the shipped catalogue actually has', () => {
  const seen = new Set();
  for (const standing of m.AUCTION_PRICE_STANDINGS) {
    const key = m.auctionPriceLabelKey(standing);
    assert.ok(key, `${standing} has no catalogue entry, so a price surface would print a bare id`);
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} is named by the module but the shipped catalogue has no body for it`);
    assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
    assert.ok(!seen.has(copy), `${key} shares its words with another standing: ${copy}`);
    seen.add(copy);
  }
  assert.equal(Object.keys(m.AUCTION_PRICE_LABEL_KEYS).length, m.AUCTION_PRICE_STANDINGS.length);
  assert.equal(m.auctionPriceLabelKey('nonsense'), null);
});

test('only the standings that need a word beside the amount have one', () => {
  assert.equal(m.auctionPricePrefixKey('current'), null, 'a running lot needs no word beside its number');
  assert.equal(m.auctionPricePrefixKey('no_bids'), null, 'a lot with no bids has no amount to qualify');
  assert.equal(m.auctionPricePrefixKey('nonsense'), null);
  for (const standing of ['starting', 'final']) {
    const key = m.auctionPricePrefixKey(standing);
    assert.ok(key, `${standing} has no qualifier entry`);
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} is named by the module but the shipped catalogue has no body for it`);
    assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
    assert.equal(
      copy,
      copy.trim(),
      `${key} carries spacing: the layout owns the gap between a word and a number, not the copy`,
    );
  }
});

// What a closed lot is as a commercial fact. The results ledger used to author its own five
// words and defaulted to "Sold", so these entries must exist for the ledger to name the truth.
const SALE_OUTCOME_ENTRIES = (() => {
  const named = Object.entries(m.AUCTION_SALE_OUTCOME_LABEL_KEYS).map(([status, key]) => [status, key]);
  named.push(['ended_with_bids', m.AUCTION_SALE_PENDING_LABEL_KEY]);
  named.push(['no_bids', m.AUCTION_NO_BID_OUTCOME_LABEL_KEY]);
  return named;
})();

test('every sale-outcome entry names copy the shipped catalogue actually has', () => {
  for (const [name, key] of SALE_OUTCOME_ENTRIES) {
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${name} names ${key}, which the shipped catalogue has no body for`);
    assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
  }
});

test('a closed lot is never described by one word for every outcome', () => {
  const words = new Set(SALE_OUTCOME_ENTRIES.map(([, key]) => catalogueCopy(key)));
  assert.ok(
    words.size >= 5,
    `the outcome vocabulary collapsed to ${words.size} distinct claims: ${JSON.stringify([...words])}`,
  );
  for (const status of ['reserve_not_met', 'payment_expired']) {
    const copy = catalogueCopy(m.AUCTION_SALE_OUTCOME_LABEL_KEYS[status]);
    assert.ok(
      !/sold/i.test(copy),
      `${status} resolves to ${JSON.stringify(copy)}: a lot that did not complete a sale must not be called sold`,
    );
  }
  assert.ok(/sold/i.test(catalogueCopy(m.AUCTION_SALE_OUTCOME_LABEL_KEYS.settled)));
  // A running lot is not an outcome, and the vocabulary has no entry for one.
  for (const status of m.AUCTION_EXPIRING_STATUSES) {
    assert.equal(Object.prototype.hasOwnProperty.call(m.AUCTION_SALE_OUTCOME_LABEL_KEYS, status), false);
  }
});

// What a closed lot actually is, before any surface decides what to call it. Two surfaces used to
// answer this privately — a results row that defaulted everything to "Sold", and a seller's tab
// switch with a catch-all — and both drift silently when the canonical status set grows.
test('every closed state the authority can report has an answer about what it became', () => {
  const source = read(CLOCK);
  const found = source.match(/export function isPostAuctionLifecycle\([\s\S]*?\{([\s\S]*?)\n\}/);
  assert.ok(found, 'isPostAuctionLifecycle was not found - the authority moved; update this gate');
  const authority = [...found[1].matchAll(/lifecycle === '([^']+)'/g)].map((match) => match[1]);
  assert.ok(authority.length >= 4, `expected the resolver's post-auction states, read ${JSON.stringify(authority)}`);
  for (const status of authority) {
    const fact = m.resolveAuctionSaleFact({ effectiveState: status, bidCount: 3, winnerBidderId: 'w_1' });
    assert.ok(
      m.AUCTION_SALE_FACTS.includes(fact),
      `${status} is a state the authority reports as closed, and the shared vocabulary has no answer for what it became`,
    );
  }
  // Nothing has ended, so nothing has become anything.
  for (const status of m.AUCTION_EXPIRING_STATUSES) {
    assert.equal(m.resolveAuctionSaleFact({ effectiveState: status, bidCount: 3, winnerBidderId: 'w_1' }), null);
  }
  // A schedule that cannot be read is not evidence of a sale in progress.
  for (const junk of ['unknown', 'nonsense', null, undefined]) {
    assert.equal(m.resolveAuctionSaleFact({ effectiveState: junk, bidCount: 3, winnerBidderId: 'w_1' }), null);
  }
});

test('the fact map covers the closed states, including any that were added after it was written', () => {
  const closed = m.AUCTION_STATUS_ORDER.filter((status) => m.isAuctionPostAuctionStatus(status));
  assert.ok(closed.length >= 5, `expected the canonical closed states, read ${JSON.stringify(closed)}`);
  for (const status of closed) {
    if (status === 'ended') continue; // the one status whose answer depends on whether anything was bid
    const fact = m.AUCTION_SALE_FACT_BY_STATUS[status];
    assert.ok(
      m.AUCTION_SALE_FACTS.includes(fact),
      `${status} is a closed state with no recorded reading of it, so a surface would guess`,
    );
  }
  for (const [status, fact] of Object.entries(m.AUCTION_SALE_FACT_BY_STATUS)) {
    assert.ok(m.isAuctionPostAuctionStatus(status), `${status} is named a closed-lot fact but is not closed`);
    assert.ok(m.AUCTION_SALE_FACTS.includes(fact), `${status} maps to ${fact}, which is not a fact this vocabulary has`);
  }
});

test('a completion is read from what the API records, not from a bid count', () => {
  // A Buy-Now purchase is a sale. Read off the bid count alone it would be filed as a lot nobody
  // bid on, which is the mistake the fact exists to prevent.
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'ended', bidCount: 0, terminalReason: 'buy_now' }), 'completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'ended', bidCount: 0, winnerBidderId: 'u_1' }), 'completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'ended', bidCount: 0, terminalReason: 'scheduled_end' }), 'not_completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'ended', bidCount: 0 }), 'not_completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'ended', bidCount: 4 }), 'in_flight');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'settled', bidCount: 0 }), 'completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'awaiting_payment', bidCount: 1 }), 'in_flight');
  // A reason the authority would not pair with the state does not create a completion.
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'awaiting_payment', bidCount: 1, terminalReason: 'buy_now' }), 'in_flight');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'reserve_not_met', bidCount: 9, winnerBidderId: 'u_1' }), 'not_completed');
  assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'payment_expired', bidCount: 9, winnerBidderId: 'u_1' }), 'not_completed');
});

test('a cancelled lot never had a run, whatever is in it', () => {
  for (const extra of [{}, { bidCount: 9 }, { winnerBidderId: 'u_1' }, { terminalReason: 'settled' }, { terminalReason: 'buy_now' }]) {
    assert.equal(m.resolveAuctionSaleFact({ effectiveState: 'cancelled', ...extra }), 'void');
  }
});

test('the fact names a claim, not a word', () => {
  for (const fact of m.AUCTION_SALE_FACTS) {
    assert.equal(fact, fact.trim().toLowerCase());
    assert.ok(!/\s/.test(fact.replace(/_/g, ' ').trim().replace(/ /g, '')), `${fact} is not an id`);
  }
  // The four facts are four different claims; a vocabulary that collapses them is not deciding.
  assert.equal(new Set(m.AUCTION_SALE_FACTS).size, 4);
});

test('a closed lot is either in flight or terminal, never both, never neither', () => {
  // The dock, the detail screen and the seller's tabs all branch on this partition, and each one used
  // to keep its own list of the names. A partition one surface copies and another re-derives is how a
  // lot in flight gets offered a bid box.
  for (const status of m.AUCTION_STATUS_ORDER) {
    const inFlight = m.isAuctionPostEndStatus(status);
    const terminal = m.isAuctionTerminalStatus(status);
    const closed = m.isAuctionPostAuctionStatus(status);
    assert.equal(inFlight || terminal, closed, `${status} is closed without being either in flight or terminal`);
    assert.ok(!(inFlight && terminal), `${status} is both in flight and terminal`);
  }
  for (const open of ['live', 'upcoming', 'unknown']) {
    assert.equal(m.isAuctionPostAuctionStatus(open), false, `${open} is called closed`);
    assert.equal(m.isAuctionTerminalStatus(open), false, `${open} is called terminal`);
    assert.equal(m.isAuctionPostEndStatus(open), false, `${open} is called in flight`);
  }
});

test('the in-flight partition is the one the authority persists', () => {
  const source = read(CLOCK);
  const found = source.match(/const POST_END_STATUSES[^\n]*=\s*\[([\s\S]*?)\n\]/);
  assert.ok(found, 'POST_END_STATUSES was not found in the authority - update this gate');
  const persisted = new Set(listMembers(found[1]));
  for (const status of persisted) {
    assert.ok(m.isAuctionPostEndStatus(status), `${status} is persisted by the authority and this module does not know it`);
  }
  for (const status of m.AUCTION_PERSISTED_OUTCOME_STATUSES) {
    assert.ok(persisted.has(status), `${status} is claimed in flight here but the authority does not persist it`);
  }
});

/* GET /users/me/auction-bids answers a lifecycle from `resolveCanonicalLifecycle`, which is handed
 * `starts_at`. A projection that forwards only the close leaves every reader of that row unable to
 * repeat the judgement it was built on: a bids ledger can then only ever read a forward clock, so a
 * lot whose bidding has not opened is rendered as one that is closing. The contract is the seam where
 * that loss would happen, so it is where the loss is refused. */
test('the bid ledger hands over both clocks its lifecycle was derived from', () => {
  const { parseAuctionMyBidsPageResponse } = require('../contracts/auctions.js');

  const bid = {
    id: 41,
    auctionId: 'auc_1',
    amountGbp: 60,
    createdAt: '2026-09-01T10:00:00.000Z',
    bidState: 'leading',
    auction: {
      id: 'auc_1',
      title: 'Wool overcoat',
      imageUrl: null,
      currentBidGbp: 60,
      bidCount: 1,
      // The lot carries a floor above its standing price. Whether a row may say so is decided by
      // auctionReservePosture; carrying the answer is required of every buyer projection.
      reserveStatus: 'not_met',
      reserveMet: false,
      lifecycle: 'upcoming',
      terminalReason: null,
      winnerBidderId: null,
      sellerId: 'seller_1',
      sellerUsername: 'seller',
      listingId: 'listing_1',
      status: 'upcoming',
      paidAt: null,
      startsAt: '2026-09-02T12:00:00.000Z',
      endsAt: '2026-09-03T12:00:00.000Z',
    },
  };

  const parsed = parseAuctionMyBidsPageResponse({ ok: true, items: [bid], nextCursor: null });
  assert.equal(parsed.items[0].auction.startsAt, '2026-09-02T12:00:00.000Z');

  const missingInstant = JSON.parse(JSON.stringify(bid));
  delete missingInstant.auction.startsAt;
  assert.throws(
    () => parseAuctionMyBidsPageResponse({ ok: true, items: [missingInstant], nextCursor: null }),
    /startsAt/,
    'a bid row without the opening instant was accepted',
  );

  const missingPosture = JSON.parse(JSON.stringify(bid));
  delete missingPosture.auction.reserveStatus;
  assert.throws(
    () => parseAuctionMyBidsPageResponse({ ok: true, items: [missingPosture], nextCursor: null }),
    /reserveStatus/,
    'a bid row was accepted without the answer to whether the lot it leads would sell',
  );

  const route = read('backend/api/src/index.ts');
  const handler = route.match(/app\.get\('\/users\/me\/auction-bids'[\s\S]*?\n\}\);/);
  assert.ok(handler, 'the my-bids route was not found - update this gate');
  assert.ok(/startsAt:\s*row\.starts_at/.test(handler[0]), 'the my-bids projection drops the opening instant it resolved its lifecycle from');
});

test('a clock is in one band, and the boundary belongs to the closer band', () => {
  const band = m.resolveAuctionUrgencyBand;
  assert.equal(band(m.AUCTION_URGENCY_FINAL_MINUTES_MS), 'finalMinutes');
  assert.equal(band(m.AUCTION_URGENCY_FINAL_MINUTES_MS + 1), 'endingSoon');
  assert.equal(band(m.AUCTION_URGENCY_ENDING_SOON_MS), 'endingSoon');
  assert.equal(band(m.AUCTION_URGENCY_ENDING_SOON_MS + 1), 'none');
  assert.equal(band(0), 'none');
  assert.equal(band(-1), 'none');
  assert.equal(band(Number.NaN), 'none');
  assert.equal(band(Number.POSITIVE_INFINITY), 'none');
  assert.deepEqual(m.AUCTION_URGENCY_BANDS, ['none', 'endingSoon', 'finalMinutes']);

  /* The bands are now the only answer to this question in the auction department. They were four
   * answers: the rails held their own constants, the countdown line wrote both thresholds inline,
   * the countdown bar compared the same hour with `<` instead of `<=`, and the payment banner looked
   * for `m left` with no `h` in the formatted text — so in every language but English its urgency
   * treatment never fired. A surface that reads urgency out of copy is deciding about English, not
   * about a deadline. Surfaces that judge a clock they were given call the resolver; a surface that
   * is handed a resolved deadline reads the band off it. */
  const computers = [
    'frontend/src/utils/auctionHomeLogic.ts',
    'frontend/src/utils/auctionDetailLogic.ts',
    'frontend/src/components/auction/AuctionCountdownBar.tsx',
  ];
  for (const rel of computers) {
    assert.match(read(rel), /resolveAuctionUrgencyBand/, `${rel} decides urgency without the shared band`);
  }

  const banner = read('frontend/src/components/auction/AuctionPostEndBanners.tsx');
  assert.doesNotMatch(banner, /paymentDeadlineCountdown\.text\.includes/, 'the payment banner is reading urgency out of formatted copy again');
  assert.match(banner, /paymentDeadlineCountdown\.urgency/, 'the payment banner is not reading the band the deadline resolver returns');
  assert.match(
    read('frontend/src/utils/auctionDetailLogic.ts'),
    /interface PaymentDeadlineReading[\s\S]{0,240}?urgency:\s*AuctionUrgencyBand/,
    'a payment window no longer carries which band its deadline falls in',
  );
});

test('a second chance is read from the row that offers it', () => {
  const resolve = m.resolveAuctionSecondChance;
  const open = {
    status: 'payment_expired',
    secondChanceOfferedTo: 'usr_bidder',
    paymentDeadlineAt: '2026-09-02T00:00:00Z',
    nowMs: Date.parse('2026-09-01T00:00:00Z'),
  };

  assert.equal(resolve({ ...open, viewerId: 'usr_bidder' }), 'offeredToViewer');
  assert.equal(resolve({ ...open, viewerId: 'usr_other' }), 'offeredToOther');
  assert.equal(resolve({ ...open, viewerId: null }), 'offeredToOther');

  /* No recipient named means no offer, whoever lost. The client used to fill that gap from
   * `viewerState`, which put an accept control on every loser's screen during the interval before
   * the sweep names a recipient — on a lot whose accept route refuses exactly those people. */
  assert.equal(resolve({ ...open, secondChanceOfferedTo: null, viewerId: 'usr_bidder' }), 'none');
  assert.equal(resolve({ ...open, secondChanceOfferedTo: '   ', viewerId: 'usr_bidder' }), 'none');

  /* Fail-closed on the status: a lot that is not in a state an offer can exist in is not an open
   * offer, even one still carrying an old recipient column. */
  for (const status of ['settled', 'cancelled', 'awaiting_payment', 'ended', 'live']) {
    assert.equal(resolve({ ...open, status }), 'none', `${status} was read as an open second chance`);
  }

  /* The offer carries its own deadline, and passing it ends the opportunity. */
  assert.equal(resolve({ ...open, nowMs: Date.parse('2026-09-02T00:00:00Z') }), 'lapsed');
  assert.equal(resolve({ ...open, nowMs: Date.parse('2026-09-03T00:00:00Z') }), 'lapsed');

  /* Whether a bid was offered, and when it must be taken by, are different facts. An unreadable
   * deadline keeps the recipient the row named and leaves the copy to say the deadline is unknown. */
  assert.equal(resolve({ ...open, paymentDeadlineAt: null, viewerId: 'usr_bidder' }), 'offeredToViewer');
  assert.equal(resolve({ ...open, nowMs: Number.NaN, viewerId: 'usr_bidder' }), 'offeredToViewer');

  // The storage this resolver reads is what the authority actually writes.
  const sweep = read('backend/api/src/workers/handlers/auctionSweepHandler.ts');
  const offer = sweep.match(/UPDATE auctions\s+SET status = 'payment_expired',([\s\S]{0,400}?)WHERE id = \$1/);
  assert.ok(offer, 'the sweep that opens a second-chance offer was not found - update this gate');
  assert.match(offer[1], /second_chance_offered_to = \$\d+/, 'the sweep no longer records the recipient on the row');
  assert.match(
    sweep,
    /status = 'payment_expired'\s+AND a\.second_chance_offered_to IS NOT NULL\s+AND a\.payment_deadline_at <= NOW\(\)/,
    'the expiry pass changed its conditions and this resolver no longer mirrors them',
  );

  const routes = read('backend/api/src/routes/auctions.ts');
  const refusals = [...routes.matchAll(/auction\.second_chance_offered_to !== userId/g)];
  assert.ok(refusals.length >= 2, 'the second-chance routes no longer refuse a viewer the row does not name');

  /* And the client asks the row. */
  const hook = read('frontend/src/hooks/auctiondetail/useAuctionDetailPresentation.ts');
  assert.match(hook, /resolveAuctionSecondChance\(\{[\s\S]{0,400}?secondChanceOfferedTo/, 'the detail model is not reading the recipient from the row');
  assert.doesNotMatch(hook, /viewerState === 'outbid' \|\| viewerState === 'lost'/, 'the detail model is inferring a second-chance recipient from where the viewer stands');
});

/* "May a bid be offered here" had two answers on the detail screen: the hook's, asked against the two
 * gates above, and `resolveAuctionPresentationState`'s, written out as 23 per-branch values. Nothing
 * rendered the model's copy — ten test assertions were its only reader — and the two disagreed for
 * every scheduled lot, because the table said no bid controls on a lot whose pre-bid gate is open. A
 * model field that duplicates an authority and is not consumed is not a second opinion; it is a second
 * place to be wrong, and the wrong one is invisible. */
test('the detail model answers which lots may hold a bid once, from the gates', () => {
  const model = read('frontend/src/utils/auctionDetailLogic.ts');
  assert.doesNotMatch(
    model,
    /showBidControls:\s*(?:true|false)/,
    'the presentation model is naming bid capability per viewer branch again',
  );

  const hook = read('frontend/src/hooks/auctiondetail/useAuctionDetailPresentation.ts');
  assert.match(
    hook,
    /const showBidControls = !isSeller[\s\S]{0,200}?isAuctionBiddingOpen\(auctionStatus\)\s*\|\|\s*isAuctionPreBidOpen\(auctionStatus\)/,
    'the detail model no longer derives bid capability from the shared gates',
  );
});
