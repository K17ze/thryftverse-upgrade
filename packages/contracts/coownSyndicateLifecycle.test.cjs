'use strict';
/**
 * Syndicate lifecycle contract — migration 396 added fundingDeadline /
 * fundedAt / executionDeadline / fundedPriceGbp to serializeSyndicate, and
 * both apps' fetch boundaries run parseCoOwnSyndicateResponse /
 * parseCoOwnSyndicatePageResponse over every /co-own/syndicates* payload.
 * The deadline sweep, the funded-phase UI and the funded-price drift
 * disclosure (SyndicatePoolsPanel, syndicateDomain.activeDeadlineIso) all
 * read those fields — a parser that dropped them would silently un-bound
 * every pool deadline.
 *
 * The .js parsers validate the fields they were written against and pass
 * newer optional keys through (packages/contracts/README.md §Parser
 * boundary note), so these tests pin the pass-through the .d.ts declares
 * plus the rejections the parser does own: the stored status vocabulary
 * ('funded' is derived client-side, never a stored status) and every
 * money field the parser validates.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const {
  parseCoOwnSyndicateResponse,
  parseCoOwnSyndicatePageResponse,
  parseCoOwnSyndicateExecutionsResponse,
} = require('./coown.js');

const responses = JSON.parse(readFileSync(join(__dirname, 'coown.responses.json'), 'utf8'));

/** Minimal valid syndicate — the parser's required-field floor. */
function syndicateFixture(overrides = {}) {
  return {
    id: 'syn_1',
    name: 'Shared instrument pool',
    assetId: 'asset_1',
    organizerId: 'user_1',
    organizerUsername: 'organizer',
    memberCap: 8,
    unitsTarget: 4,
    minContributionGbp: 10.25,
    maxContributionGbp: 150.75,
    termsNote: null,
    status: 'open',
    createdAt: '2026-10-30T00:00:00.000Z',
    ...overrides,
  };
}

test('the shared page fixture carries the lifecycle fields through the parser verbatim', () => {
  const page = parseCoOwnSyndicatePageResponse(responses.validSyndicatePage);
  const item = page.items[0];
  assert.equal(item.fundingDeadline, '2026-11-29T00:00:00.000Z');
  assert.equal(item.fundedAt, null);
  assert.equal(item.executionDeadline, null);
  assert.equal(item.fundedPriceGbp, null);
  assert.equal(page.nextCursor, null);
});

test('a funded pool keeps all four lifecycle stamps on the mutation envelope', () => {
  const funded = syndicateFixture({
    status: 'open',
    fundingDeadline: '2026-11-29T00:00:00.000Z',
    fundedAt: '2026-11-20T09:30:00.000Z',
    executionDeadline: '2026-12-04T09:30:00.000Z',
    fundedPriceGbp: 12.3456,
  });
  const parsed = parseCoOwnSyndicateResponse({ ok: true, syndicate: funded, funded: false });
  assert.equal(parsed.syndicate.fundingDeadline, '2026-11-29T00:00:00.000Z');
  assert.equal(parsed.syndicate.fundedAt, '2026-11-20T09:30:00.000Z');
  assert.equal(parsed.syndicate.executionDeadline, '2026-12-04T09:30:00.000Z');
  assert.equal(parsed.syndicate.fundedPriceGbp, 12.3456);
  // The contribution envelope's `funded` flag is response-level, not part
  // of the syndicate row — it must survive the parse untouched.
  assert.equal(parsed.funded, false);
});

test('the page parser preserves lifecycle fields on every item, not just the first', () => {
  const unfunded = syndicateFixture({ id: 'syn_a' });
  const funded = syndicateFixture({
    id: 'syn_b',
    fundingDeadline: '2026-11-29T00:00:00.000Z',
    fundedAt: '2026-11-21T00:00:00.000Z',
    executionDeadline: '2026-12-05T00:00:00.000Z',
    fundedPriceGbp: 98.5,
  });
  const dissolved = syndicateFixture({
    id: 'syn_c',
    status: 'dissolved',
    // Deadlines are never cleared — they stay as history on terminal pools.
    fundingDeadline: '2026-10-01T00:00:00.000Z',
  });
  const page = parseCoOwnSyndicatePageResponse({
    ok: true,
    items: [unfunded, funded, dissolved],
    nextCursor: 'cursor_2',
  });
  assert.equal(page.items.length, 3);
  assert.equal(page.items[0].fundingDeadline, undefined, 'pre-migration rows stay honestly absent');
  assert.equal(page.items[1].fundedPriceGbp, 98.5);
  assert.equal(page.items[2].fundingDeadline, '2026-10-01T00:00:00.000Z');
  assert.equal(page.nextCursor, 'cursor_2');
});

test('the members privacy projection survives the parse — aggregates pass through, a withheld roster stays detectable', () => {
  // The public projection (backend/api/src/routes/coOwnSyndicates.ts) omits
  // members[] for non-member viewers and emits pool-level aggregates for
  // everyone. The parser defaults the omission to [] (older consumers read
  // .length) but must NOT drop the aggregate keys — the client boundaries
  // capture the withholding from the raw payload before parsing and rely on
  // memberCount/totalContributionsGbp surviving verbatim.
  const withheld = syndicateFixture({ memberCount: 7, totalContributionsGbp: 4350 });
  const parsedWithheld = parseCoOwnSyndicateResponse({ ok: true, syndicate: withheld });
  assert.equal(parsedWithheld.syndicate.memberCount, 7);
  assert.equal(parsedWithheld.syndicate.totalContributionsGbp, 4350);
  assert.deepEqual(parsedWithheld.syndicate.members, []);

  const full = syndicateFixture({
    memberCount: 1,
    totalContributionsGbp: 10.25,
    members: [{
      id: 'm_1', userId: 'user_1', username: 'organizer', role: 'organizer',
      contributionGbp: 10.25, joinedAt: '2026-10-30T00:00:00.000Z',
    }],
  });
  const parsedFull = parseCoOwnSyndicateResponse({ ok: true, syndicate: full });
  assert.equal(parsedFull.syndicate.memberCount, 1);
  assert.equal(parsedFull.syndicate.totalContributionsGbp, 10.25);
  assert.equal(parsedFull.syndicate.members.length, 1);
});

test('pre-migration payloads without the lifecycle keys still parse — optionality is wire reality', () => {
  const parsed = parseCoOwnSyndicateResponse({ ok: true, syndicate: syndicateFixture() });
  assert.equal(parsed.syndicate.fundingDeadline, undefined);
  assert.equal(parsed.syndicate.fundedAt, undefined);
  assert.equal(parsed.syndicate.executionDeadline, undefined);
  assert.equal(parsed.syndicate.fundedPriceGbp, undefined);
});

test("'funded' is a derived client phase, never a stored status — the parser rejects it", () => {
  assert.throws(
    () => parseCoOwnSyndicateResponse({ ok: true, syndicate: syndicateFixture({ status: 'funded' }) }),
    /status/,
  );
  assert.throws(
    () => parseCoOwnSyndicatePageResponse({ ok: true, items: [syndicateFixture({ status: 'active' })] }),
    /status/,
  );
  assert.throws(() => parseCoOwnSyndicateResponse(responses.invalidSyndicateStatus), /status/);
});

test('invalid money is rejected on every field the parser validates', () => {
  const base = { ok: true };
  // Contribution band — major-unit numbers, never strings.
  assert.throws(
    () => parseCoOwnSyndicateResponse({ ...base, syndicate: syndicateFixture({ minContributionGbp: '10.25' }) }),
    /minContributionGbp/,
  );
  assert.throws(
    () => parseCoOwnSyndicateResponse({ ...base, syndicate: syndicateFixture({ maxContributionGbp: -1 }) }),
    /maxContributionGbp/,
  );
  // The band ordering invariant.
  assert.throws(
    () => parseCoOwnSyndicateResponse({ ...base, syndicate: syndicateFixture({ minContributionGbp: 200, maxContributionGbp: 100 }) }),
    /contribution band/,
  );
  // Member committed total and execution amounts.
  assert.throws(
    () => parseCoOwnSyndicateResponse({
      ...base,
      syndicate: syndicateFixture({
        members: [{ id: 'm1', userId: 'u1', username: 'u', role: 'member', contributionGbp: -5, joinedAt: '2026-10-30T00:00:00.000Z' }],
      }),
    }),
    /contributionGbp/,
  );
  assert.throws(
    () => parseCoOwnSyndicateResponse({
      ...base,
      syndicate: syndicateFixture({
        executions: [{ id: 'e1', kind: 'refund', at: '2026-10-30T01:00:00.000Z', amountGbp: 'lots' }],
      }),
    }),
    /amountGbp/,
  );
  // Integer caps and targets.
  assert.throws(
    () => parseCoOwnSyndicateResponse({ ...base, syndicate: syndicateFixture({ memberCap: 2.5 }) }),
    /memberCap/,
  );
});

test('envelope guards still hold — ok flag, items array, cursor type, member role vocabulary', () => {
  assert.throws(() => parseCoOwnSyndicateResponse({ ok: false, syndicate: syndicateFixture() }), /syndicate response/);
  assert.throws(() => parseCoOwnSyndicatePageResponse({ ok: true, items: 'nope' }), /page response/);
  assert.throws(
    () => parseCoOwnSyndicatePageResponse({ ok: true, items: [syndicateFixture()], nextCursor: 42 }),
    /nextCursor/,
  );
  assert.throws(
    () => parseCoOwnSyndicateResponse({
      ok: true,
      syndicate: syndicateFixture({
        members: [{ id: 'm1', userId: 'u1', username: 'u', role: 'owner', contributionGbp: 1, joinedAt: '2026-10-30T00:00:00.000Z' }],
      }),
    }),
    /role/,
  );
});

test('the executions page parser keeps its own guards alongside the lifecycle fields', () => {
  const parsed = parseCoOwnSyndicateExecutionsResponse({
    ok: true,
    items: [{ id: 'e1', kind: 'purchase', actorUsername: 'organizer', amountGbp: 98.5, units: 4, note: null, at: '2026-11-21T00:00:00.000Z' }],
    serverTimestamp: '2026-11-21T00:05:00.000Z',
  });
  assert.equal(parsed.items[0].amountGbp, 98.5);
  assert.throws(
    () => parseCoOwnSyndicateExecutionsResponse({ ok: true, items: [{ id: 'e', kind: 'wire', at: '2026-11-21T00:00:00.000Z' }] }),
    /kind/,
  );
});
