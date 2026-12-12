// Listing interest ("ask to buy") route — contract tests.
//
// The contract this file encodes:
//   - Auth is mandatory on both routes (401, never a silent anonymous row).
//   - Writes are gated to 'sold' listings (409 INTEREST_NOT_OFFERED) —
//     interest on a buyable item states a demand the buyer can satisfy
//     by simply buying.
//   - The seller cannot show interest on their own listing (409 SELF_INTEREST).
//   - The write is idempotent BY SCHEMA: a replay hits the unique index,
//     writes nothing (rowCount 0 → alreadyInterested), and the count
//     stays exactly one — a double tap can never double-count demand.
//   - Reads are aggregate-only: the viewer's own sent state + the count.

import { describe, it, expect } from 'vitest';
import {
  registerListingInterestRoutes,
  notifyInterestedBuyersOfRelist,
  type QueueInterestRelistNotification,
} from '../routes/listingInterest.js';

// ── Mock harness ──────────────────────────────────────────────────────────────

interface MockReply {
  code: (c: number) => MockReply;
  _sentCode: number;
}

type Handler = (request: any, reply: MockReply) => Promise<any>;

function createMockReply(): MockReply {
  const reply: MockReply = {
    _sentCode: 200,
    code(c: number) {
      reply._sentCode = c;
      return reply;
    },
  };
  return reply;
}

type QueryRule = { match: RegExp; respond: (params: unknown[]) => { rows: any[]; rowCount?: number } };

function createMockPool(rules: QueryRule[]) {
  return {
    query: async (sql: string, params: unknown[] = []) => {
      for (const rule of rules) {
        if (rule.match.test(sql)) return rule.respond(params);
      }
      return { rows: [], rowCount: 0 };
    },
  } as any;
}

const SOLD_LISTING = { seller_id: 's1', status: 'sold' };
const ACTIVE_LISTING = { seller_id: 's1', status: 'active' };

describe('listing interest routes', () => {
  function buildApp(rules: QueryRule[], authUserId: string | undefined = 'u1') {
    const captured: { get: Handler | null; post: Handler | null } = { get: null, post: null };
    const app = {
      get: (_path: string, handler: Handler) => { captured.get = handler; },
      post: (_path: string, handler: Handler) => { captured.post = handler; },
    } as any;
    const pool = createMockPool(rules);
    registerListingInterestRoutes({ app, db: pool, readDb: pool });
    const call = async (which: 'get' | 'post', request: any = {}) => {
      const handler = captured[which];
      if (!handler) throw new Error(`no ${which} handler registered`);
      const reply = createMockReply();
      // The request's own `authUser` (including an explicit `undefined` for
      // the anonymous cases) wins over the buildApp default.
      const result = await handler({ authUser: authUserId ? { userId: authUserId } : undefined, ...request }, reply);
      return { status: reply._sentCode, body: result };
    };
    return { call };
  }

  const listingExists = { match: /SELECT id FROM listings|SELECT seller_id, status FROM listings/, respond: () => ({ rows: [SOLD_LISTING] }) };

  it('GET without auth is 401 — never a silent anonymous read', async () => {
    const { call } = buildApp([{ ...listingExists }]);
    const { status } = await call('get', { params: { listingId: 'l1' }, authUser: undefined });
    expect(status).toBe(401);
  });

  it('GET missing listing is 404', async () => {
    const { call } = buildApp([]);
    const { status, body } = await call('get', { params: { listingId: 'l1' } });
    expect(status).toBe(404);
    expect(body.code).toBe('NOT_FOUND');
  });

  it('GET returns the viewer sent-state and the aggregate count only', async () => {
    const { call } = buildApp([
      listingExists,
      { match: /EXISTS\(SELECT 1 FROM listing_interest/, respond: () => ({ rows: [{ exists: true }] }) },
      { match: /COUNT\(\*\) AS count FROM listing_interest/, respond: () => ({ rows: [{ count: '3' }] }) },
    ]);
    const { status, body } = await call('get', { params: { listingId: 'l1' } });
    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, interestSent: true, interestCount: 3 });
  });

  it('POST without auth is 401 — demand is never anonymous', async () => {
    const { call } = buildApp([{ ...listingExists }]);
    const { status } = await call('post', { params: { listingId: 'l1' }, authUser: undefined });
    expect(status).toBe(401);
  });

  it('POST on a buyable listing is 409 INTEREST_NOT_OFFERED', async () => {
    const { call } = buildApp([
      { match: /SELECT seller_id, status FROM listings/, respond: () => ({ rows: [ACTIVE_LISTING] }) },
    ]);
    const { status, body } = await call('post', { params: { listingId: 'l1' } });
    expect(status).toBe(409);
    expect(body.code).toBe('INTEREST_NOT_OFFERED');
  });

  it('POST on own listing is 409 SELF_INTEREST', async () => {
    const { call } = buildApp([
      { match: /SELECT seller_id, status FROM listings/, respond: () => ({ rows: [{ seller_id: 'u1', status: 'sold' }] }) },
    ]);
    const { status, body } = await call('post', { params: { listingId: 'l1' } }, );
    expect(status).toBe(409);
    expect(body.code).toBe('SELF_INTEREST');
  });

  it('POST on a sold listing writes one row and returns the count', async () => {
    const { call } = buildApp([
      listingExists,
      { match: /INSERT INTO listing_interest/, respond: () => ({ rows: [{ id: 'int_1' }], rowCount: 1 }) },
      { match: /COUNT\(\*\) AS count FROM listing_interest/, respond: () => ({ rows: [{ count: '1' }] }) },
    ]);
    const { status, body } = await call('post', { params: { listingId: 'l1' } });
    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, interestSent: true, alreadyInterested: false, interestCount: 1 });
  });

  it('POST replay writes nothing — the double tap cannot double-count', async () => {
    const { call } = buildApp([
      listingExists,
      { match: /INSERT INTO listing_interest/, respond: () => ({ rows: [], rowCount: 0 }) },
      { match: /COUNT\(\*\) AS count FROM listing_interest/, respond: () => ({ rows: [{ count: '1' }] }) },
    ]);
    const { status, body } = await call('post', { params: { listingId: 'l1' } });
    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, interestSent: true, alreadyInterested: true, interestCount: 1 });
  });
});

// ── Relist fan-out ───────────────────────────────────────────────────────────
//
// The relist clone's only audience is the buyers who asked about the source
// listing. The contract: targeted read of the interest rows, one targeted
// notification per recipient carrying the CLONE id (route + payload), an
// idempotency key that pins clone+recipient (a replayed relist can never
// double-notify), and silence when nobody asked.

describe('notifyInterestedBuyersOfRelist', () => {
  interface CapturedNotification {
    userId: string;
    title: string;
    body: string;
    eventType?: string;
    payload?: Record<string, unknown>;
    route?: Record<string, unknown>;
    imageUrl?: string;
    idempotencyKey?: string;
  }

  function buildFanout(userIds: string[]) {
    const pool = createMockPool([
      {
        match: /SELECT user_id\s+FROM listing_interest/,
        respond: () => ({ rows: userIds.map((user_id) => ({ user_id })) }),
      },
    ]);
    const captured: CapturedNotification[] = [];
    const queueNotification: QueueInterestRelistNotification = async (input) => {
      captured.push(input as CapturedNotification);
      return `notif_${captured.length}`;
    };
    return { pool, captured, queueNotification };
  }

  const baseInput = {
    sourceListingId: 'l_src',
    cloneListingId: 'l_clone',
    title: 'Vintage denim jacket',
    priceGbp: 45,
    imageUrl: 'https://cdn.example.com/cover.jpg',
    sellerId: 's1',
  };

  it('notifies every interested buyer, targeting the CLONE listing', async () => {
    const { pool, captured, queueNotification } = buildFanout(['u1', 'u2']);
    const result = await notifyInterestedBuyersOfRelist({ db: pool, ...baseInput, queueNotification });
    expect(result).toEqual({ evaluated: 2, notified: 2 });
    expect(captured).toHaveLength(2);
    for (const notification of captured) {
      expect(notification.eventType).toBe('interest_relisted');
      expect(notification.route).toEqual({ screen: 'ItemDetail', params: { itemId: 'l_clone' } });
      expect(notification.payload).toEqual({ listingId: 'l_clone', sourceListingId: 'l_src' });
      expect(notification.body).toBe('Vintage denim jacket — £45.00');
    }
  });

  it('the idempotency key pins clone + recipient — a replay cannot double-notify', async () => {
    const { pool, captured, queueNotification } = buildFanout(['u1']);
    await notifyInterestedBuyersOfRelist({ db: pool, ...baseInput, queueNotification });
    expect(captured[0]?.idempotencyKey).toBe('interest_relisted_l_clone_u1');
  });

  it('nobody asked → nobody is notified (no broadcast)', async () => {
    const { pool, captured, queueNotification } = buildFanout([]);
    const result = await notifyInterestedBuyersOfRelist({ db: pool, ...baseInput, queueNotification });
    expect(result).toEqual({ evaluated: 0, notified: 0 });
    expect(captured).toHaveLength(0);
  });

  it('a deduped enqueue (null return) is not counted as notified', async () => {
    const { pool, queueNotification } = buildFanout(['u1']);
    const result = await notifyInterestedBuyersOfRelist({
      db: pool,
      ...baseInput,
      queueNotification: async () => null,
    });
    expect(result).toEqual({ evaluated: 1, notified: 0 });
  });

  it('a titleless source still notifies with the price — never an empty body', async () => {
    const { pool, captured, queueNotification } = buildFanout(['u1']);
    await notifyInterestedBuyersOfRelist({ db: pool, ...baseInput, title: null, queueNotification });
    expect(captured[0]?.body).toBe('£45.00');
  });
});