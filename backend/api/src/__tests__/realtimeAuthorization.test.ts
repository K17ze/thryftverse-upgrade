import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canUserSubscribeToRealtimeTopic,
  isPublicRealtimeTopic,
} from '../lib/realtimeAuthorization.js';

test('realtime authorization permits market topics and rejects wildcard access', async () => {
  const db = {
    query: async () => ({ rows: [{ allowed: false }] }),
  };

  assert.equal(isPublicRealtimeTopic('auctions.market'), true);
  assert.equal(isPublicRealtimeTopic('auction:auction_1'), true);
  assert.equal(isPublicRealtimeTopic('co-own.asset:asset_1'), true);
  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'user_1', '*'), false);
});

test('realtime authorization restricts notification topics to their owner', async () => {
  const db = {
    query: async () => ({ rows: [{ allowed: false }] }),
  };

  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'user_1', 'notifications.user:user_1'),
    true
  );
  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'user_1', 'notifications.user:user_2'),
    false
  );
});

test('realtime authorization restricts per-user chat inbox topics to their owner', async () => {
  const db = {
    query: async () => ({ rows: [{ allowed: false }] }),
  };

  // The `chat.user:{id}` topic carries new-conversation signals (dm created,
  // group created, member added) — it must be owner-only and must not hit
  // the database for authorization.
  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'user_1', 'chat.user:user_1'),
    true
  );
  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'user_1', 'chat.user:user_2'),
    false
  );
});

test('realtime authorization resolves chat membership through the database', async () => {
  const seen: unknown[][] = [];
  const db = {
    query: async (_text: string, params?: unknown[]) => {
      seen.push(params ?? []);
      return { rows: [{ allowed: true }] };
    },
  };

  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'user_1', 'chat.conversation:conv_1'),
    true
  );
  assert.deepEqual(seen, [['conv_1', 'user_1']]);
});

test('realtime authorization allows live session topics for authenticated viewers', async () => {
  const seen: { text: string; params: unknown[] }[] = [];
  const db = {
    query: async (text: string, params?: unknown[]) => {
      seen.push({ text, params: params ?? [] });
      return { rows: [{ allowed: true }] };
    },
  };

  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'viewer_1', 'live.session:stream_1'),
    true
  );
  // The session lookup scopes to the session id AND the subscriber (host
  // fallback for pre-live states) — both params must reach the query.
  assert.deepEqual(seen[0]?.params, ['stream_1', 'viewer_1']);
});

test('realtime authorization lets only the buyer and seller follow an order', async () => {
  const seen: { text: string; params: unknown[] }[] = [];
  // The order 'ord_abc' belongs to buyer_1 and seller_1.
  const db = {
    query: async (text: string, params?: unknown[]) => {
      seen.push({ text, params: params ?? [] });
      const [orderId, userId] = params ?? [];
      const party = userId === 'buyer_1' || userId === 'seller_1';
      return { rows: [{ allowed: orderId === 'ord_abc' && party }] };
    },
  };

  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'buyer_1', 'order:ord_abc'), true);
  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'seller_1', 'order:ord_abc'), true);
  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'stranger_1', 'order:ord_abc'), false);
  // Topics are lowercased on the way in; the lookup scopes to the
  // subscriber's own orders and compares the id case-insensitively.
  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'buyer_1', 'ORDER:ORD_ABC'), true);
  assert.deepEqual(seen.at(-1)?.params, ['ord_abc', 'buyer_1']);
  assert.match(seen[0]?.text ?? '', /buyer_id = \$2 OR seller_id = \$2/);
  // Order ids never become public topics, and malformed ids never reach the database.
  assert.equal(isPublicRealtimeTopic('order:ord_abc'), false);
  const before = seen.length;
  assert.equal(await canUserSubscribeToRealtimeTopic(db, 'buyer_1', 'order:ord abc;--'), false);
  assert.equal(seen.length, before);
});

test('realtime authorization rejects live session topics for ended or missing sessions', async () => {
  const db = {
    query: async () => ({ rows: [{ allowed: false }] }),
  };

  assert.equal(
    await canUserSubscribeToRealtimeTopic(db, 'viewer_1', 'live.session:stream_ended'),
    false
  );
});
