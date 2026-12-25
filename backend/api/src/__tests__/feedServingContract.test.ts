/**
 * Feed serving contract — three provable defects in routes/feed.ts that the
 * /search/listings served-impression fix (promotionServedImpressions.test.ts)
 * did not cover, because the same patterns were copy-carried into the feed
 * routes:
 *
 *   1. CANDIDATE-SET IMPRESSIONS. /feed/home recorded a promotion impression
 *      for EVERY fetched promoted candidate, but the blend drops every paid
 *      unit when the organic page never reaches a slot boundary
 *      (organic.length < DEFAULT_PROMOTED_SLOT_EVERY = 6). A 3-item feed
 *      page could log sponsored impressions while returning no ad at all —
 *      fabricated rows in promotion_impressions, the table the seller spend
 *      report reads. The route now records the blend's SERVED set only.
 *
 *   2. EARLY-FEED-END. nextCursor was emitted only when the merged page
 *      EXCEEDED limit. A source that returned exactly its LIMIT (saturated —
 *      more rows exist) with the other sources empty produced
 *      entries.length === limit → nextCursor null → the client stopped
 *      paging a feed that still had an unserved tail. Same shape on
 *      /feed/following.
 *
 *   3. TRENDING VELOCITY UNITS. The numerator counted events inside the
 *      selected window; the denominator divided by time-since-CREATION. Two
 *      listings with identical recent engagement ranked up to 30x apart on
 *      age alone (50 events/24h: 50/24 for a fresh lot vs 50/720 for a
 *      30-day-old one). The denominator is now LEAST(lifetime, window) so
 *      numerator and denominator describe the same interval.
 *
 * Vitest dialect (not node:test) because the routes/feed.ts import chain
 * pulls module-level BullMQ/ioredis connections that keep a bare node
 * process alive without a Redis server — the same reason
 * promotionServedImpressions.test.ts is vitest.
 */

import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

import { registerFeedRoutes } from '../routes/feed.js';

// ── Harness (same pattern as feedLooksPrivacyGate.test.ts) ───────────────────

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) { this.statusCode = statusCode; return this; },
    send(payload: unknown) { return payload; },
  };
}

const request = (query: Record<string, unknown> = {}) => ({
  authUser: undefined,
  query,
  body: {},
  params: {},
  log: { error() {}, warn() {} },
});

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

// ── Fixtures ──────────────────────────────────────────────────────────────────

const iso = (hoursAgo: number) =>
  new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString();

function organicListingRow(n: number) {
  return {
    id: `lst_org_${n}`,
    seller_id: `usr_org_${n}`,
    title: `Organic jacket ${n}`,
    description: 'Waxed cotton, honest wear.',
    price_gbp: '45.00',
    image_url: null,
    status: 'active',
    category: 'men',
    brand: 'Barbour',
    size: 'M',
    condition: 'good',
    original_price_gbp: null,
    shipping_method: null,
    shipping_payer: null,
    created_at: iso(n),
    auction_ends_at: null,
    auction_bid_count: null,
    auction_current_bid_gbp: null,
  };
}

function promotedListingRow(n: number) {
  return {
    promotion_id: `prm_${n}`,
    id: `lst_ad_${n}`,
    seller_id: 'usr_ad',
    title: `Sponsored jacket ${n}`,
    description: 'Paid placement.',
    price_gbp: '60.00',
    image_url: null,
    status: 'active',
    category: 'men',
    brand: 'Barbour',
    size: 'M',
    condition: 'good',
    original_price_gbp: null,
    shipping_method: null,
    shipping_payer: null,
    auction_ends_at: null,
    auction_bid_count: null,
    auction_current_bid_gbp: null,
    accepts_offers: true,
    created_at: iso(30),
  };
}

// ── Query discriminators (most specific first) ────────────────────────────────

const isHomeListingsQuery = (t: string) =>
  t.includes('FROM listings') && t.includes('live_a.status');
const isFeedLooksQuery = (t: string) => t.includes('FROM looks l');
const isPostersQuery = (t: string) => t.includes('FROM posters');
const isMediaQuery = (t: string) =>
  t.includes('FROM listing_images') || t.includes('FROM media_derivatives');
const isPromotionEndSweep = (t: string) =>
  t.startsWith('UPDATE listing_promotions');
const isShopBoostEnrol = (t: string) =>
  t.includes('INSERT INTO listing_promotions');
const isPromotionDueSweep = (t: string) =>
  t.includes('SELECT id FROM listing_promotions');
const isPromotedServingQuery = (t: string) =>
  t.includes('FROM listing_promotions p') && t.includes('spend_day = CURRENT_DATE');
const isImpressionInsert = (t: string) =>
  t.includes('INSERT INTO promotion_impressions');
const isIdentityQuery = (t: string) =>
  t.includes('FROM users u') && t.includes('ANY(');
const isFollowingListingsQuery = (t: string) =>
  t.includes('JOIN user_follows uf ON uf.following_id = l.seller_id');
const isFollowingLooksQuery = (t: string) =>
  t.includes('JOIN user_follows uf ON uf.following_id = l.creator_id');
const isTrendingQuery = (t: string) =>
  t.includes('FROM listings l') && t.includes('listing_events');
const isEvergreenScan = (t: string) =>
  t.includes('FROM listings l') && t.includes('ORDER BY l.created_at DESC');
const isCategoryVocabularyQuery = (t: string) =>
  t.includes('FROM taxonomy_nodes') && t.includes("type = 'category'");
const isEvergreenSalesQuery = (t: string) =>
  t.includes('FROM orders o') && t.includes("status IN ('paid', 'shipped', 'delivered', 'completed')");

interface FeedStubOptions {
  organicCount?: number;
  promotedCount?: number;
  followingListings?: Array<{ id: string; created_at: string }>;
  followingLooks?: Array<{ id: string; created_at: string }>;
  /** The evergreen scan's rows — brand/category mix for the aggregate lock. */
  evergreenRows?: Array<{ brand: string | null; category: string | null; image_url: string | null; created_at: string }>;
  /** The taxonomy vocabulary the category merge reads. */
  evergreenVocabulary?: Array<{ id: string; display_key: string; name: string; synonyms: string[] | null }>;
  /** The settled-sales leg's rows — brand → sales count for the demand-side
   *  lock. Absent/empty = the sales pool is too thin (supply-side fallback). */
  evergreenSales?: Array<{ brand: string; sales: number }>;
}

function createFeedStub(options: FeedStubOptions = {}) {
  const { organicCount = 0, promotedCount = 0 } = options;
  const calls: Array<{ text: string; params?: unknown[] }> = [];

  const query = async (sql: string, params: unknown[] = []) => {
    const text = normalize(sql);
    calls.push({ text, params });

    if (isImpressionInsert(text)) return { rows: [], rowCount: 0 };
    if (isPromotedServingQuery(text)) {
      const rows = Array.from({ length: promotedCount }, (_, i) => promotedListingRow(i + 1));
      return { rows, rowCount: rows.length };
    }
    if (isPromotionEndSweep(text) || isShopBoostEnrol(text) || isPromotionDueSweep(text)) {
      return { rows: [], rowCount: 0 };
    }
    if (isMediaQuery(text)) return { rows: [], rowCount: 0 };
    if (isIdentityQuery(text)) return { rows: [], rowCount: 0 };
    if (isHomeListingsQuery(text)) {
      const rows = Array.from({ length: organicCount }, (_, i) => organicListingRow(i + 1));
      return { rows, rowCount: rows.length };
    }
    if (isFollowingListingsQuery(text)) {
      const rows = (options.followingListings ?? []).map((l) => ({
        ...l,
        seller_id: 'seller-followed',
        title: `Item ${l.id}`,
        description: `Description for ${l.id}`,
        price_gbp: '42.00',
        image_url: null,
        status: 'active',
        category: 'clothing',
        subcategory: null,
        brand: null,
        size: null,
        condition: 'Good',
        original_price_gbp: null,
        shipping_method: null,
        shipping_payer: null,
        seller_username: 'followedseller',
        like_count: 0,
        auction_ends_at: null,
        auction_bid_count: null,
        auction_current_bid_gbp: null,
      }));
      return { rows, rowCount: rows.length };
    }
    if (isFollowingLooksQuery(text) || isFeedLooksQuery(text)) {
      const rows = (options.followingLooks ?? []).map((l) => ({
        id: l.id,
        creator_id: 'creator-followed',
        title: `Look ${l.id}`,
        media_url: `https://cdn.test/${l.id}.jpg`,
        cover_media: null,
        created_at: l.created_at,
      }));
      return { rows, rowCount: rows.length };
    }
    if (isPostersQuery(text)) return { rows: [], rowCount: 0 };
    if (isTrendingQuery(text)) return { rows: [], rowCount: 0 };
    if (isEvergreenScan(text)) {
      const rows = options.evergreenRows ?? [];
      return { rows, rowCount: rows.length };
    }
    if (isEvergreenSalesQuery(text)) {
      const rows = (options.evergreenSales ?? []).map((r) => ({ brand: r.brand, sales: r.sales }));
      return { rows, rowCount: rows.length };
    }
    if (isCategoryVocabularyQuery(text)) {
      const rows = options.evergreenVocabulary ?? [];
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 0 };
  };

  return { pool: { query } as unknown as Pool, calls };
}

function registerFeeds(pool: Pool) {
  const { app, handlers } = createRouteHarness();
  registerFeedRoutes({ app, db: pool, readDb: pool });
  return handlers;
}

// ── 1. Served-set promotion impressions ──────────────────────────────────────

describe('/feed/home served-impression recording', () => {
  it('records zero impressions when the organic page never reaches a slot boundary', async () => {
    // 3 organic items < DEFAULT_PROMOTED_SLOT_EVERY (6): the blend drops
    // every paid unit. Pre-fix the route logged both candidates anyway —
    // impression rows for ads the response never carried.
    const { pool, calls } = createFeedStub({ organicCount: 3, promotedCount: 2 });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/home')!(request({ limit: 20 }), createReply());

    expect(res.items).toHaveLength(3);
    expect(res.items.some((item: { promoted?: boolean }) => item.promoted)).toBe(false);
    expect(
      calls.filter((c) => isImpressionInsert(c.text)),
      'no impression may be recorded for units never emitted',
    ).toHaveLength(0);
  });

  it('records exactly the served placements once a slot boundary is reached', async () => {
    const { pool, calls } = createFeedStub({ organicCount: 8, promotedCount: 2 });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/home')!(request({ limit: 20 }), createReply());

    // Slot fires after the 6th organic; the second candidate trails the tail.
    expect(res.items).toHaveLength(10);
    expect(res.items.filter((item: { promoted?: boolean }) => item.promoted)).toHaveLength(2);

    const inserts = calls.filter((c) => isImpressionInsert(c.text));
    expect(inserts).toHaveLength(1);
    expect(inserts[0]!.params).toEqual([
      'prm_1', 'lst_ad_1', null, 'feed_home',
      'prm_2', 'lst_ad_2', null, 'feed_home',
    ]);
  });
});

// ── 2. Saturation-aware nextCursor ───────────────────────────────────────────

describe('/feed/home nextCursor saturation', () => {
  it('pages on when a source is saturated at the limit even if the merged page equals limit', async () => {
    // limit=5, the listings source returns exactly 5 rows (saturated — the
    // fixture corpus is larger), posters/looks empty. Pre-fix
    // entries.length (5) was not > limit, so nextCursor came back null and
    // the client stopped paging a feed with an unserved listings tail.
    const { pool } = createFeedStub({ organicCount: 5 });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/home')!(request({ limit: 5 }), createReply());

    expect(res.items).toHaveLength(5);
    expect(
      res.nextCursor,
      'a saturated source must keep the feed pageable',
    ).not.toBeNull();
  });

  it('ends the feed when every source is below its limit', async () => {
    const { pool } = createFeedStub({ organicCount: 3 });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/home')!(request({ limit: 20 }), createReply());

    expect(res.items).toHaveLength(3);
    expect(res.nextCursor).toBeNull();
  });
});

describe('/feed/following nextCursor saturation', () => {
  it('pages on when the followed-listings source is saturated at the limit', async () => {
    const following = Array.from({ length: 5 }, (_, i) => ({
      id: `fl_${i}`,
      created_at: iso(i + 1),
    }));
    const { pool } = createFeedStub({ followingListings: following });
    const handlers = registerFeeds(pool);

    const authRequest = {
      ...request({ limit: 5 }),
      authUser: { userId: 'viewer-1' },
    };
    const res = await handlers.get('GET /feed/following')!(authRequest, createReply());

    expect(res.items).toHaveLength(5);
    expect(
      res.nextCursor,
      'a saturated followed-listings source must keep the feed pageable',
    ).not.toBeNull();
  });
});

// ── 3. Trending velocity window consistency ──────────────────────────────────

describe('/feed/trending velocity denominator', () => {
  it('bounds the denominator by the event window, not the listing lifetime', async () => {
    const { pool, calls } = createFeedStub();
    const handlers = registerFeeds(pool);

    await handlers.get('GET /feed/trending')!(request({}), createReply());

    const trending = calls.find((c) => isTrendingQuery(c.text));
    expect(trending, 'the trending query must have executed').toBeDefined();
    const text = trending!.text;
    expect(
      text.includes('LEAST(EXTRACT(EPOCH FROM (NOW() - l.created_at)) / 3600,'),
      'the velocity denominator must cap lifetime hours at the window hours',
    ).toBe(true);
    // The window hours are bound as a parameter (24 for the default window),
    // never hardcoded per-row.
    expect(trending!.params).toContain(24);
  });
});

// ── 4. Evergreen entry aggregates ────────────────────────────────────────────

describe('/feed/evergreen aggregate contract', () => {
  const vocabulary = [
    { id: 'women-clothing', display_key: 'women-clothing', name: 'Women', synonyms: ['womens'] },
    { id: 'men-clothing', display_key: 'men-clothing', name: 'Men', synonyms: [] },
  ];

  it('merges stored spellings into one department option and tallies brands case-folded', async () => {
    const { pool } = createFeedStub({
      evergreenVocabulary: vocabulary,
      evergreenRows: [
        // Women: id-stored, display-name-stored and synonym rows — one option.
        { brand: 'Nike', category: 'women-clothing', image_url: 'https://cdn.test/a.jpg', created_at: iso(1) },
        { brand: 'nike', category: 'Women', image_url: null, created_at: iso(2) },
        { brand: 'NIKE ', category: 'womens', image_url: null, created_at: iso(3) },
        // Men: one row. Zara: one row, unmapped category spelling.
        { brand: 'Zara', category: 'men-clothing', image_url: null, created_at: iso(4) },
        { brand: 'Nike', category: 'vintage-coats', image_url: null, created_at: iso(5) },
        // A third distinct brand clears the flat-catalogue floor (3 brands).
        { brand: 'Adidas', category: 'men-clothing', image_url: null, created_at: iso(6) },
      ],
    });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/evergreen')!(request({}), createReply());

    expect(res.ok).toBe(true);
    expect(res.coverage).toBe('full');
    // Brands: case-folded into one "Nike" (3), display name first-seen.
    expect(res.brands).toEqual([
      { name: 'Nike', count: 4, cover: 'https://cdn.test/a.jpg' },
      { name: 'Adidas', count: 1, cover: null },
      { name: 'Zara', count: 1, cover: null },
    ]);
    // Categories: the three Women spellings merge onto one department (3);
    // Men (2 — men-clothing + the Adidas row); the unmapped legacy spelling
    // stays out.
    expect(res.categories).toEqual([
      { id: 'women-clothing', name: 'Women', count: 3, cover: 'https://cdn.test/a.jpg' },
      { id: 'men-clothing', name: 'Men', count: 2, cover: null },
    ]);
  });

  it('drops the brand block below three distinct brands and reports a sampled scan honestly', async () => {
    const { pool } = createFeedStub({
      evergreenVocabulary: vocabulary,
      evergreenRows: [
        { brand: 'Nike', category: 'women-clothing', image_url: null, created_at: iso(1) },
        { brand: 'nike', category: 'women-clothing', image_url: null, created_at: iso(2) },
      ],
    });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/evergreen')!(request({}), createReply());

    // Two distinct brands is a flat catalogue, not a trend — the block omits.
    expect(res.brands).toEqual([]);
    expect(res.coverage).toBe('full');
  });

  it('returns empty blocks for an empty active catalogue', async () => {
    const { pool } = createFeedStub({ evergreenVocabulary: vocabulary });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/evergreen')!(request({}), createReply());

    expect(res.ok).toBe(true);
    expect(res.brands).toEqual([]);
    expect(res.categories).toEqual([]);
  });

  it('ranks brands by settled sales when the sales pool is thick enough (Vinted best-selling grammar)', async () => {
    const { pool } = createFeedStub({
      evergreenVocabulary: vocabulary,
      // Active supply: Nike (4 listings), Zara (1), Adidas (1).
      evergreenRows: [
        { brand: 'Nike', category: 'women-clothing', image_url: 'https://cdn.test/a.jpg', created_at: iso(1) },
        { brand: 'nike', category: 'Women', image_url: null, created_at: iso(2) },
        { brand: 'NIKE ', category: 'womens', image_url: null, created_at: iso(3) },
        { brand: 'Nike', category: 'vintage-coats', image_url: null, created_at: iso(4) },
        { brand: 'Zara', category: 'men-clothing', image_url: null, created_at: iso(5) },
        { brand: 'Adidas', category: 'men-clothing', image_url: null, created_at: iso(6) },
      ],
      // Settled sales: Zara outsells Nike — the demand-side ranking must
      // put Zara first even though Nike has more active listings.
      evergreenSales: [
        { brand: 'zara', sales: 9 },
        { brand: 'nike', sales: 4 },
        { brand: 'adidas', sales: 2 },
      ],
    });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/evergreen')!(request({}), createReply());

    expect(res.ok).toBe(true);
    expect(res.brandMetric).toBe('sales');
    // Ranked by settled sales (Zara 9 > Nike 4 > Adidas 2), each carrying its
    // supply-side listing count + cover from the active scan. The sold-out
    // case is excluded by the endpoint (a brand needs an active listing).
    expect(res.brands).toEqual([
      { name: 'Zara', count: 1, cover: null, sales: 9 },
      { name: 'Nike', count: 4, cover: 'https://cdn.test/a.jpg', sales: 4 },
      { name: 'Adidas', count: 1, cover: null, sales: 2 },
    ]);
  });

  it('falls back to the supply-side listings metric when the sales pool is too thin', async () => {
    const { pool } = createFeedStub({
      evergreenVocabulary: vocabulary,
      evergreenRows: [
        { brand: 'Nike', category: 'women-clothing', image_url: null, created_at: iso(1) },
        { brand: 'Zara', category: 'men-clothing', image_url: null, created_at: iso(2) },
        { brand: 'Adidas', category: 'men-clothing', image_url: null, created_at: iso(3) },
      ],
      // Only two brands have sales — below MIN_SALES_BRANDS (3), so the
      // demand-side claim cannot be earned and the leg falls back.
      evergreenSales: [
        { brand: 'zara', sales: 9 },
        { brand: 'nike', sales: 4 },
      ],
    });
    const handlers = registerFeeds(pool);

    const res = await handlers.get('GET /feed/evergreen')!(request({}), createReply());

    expect(res.ok).toBe(true);
    expect(res.brandMetric).toBe('listings');
    // Supply-side ranking by active listings (Nike 1, Zara 1, Adidas 1 —
    // alphabetical tie-break), and NO sales figure on any chip.
    expect(res.brands).toEqual([
      { name: 'Adidas', count: 1, cover: null },
      { name: 'Nike', count: 1, cover: null },
      { name: 'Zara', count: 1, cover: null },
    ]);
    // `res` is `any` through the test harness's RouteHandler, so the chip is
    // annotated with the production brand shape (routes/feed.ts) — the supply
    // side must never carry a sales figure.
    expect(
      res.brands.every(
        (b: { name: string; count: number; cover: string | null; sales?: number }) =>
          b.sales === undefined,
      ),
    ).toBe(true);
  });
});
