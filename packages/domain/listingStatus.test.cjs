'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./listingStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/**
 * Quoted members of a declared list. Line comments are stripped first: this vocabulary is
 * documented with the very words it lists, and a gate that reads prose as members fails for the
 * wrong reason.
 */
const listMembers = (block) =>
  [...block.replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)]
    .map((match) => match[1]);

test('normaliseListingStatus folds casing, separators and padding', () => {
  assert.equal(m.normaliseListingStatus('  Active  '), 'active');
  assert.equal(m.normaliseListingStatus('RISK-PENDING'), 'risk_pending');
  assert.equal(m.normaliseListingStatus('risk  pending'), 'risk_pending');
  assert.equal(m.normaliseListingStatus('RISK__PENDING'), 'risk_pending');
  assert.equal(m.normaliseListingStatus(undefined), '');
});

test('resolveListingStatus returns only what the schema can hold, or unknown', () => {
  for (const status of m.PERSISTED_LISTING_STATUSES) {
    assert.equal(m.resolveListingStatus(status), status);
  }
  assert.equal(m.resolveListingStatus('SCHEDULED'), 'scheduled');
  assert.equal(m.resolveListingStatus('cancelled'), 'unknown');
  assert.equal(m.resolveListingStatus(''), 'unknown');
  assert.equal(m.resolveListingStatus(null), 'unknown');
  // 'unknown' is a client sentinel, never a listing state the app sends or the API stores.
  assert.equal(m.isPersistedListingStatus('unknown'), false);
});

test('the two legacy spellings resolve to the states they describe', () => {
  assert.equal(m.resolveListingStatus('removed'), 'deleted');
  assert.equal(m.resolveListingStatus('Removed '), 'deleted');
  // A sale awaiting payment is what the platform spells 'sold', and the app already files those
  // rows under Sold — resolving the spelling is what makes that filing and the row agree.
  assert.equal(m.resolveListingStatus('reserved'), 'sold');
  assert.equal(m.resolveListingStatus('Reserved'), 'sold');
  for (const [alias, resolved] of m.LISTING_STATUS_ALIASES) {
    assert.equal(
      m.PERSISTED_LISTING_STATUSES.has(alias),
      false,
      `${alias} is an alias and must not also be a status`,
    );
    assert.ok(m.PERSISTED_LISTING_STATUSES.has(resolved), `${alias} must resolve to a real status`);
  }
});

test('the persisted vocabulary is the listings.status CHECK constraint', () => {
  const sql = read('backend/api/src/db/migrations/395_listing_commerce_fields.sql');
  const constraint = sql.match(/ADD CONSTRAINT listings_status_check\s*\n?\s*CHECK \(([^)]+)\)/);
  assert.ok(constraint, 'the listings_status_check constraint was not found — the schema moved; update this gate');
  const persisted = listMembers(constraint[1]);
  assert.deepEqual(
    [...m.PERSISTED_LISTING_STATUSES].sort(),
    [...persisted].sort(),
    'the listing status vocabulary drifted from the constraint the database enforces',
  );
  // The two states the app must not treat as live are the two the constraint gained last.
  assert.ok(persisted.includes('risk_pending'));
  assert.ok(persisted.includes('scheduled'));
});

test('the transition table is the API command table, key for key', () => {
  const src = read('backend/api/src/lib/listingCommandService.ts');
  const block = src.match(/export const LISTING_STATUS_TRANSITIONS[^=]*=\s*\{([\s\S]*?)\};/);
  assert.ok(block, 'LISTING_STATUS_TRANSITIONS was not found — the command table moved; update this gate');
  const apiTable = {};
  for (const line of block[1].split('\n')) {
    const entry = line.match(/^\s*(\w+):\s*\[([^\]]*)\]/);
    if (!entry) continue;
    apiTable[entry[1]] = listMembers(entry[2]);
  }
  // Every status the command table names must be answered the same way here.
  assert.deepEqual(
    Object.keys(m.LISTING_STATUS_TRANSITIONS).sort(),
    [...new Set([...Object.keys(apiTable), ...m.PERSISTED_LISTING_STATUSES])].sort(),
    'the client table must cover exactly the statuses the schema admits',
  );
  // The command table names six of the seven statuses the schema admits. 'scheduled' is the one it
  // leaves out — a queued listing is reached only through the two dedicated schedule routes, never
  // through a command. A client that reads an absent key as "no rule" would offer affordances the
  // API refuses, so every admitted status is present here, with an empty list where nothing is
  // permitted.
  const omittedByApi = [...m.PERSISTED_LISTING_STATUSES].filter((s) => !apiTable[s]);
  assert.deepEqual(omittedByApi, ['scheduled']);
  for (const status of omittedByApi) {
    assert.deepEqual([...m.LISTING_STATUS_TRANSITIONS[status]], [], `${status} must permit nothing`);
  }
  for (const [status, targets] of Object.entries(apiTable)) {
    assert.deepEqual(
      [...(m.LISTING_STATUS_TRANSITIONS[status] ?? [])],
      targets,
      `${status} permits a different set of transitions than the API does`,
    );
  }
});

test('canListingTransition answers like the API, including for casing and aliases', () => {
  assert.equal(m.canListingTransition('active', 'paused'), true);
  assert.equal(m.canListingTransition('Active', 'Deleted'), true);
  assert.equal(m.canListingTransition('active', 'sold'), true);
  assert.equal(m.canListingTransition('active', 'draft'), false);
  assert.equal(m.canListingTransition('draft', 'sold'), false); // draft may activate or be deleted
  assert.equal(m.canListingTransition('paused', 'active'), true);
  assert.equal(m.canListingTransition('removed', 'deleted'), false); // terminal by the time it resolves
  assert.equal(m.canListingTransition('risk_pending', 'deleted'), false);
  assert.equal(m.canListingTransition('scheduled', 'deleted'), false);
  assert.equal(m.canListingTransition('sold', 'active'), false);
  assert.equal(m.canListingTransition('unknown', 'deleted'), false);
});

test('a held listing has no owner action in any direction, delete included', () => {
  const held = m.resolveListingOwnerActions('risk_pending');
  assert.deepEqual(held, {
    canActivate: false, canPause: false, canResume: false,
    canMarkSold: false, canDelete: false, canSchedule: false, canUnschedule: false,
  });
  assert.equal(m.isOwnerHeldStatus('risk_pending'), true);
  assert.equal(m.isOwnerHeldStatus('active'), false);
});

test('a queued listing has exactly one owner action: take it out of the queue', () => {
  const actions = m.resolveListingOwnerActions('scheduled');
  assert.equal(actions.canUnschedule, true);
  assert.equal(actions.canDelete, false, 'the command table permits no transition from scheduled');
  assert.equal(actions.canPause, false);
  assert.equal(actions.canResume, false);
  assert.equal(actions.canMarkSold, false);
  assert.equal(actions.canSchedule, false, 'already queued');
  // A draft is what may be queued, and a draft may also be published or discarded.
  const draft = m.resolveListingOwnerActions('draft');
  assert.equal(draft.canSchedule, true);
  assert.equal(draft.canActivate, true);
  assert.equal(draft.canDelete, true);
  assert.equal(draft.canUnschedule, false);
  // And an active listing is the one the seller can pause, sell off-platform, or delete.
  const active = m.resolveListingOwnerActions('active');
  assert.deepEqual(active, {
    canActivate: false, canPause: true, canResume: false,
    canMarkSold: true, canDelete: true, canSchedule: false, canUnschedule: false,
  });
});

test('an unrecognised status offers no lifecycle action', () => {
  for (const raw of ['cancelled', '', null, undefined, 'unknown']) {
    const actions = m.resolveListingOwnerActions(raw);
    assert.ok(
      Object.values(actions).every((allowed) => allowed === false),
      `${String(raw)} must not earn a guessed affordance`,
    );
  }
});

test('the sold bucket groups a completed sale and a sale awaiting payment', () => {
  assert.equal(m.isSoldBucketStatus('sold'), true);
  assert.equal(m.isSoldBucketStatus('Sold'), true);
  // The bucket is a status test; the sale-awaiting-payment spelling is resolved by the alias, which
  // is what keeps the Sold filter and the row's own label saying the same thing.
  assert.equal(m.isSoldBucketStatus('reserved'), true);
  assert.equal(m.isSoldBucketStatus('removed'), false);
  assert.equal(m.isSoldBucketStatus('active'), false);
  assert.equal(m.isSoldBucketStatus('paused'), false);
  assert.equal(m.isSoldBucketStatus('draft'), false);
  assert.equal(m.isSoldBucketStatus('risk_pending'), false);
  assert.equal(m.isSoldBucketStatus('deleted'), false);
});

test('public servability is not buyability', () => {
  assert.equal(m.isPurchasableStatus('active'), true);
  assert.equal(m.isPurchasableStatus('sold'), false);
  assert.equal(m.isNonPublicStatus('sold'), false, 'a sold listing stays viewable');
  for (const status of ['draft', 'paused', 'deleted', 'risk_pending', 'scheduled']) {
    assert.equal(m.isNonPublicStatus(status), true, `${status} is not servable to a buyer`);
  }

  // The served set is the complement of the private set, so the two cannot disagree by
  // construction and no third list can be maintained alongside them.
  assert.deepEqual(
    [...m.PUBLIC_LISTING_STATUSES].sort(),
    [...m.PERSISTED_LISTING_STATUSES]
      .filter((status) => !m.NON_PUBLIC_LISTING_STATUSES.has(status))
      .sort(),
  );
  assert.equal(m.PUBLIC_LISTING_STATUSES.some((status) => m.NON_PUBLIC_LISTING_STATUSES.has(status)), false);
  assert.deepEqual(m.PUBLIC_LISTING_STATUSES, ['active', 'sold']);
  // An alias is not a member: a payload claiming `reserved` is describing a sale, and a sale is
  // viewable, but no query may filter on the alias because the column cannot hold it.
  assert.equal(m.PUBLIC_LISTING_STATUSES.includes('reserved'), false);
  assert.equal(m.isPubliclyViewableListingStatus('reserved'), true);
  assert.equal(m.isPubliclyViewableListingStatus('sold'), true);
  assert.equal(m.isPubliclyViewableListingStatus('scheduled'), false, 'a queued listing is not published');
  assert.equal(m.isPubliclyViewableListingStatus('nonsense'), false, 'an unreadable status stays private');

  // The listing-detail gate used to hand-copy this list, and its copy omitted `scheduled`.
  // It reads the decision from here now, so a fourth private spelling cannot regrow.
  const detail = read('backend/api/src/index.ts');
  assert.equal(
    /const NON_PUBLIC_STATUSES = new Set\(/.test(detail),
    false,
    'the API re-spelled the private set — read it from this file instead',
  );
  assert.match(detail, /if \(!isPubliclyViewableListingStatus\(row\.status\)\)/);
  assert.match(detail, /packages\/domain\/listingStatus\.js/);
});

test('auction eligibility follows the lot engine, and the picker is stricter on purpose', () => {
  const engine = read('backend/api/src/routes/liveLotEngine.ts');
  const guard = engine.match(/listing\.status !== '(\w+)'\s*\n\s*&& listing\.status !== '(\w+)'/);
  assert.ok(guard, 'the lot engine status guard was not found — update this gate');
  assert.deepEqual(
    [...m.AUCTION_CAPABLE_LISTING_STATUSES].sort(),
    [guard[1], guard[2]].sort(),
    'the client says a different pair of statuses can carry a live lot than the engine enforces',
  );
  // The picker refuses everything the seller plainly cannot auction, 'scheduled' included — the
  // engine would answer 409 for it.
  for (const status of ['draft', 'paused', 'sold', 'deleted', 'risk_pending', 'scheduled']) {
    assert.equal(m.isAuctionPickerEligibleStatus(status), false, `${status} cannot be auctioned`);
    assert.equal(m.AUCTION_PICKER_INELIGIBLE_STATUSES.has(status), true);
  }
  assert.equal(m.isAuctionPickerEligibleStatus('active'), true);
  // Aliases resolve before the eligibility answer: a row claiming 'reserved' is describing a
  // completed sale, and 'removed' is describing a deleted record. Neither can carry a lot.
  assert.equal(m.isAuctionPickerEligibleStatus('reserved'), false);
  assert.equal(m.isAuctionPickerEligibleStatus('removed'), false);
  // A payload that carries no status is not evidence of ineligibility; hiding those rows would
  // empty the picker. The engine stays authoritative at write time.
  for (const absent of [undefined, null, '', 'unknown']) {
    assert.equal(m.isAuctionPickerEligibleStatus(absent), true);
  }
});

test('terminal and live predicates answer the questions a surface asks', () => {
  assert.equal(m.isTerminalStatus('sold'), true);
  assert.equal(m.isTerminalStatus('deleted'), true);
  assert.equal(m.isTerminalStatus('removed'), true, 'the alias resolves to a terminal status');
  assert.equal(m.isTerminalStatus('risk_pending'), false, 'a hold is not an ending');
  assert.equal(m.isTerminalStatus('scheduled'), false);
  assert.equal(m.isLiveListingStatus('active'), true);
  assert.equal(m.isLiveListingStatus('scheduled'), false);
  assert.equal(m.isScheduledStatus('Scheduled'), true);
});

test('one key path per status, in one namespace, with an explanation only where one is owed', () => {
  for (const status of m.PERSISTED_LISTING_STATUSES) {
    assert.equal(m.listingStatusLabelKey(status), `status.${status}.label`);
  }
  assert.equal(m.listingStatusLabelKey('Reserved'), 'status.sold.label');
  assert.equal(m.listingStatusLabelKey('Removed'), 'status.deleted.label');
  assert.equal(m.listingStatusLabelKey('nonsense'), 'status.unknown.label');
  assert.equal(m.listingStatusExplanationKey('risk_pending'), 'status.risk_pending.explanation');
  assert.equal(m.listingStatusExplanationKey('scheduled'), 'status.scheduled.explanation');
  assert.equal(m.listingStatusExplanationKey('active'), null);
  assert.equal(m.listingStatusExplanationKey('sold'), null);
});

test('tone follows the meaning and stays inside the shared tone vocabulary', () => {
  const allowed = new Set(['active', 'pending', 'warning', 'muted']);
  const inputs = [...m.PERSISTED_LISTING_STATUSES, 'reserved', 'unknown', '', null];
  for (const input of inputs) {
    allowed.has(m.getListingStatusTone(input)) || assert.fail(`tone for ${String(input)}`);
  }
  assert.equal(m.getListingStatusTone('active'), 'active');
  assert.equal(m.getListingStatusTone('draft'), 'pending');
  assert.equal(m.getListingStatusTone('scheduled'), 'pending');
  assert.equal(m.getListingStatusTone('risk_pending'), 'warning');
  assert.equal(m.getListingStatusTone('paused'), 'warning');
  assert.equal(m.getListingStatusTone('sold'), 'muted');
  assert.equal(m.getListingStatusTone('nonsense'), 'muted');
});

test('the relist capability is the API command gate, member for member', () => {
  const lifecycle = read('backend/api/src/routes/listingLifecycle.ts');
  const block = lifecycle.match(/const RELISTABLE_STATUSES[^=]*=\s*new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(block, 'RELISTABLE_STATUSES was not found — the relist gate moved; update this gate');
  const apiGate = listMembers(block[1]).filter((member) => m.PERSISTED_LISTING_STATUSES.has(member));
  assert.deepEqual([...m.RELISTABLE_LISTING_STATUSES].sort(), apiGate.sort());
});

test('a terminal row has no owner transition left, and relist is still offered', () => {
  // The distinction a client gets wrong. `resolveListingOwnerActions` reads the
  // transition table, and every status command that table knows is closed for a
  // sold listing — yet `POST /listings/:id/relist` answers for it, because relist
  // does not move this row, it creates a new one. A shelf that shows only the
  // transition affordances hides the one verb a sold item has.
  const sold = m.resolveListingOwnerActions('sold');
  assert.equal(Object.values(sold).some(Boolean), false);
  assert.equal(m.canRelistListing('sold'), true);

  // The other half: a hidden listing may be relisted into a fresh row instead of
  // resumed, and every other state is refused.
  assert.equal(m.canRelistListing('paused'), true);
  for (const status of ['active', 'draft', 'deleted', 'risk_pending', 'scheduled', 'nonsense']) {
    assert.equal(m.canRelistListing(status), false, `canRelistListing(${status})`);
  }
  // Fail-closed, like every other capability in this file: an absent status is not
  // a licence to guess.
  assert.equal(m.canRelistListing(undefined), false);
  assert.equal(m.canRelistListing(null), false);
});
