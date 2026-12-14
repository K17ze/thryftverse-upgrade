/**
 * Served-impression truthfulness (T8/R15).
 *
 * `recordPromotionImpressions` documents its contract as "served into a
 * response payload" — but the /search/listings route logged an impression
 * for EVERY promotion candidate even when `blendPromotedIntoResults`
 * dropped them all (organic page shorter than the slot rate). A 1–5-item
 * page could record sponsored impressions while returning no ad at all.
 *
 * The blend now exposes the served set
 * (`blendPromotedIntoResultsWithServed(...).served`) and the route records
 * impressions for exactly that set. These tests pin the behaviour at both
 * layers:
 *   - blend: served = emitted units only; short/empty pages serve none
 *   - route: 0–5-organic pages record zero impression rows; a page that
 *     reaches a slot boundary records exactly the units it carried
 */

import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import {
  blendPromotedIntoResultsWithServed,
  blendPromotedIntoResults,
} from '../lib/promotionServing.js';
import { registerSearchExtendedRoutes } from './searchExtended.js';
import { createMockRedis } from '../lib/searchCache.js';

// ── Blend-level served set ────────────────────────────────────────────────

describe('blendPromotedIntoResultsWithServed', () => {
  it('serves nothing on a zero-organic or sub-slot page', () => {
    const promoted = [{ id: 'p1' }, { id: 'p2' }];

    const empty = blendPromotedIntoResultsWithServed([], promoted, 6);
    expect(empty.items).toEqual([]);
    expect(empty.served).toEqual([]);

    const five = Array.from({ length: 5 }, (_, i) => ({ id: `o${i + 1}` }));
    const short = blendPromotedIntoResultsWithServed(five, promoted, 6);
    expect(short.items.map((i) => i.id)).toEqual(five.map((i) => i.id));
    expect(short.served).toEqual([]);
  });

  it('reports exactly the emitted units once a slot boundary is reached', () => {
    const organic = Array.from({ length: 7 }, (_, i) => ({ id: `o${i + 1}` }));
    const promoted = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }];
    const { items, served } = blendPromotedIntoResultsWithServed(organic, promoted, 6);

    // One slot fires after the 6th organic; the remaining candidates trail
    // — all three were emitted, so all three are served.
    expect(served.map((u) => u.id)).toEqual(['p1', 'p2', 'p3']);
    expect(items).toHaveLength(10);
    for (const unit of served) {
      expect((unit as { promoted?: boolean }).promoted).toBe(true);
      expect((unit as { disclosure?: string }).disclosure).toBe('Sponsored');
    }
    // Served units are the objects actually in the response.
    const emittedIds = new Set(
      items
        .filter((i) => (i as { promoted?: boolean }).promoted)
        .map((i) => i.id),
    );
    expect(new Set(served.map((u) => u.id))).toEqual(emittedIds);
  });

  it('keeps blendPromotedIntoResults backward-compatible (items only)', () => {
    const organic = Array.from({ length: 12 }, (_, i) => ({ id: `o${i + 1}` }));
    const promoted = [{ id: 'p1' }];
    const compat = blendPromotedIntoResults(organic, promoted, 6);
    const detailed = blendPromotedIntoResultsWithServed(organic, promoted, 6);
    expect(compat).toEqual(detailed.items);
  });
});

// ── Route-level: /search/listings impression recording ────────────────────

const organicRow = (n: number) => ({
  id: `lst_org_${n}`,
  seller_id: 'usr_1',
  title: `Organic jacket ${n}`,
  description: 'Waxed cotton, honest wear.',
  price_gbp: '45.00',
  image_url: null,
  created_at: '2026-01-10T00:00:00.000Z',
  rank_score: '0.12',
  seller_username: 'sellerone',
  brand: 'Barbour',
  size: 'M',
  condition: 'good',
  category: 'men',
});

const promotedRow = (n: number) => ({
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
  created_at: '2026-01-11T00:00:00.000Z',
});

const isFtsQuery = (text: string) => text.includes('l.search_vector @@');
const isCountQuery = (text: string) => text.includes('COUNT(DISTINCT l.id)');
const isMediaQuery = (text: string) =>
  text.includes('FROM listing_images') || text.includes('FROM media_derivatives');
const isPromotedServingQuery = (text: string) =>
  text.includes('FROM listing_promotions p') && text.includes('spend_day = CURRENT_DATE');
const isSellerStandingQuery = (text: string) =>
  text.includes('FROM listings l') && text.includes('INNER JOIN users u') && text.includes('ANY($1::text[])');
const isImpressionInsert = (text: string) =>
  text.includes('INSERT INTO promotion_impressions');

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function fakeDb(organicCount: number, promotedCount: number) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      if (isFtsQuery(text) && isCountQuery(text)) {
        return { rows: [{ total: organicCount }], rowCount: 1 } as unknown as QueryResult<T>;
      }
      if (isFtsQuery(text)) {
        const rows = Array.from({ length: organicCount }, (_, i) => organicRow(i + 1));
        return { rows, rowCount: rows.length } as unknown as QueryResult<T>;
      }
      if (isMediaQuery(text)) return empty<T>();
      if (isPromotedServingQuery(text)) {
        const rows = Array.from({ length: promotedCount }, (_, i) => promotedRow(i + 1));
        return { rows, rowCount: rows.length } as unknown as QueryResult<T>;
      }
      if (isSellerStandingQuery(text)) {
        // The blend's batched reputation read (resolveListingSellerStandings):
        // one row per requested listing id carrying the published-review
        // aggregate the sponsored card states. Without these rows the blend
        // fails closed per unit — a sponsored card may not be served while
        // its standing is unreadable — and the response degrades to
        // organic-only, which would pin the wrong contract.
        const ids = Array.isArray(params?.[0]) ? (params[0] as string[]) : [];
        const rows = ids.map((id) => ({
          listing_id: id,
          seller_id: 'usr_ad',
          seller_username: 'sponsored_seller',
          avg_rating: '4.80',
          review_count: '120',
        }));
        return { rows, rowCount: rows.length } as unknown as QueryResult<T>;
      }
      return empty<T>();
    },
  };
  return db;
}

async function buildApp(db: ReturnType<typeof fakeDb>) {
  const app = Fastify();
  registerSearchExtendedRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    redis: createMockRedis(),
  });
  await app.ready();
  return app;
}

describe('GET /search/listings served-impression recording', () => {
  it('records zero impressions when every promoted candidate is dropped (3-organic page)', async () => {
    const db = fakeDb(3, 2);
    const app = await buildApp(db);
    try {
      const res = await app.inject({ method: 'GET', url: '/search/listings?q=jacket' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { items: Array<{ promoted?: boolean }> };

      // The page carried no ad at all — the sponsored-share cap dropped
      // every candidate because the organic page never reached a slot.
      expect(body.items).toHaveLength(3);
      expect(body.items.some((i) => i.promoted)).toBe(false);

      expect(
        db.calls.filter((c) => isImpressionInsert(c.text)),
        'no impression may be recorded for units never emitted',
      ).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('records exactly the served placements once a slot boundary is reached', async () => {
    const db = fakeDb(8, 2);
    const app = await buildApp(db);
    try {
      const res = await app.inject({ method: 'GET', url: '/search/listings?q=jacket' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { items: Array<{ promoted?: boolean }> };

      // 8 organics reach the slot-6 boundary: one slotted unit + one
      // trailing unit — the response carried both.
      expect(body.items).toHaveLength(10);
      expect(body.items.filter((i) => i.promoted)).toHaveLength(2);

      const inserts = db.calls.filter((c) => isImpressionInsert(c.text));
      expect(inserts).toHaveLength(1);
      // Two placements × (promotion_id, listing_id, viewer_id, surface).
      expect(inserts[0]!.params).toEqual([
        'prm_1',
        'lst_ad_1',
        null,
        'search',
        'prm_2',
        'lst_ad_2',
        null,
        'search',
      ]);
      expect(inserts[0]!.text).toContain("'impression'");
    } finally {
      await app.close();
    }
  });
});
