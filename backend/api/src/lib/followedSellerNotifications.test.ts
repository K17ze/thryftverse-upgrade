/**
 * Followed-seller new-listing fan-out contract.
 *
 * Locks the wiring decisions of lib/followedSellerNotifications.ts — the
 * emitter that closes the dead `new_listing_from_followed_seller` family:
 *
 *   - every follower of the publisher gets exactly one notification with
 *     the family grammar: eventType, the validated ItemDetail route, the
 *     listing payload, publisher actor identity, and a per-(listing,
 *     follower) idempotency key;
 *   - the probe self-gates on SQL: status='active' AND relisted_from_id IS
 *     NULL — a draft/held/deleted listing or a relist clone notifies
 *     nobody (a clone's audience is the interested buyers, not the
 *     follower base);
 *   - keyset pagination walks the whole follower base in pages (a page is
 *     not a cap) and the cursor advances monotonically;
 *   - best-effort: one recipient's queue failure never rejects and never
 *     strands the remaining recipients;
 *   - a deduped enqueue (null return) is evaluated but not counted as
 *     notified;
 *   - taxonomy: the event maps to the 'followers' push category and the
 *     social channel, and is deliberately NOT critical — quiet hours and
 *     the category toggle gate it like the rest of the social family.
 *
 * Dialect: node:test (no vitest import) — picked up by scripts/run-unit-tests.mjs.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  notifyFollowersOfNewListing,
  type FollowedSellerQueueFn,
} from './followedSellerNotifications.js';
import {
  mapEventToPushCategory,
  mapEventTypeToChannelId,
  isCriticalEventType,
  type DbQueryable,
} from './workerHelpers.js';

type QueueCall = Parameters<FollowedSellerQueueFn>[0];

interface CapturedQuery {
  sql: string;
  params: unknown[];
}

/** Scripted fake pool — rules match on SQL text and every (sql, params)
 *  pair is captured, so the probe's gating contract can be asserted at the
 *  boundary instead of being re-implemented in the fake. */
function fakePool(
  rules: {
    match: RegExp;
    respond: (params: unknown[], sql: string) => { rows: unknown[]; rowCount?: number };
  }[],
) {
  const queries: CapturedQuery[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    for (const rule of rules) {
      if (rule.match.test(sql)) return rule.respond(params, sql);
    }
    return { rows: [], rowCount: 0 };
  };
  return {
    queries,
    db: { query: query as unknown as DbQueryable['query'] } as DbQueryable,
  };
}

function recordingQueue(): { queue: FollowedSellerQueueFn; calls: QueueCall[] } {
  const calls: QueueCall[] = [];
  return {
    calls,
    queue: async (input) => {
      calls.push(input);
      return `notif_${calls.length}`;
    },
  };
}

const LISTING_ROW = {
  id: 'lst_1',
  seller_id: 'usr_seller',
  title: 'Vintage leather jacket',
  price_gbp: '42.50',
  image_url: 'https://cdn.example.com/cover.jpg',
};

const SELLER_ROW = { username: 'alex', display_name: 'Alex' };

/** Deterministic, lexically-sortable follow ids for keyset pagination. */
function followerRows(userIds: string[]) {
  return userIds.map((follower_id, index) => ({
    id: `follow_${String(index).padStart(4, '0')}`,
    follower_id,
  }));
}

function listingAndSellerRules() {
  return [
    { match: /FROM listings l/, respond: () => ({ rows: [LISTING_ROW] }) },
    { match: /FROM users WHERE id/, respond: () => ({ rows: [SELLER_ROW] }) },
  ];
}

function keysetFollowerRule(rows: { id: string; follower_id: string }[]) {
  return {
    match: /FROM user_follows/,
    respond: (params: unknown[]) => {
      const cursor = String(params[1] ?? '');
      const limit = Number(params[2]);
      return { rows: rows.filter((row) => row.id > cursor).slice(0, limit) };
    },
  };
}

describe('notifyFollowersOfNewListing', () => {
  it('notifies every follower of the publisher with the family grammar', async () => {
    const allFollowers = followerRows(['usr_a', 'usr_b', 'usr_c']);
    const { db } = fakePool([
      ...listingAndSellerRules(),
      keysetFollowerRule(allFollowers),
    ]);
    const { queue, calls } = recordingQueue();

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
    });

    assert.deepEqual(result, { evaluated: 3, notified: 3 });
    assert.equal(calls.length, 3);
    const recipients = new Set(calls.map((call) => call.userId));
    assert.deepEqual([...recipients].sort(), ['usr_a', 'usr_b', 'usr_c']);
    for (const call of calls) {
      assert.equal(call.eventType, 'new_listing_from_followed_seller');
      assert.equal(call.title, 'New from Alex');
      assert.equal(call.body, 'Vintage leather jacket — £42.50');
      // Actor identity: the publisher rides as the actor, so the social row
      // leads with the seller's avatar and the realtime payload resolves
      // their username.
      assert.equal(call.actorUserId, 'usr_seller');
      // Route fidelity: the validated ItemDetail destination — the same
      // grammar interest_relisted emits for its clone audience.
      assert.deepEqual(call.route, { screen: 'ItemDetail', params: { itemId: 'lst_1' } });
      assert.deepEqual(call.payload, {
        event: 'new_listing_from_followed_seller',
        listingId: 'lst_1',
        listingTitle: 'Vintage leather jacket',
      });
      assert.equal(call.imageUrl, 'https://cdn.example.com/cover.jpg');
      assert.deepEqual(call.metadata, { source: 'listing_publish' });
    }
  });

  it('the idempotency key pins listing + recipient — a replay cannot double-notify', async () => {
    const { db } = fakePool([
      ...listingAndSellerRules(),
      keysetFollowerRule(followerRows(['usr_a'])),
    ]);
    const { queue, calls } = recordingQueue();

    await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
    });

    assert.equal(calls[0]?.idempotencyKey, 'new_listing_fls_lst_1_usr_a');
  });

  it('the probe self-gates on active status and excludes relist clones', async () => {
    const { db, queries } = fakePool([
      ...listingAndSellerRules(),
      keysetFollowerRule(followerRows(['usr_a'])),
    ]);
    const { queue } = recordingQueue();

    await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
    });

    const probe = queries.find((query) => /FROM listings l/.test(query.sql));
    assert.ok(probe, 'the listing probe must run');
    assert.match(probe.sql, /status = 'active'/);
    // A relist clone is the same item — its audience is the interested
    // buyers (interest_relisted), never the follower base. The gate lives
    // in SQL so no call site can flood followers on a relist.
    assert.match(probe.sql, /relisted_from_id IS NULL/);
  });

  it('a listing the probe rejects — draft, held, deleted, or a relist clone — notifies nobody', async () => {
    const { db } = fakePool([
      { match: /FROM listings l/, respond: () => ({ rows: [] }) },
    ]);
    const { queue, calls } = recordingQueue();

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_rejected',
      queueNotification: queue,
    });

    assert.deepEqual(result, { evaluated: 0, notified: 0 });
    assert.equal(calls.length, 0);
  });

  it('keyset pagination walks the whole follower base in pages', async () => {
    // 5 followers at batchSize 2 → pages of 2/2/1. The short final page
    // stops the loop; every follower is evaluated exactly once.
    const allFollowers = followerRows(['usr_a', 'usr_b', 'usr_c', 'usr_d', 'usr_e']);
    const cursors: string[] = [];
    const { db } = fakePool([
      ...listingAndSellerRules(),
      {
        match: /FROM user_follows/,
        respond: (params: unknown[]) => {
          const cursor = String(params[1] ?? '');
          cursors.push(cursor);
          const limit = Number(params[2]);
          return { rows: allFollowers.filter((row) => row.id > cursor).slice(0, limit) };
        },
      },
    ]);
    const { queue, calls } = recordingQueue();

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
      batchSize: 2,
    });

    assert.deepEqual(result, { evaluated: 5, notified: 5 });
    assert.equal(calls.length, 5);
    assert.equal(new Set(calls.map((call) => call.userId)).size, 5);
    assert.deepEqual(cursors, ['', 'follow_0001', 'follow_0003']);
  });

  it('a deduped enqueue (null return) is evaluated but not counted as notified', async () => {
    const { db } = fakePool([
      ...listingAndSellerRules(),
      keysetFollowerRule(followerRows(['usr_a'])),
    ]);

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: async () => null,
    });

    assert.deepEqual(result, { evaluated: 1, notified: 0 });
  });

  it('is best-effort — one recipient failure never rejects and the others still send', async () => {
    const { db } = fakePool([
      ...listingAndSellerRules(),
      keysetFollowerRule(followerRows(['usr_bad', 'usr_good'])),
    ]);
    const sent: string[] = [];
    const queue: FollowedSellerQueueFn = async (input) => {
      if (input.userId === 'usr_bad') throw new Error('redis down');
      sent.push(input.userId);
      return 'notif_1';
    };

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
    });

    // The publish that already committed must not fail on notification
    // I/O — and one bad recipient must not strand the page.
    assert.deepEqual(result, { evaluated: 2, notified: 1 });
    assert.deepEqual(sent, ['usr_good']);
  });

  it('degrades the label, never the fan-out, when the publisher profile is gone', async () => {
    const { db } = fakePool([
      { match: /FROM listings l/, respond: () => ({ rows: [LISTING_ROW] }) },
      { match: /FROM users WHERE id/, respond: () => ({ rows: [] }) },
      keysetFollowerRule(followerRows(['usr_a'])),
    ]);
    const { queue, calls } = recordingQueue();

    const result = await notifyFollowersOfNewListing({
      db,
      listingId: 'lst_1',
      queueNotification: queue,
    });

    assert.deepEqual(result, { evaluated: 1, notified: 1 });
    assert.equal(calls[0]?.title, 'New from a seller you follow');
    assert.equal(calls[0]?.actorUserId, 'usr_seller');
  });
});

describe('followed-seller event taxonomy', () => {
  it('maps to the followers push category and the social channel', () => {
    assert.equal(
      mapEventToPushCategory('new_listing_from_followed_seller'),
      'followers',
    );
    assert.equal(
      mapEventTypeToChannelId('new_listing_from_followed_seller'),
      'social',
    );
  });

  it('is not a critical type — quiet hours and the category toggle gate it', () => {
    // A new listing is not owed breakthrough delivery: master pause, the
    // 'followers' toggle and quiet-hours deferral all apply, exactly like
    // new_follower and live_started.
    assert.ok(!isCriticalEventType('new_listing_from_followed_seller'));
  });
});