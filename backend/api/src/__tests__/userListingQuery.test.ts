import { describe, expect, it } from 'vitest';
import { buildUserListingQuery, userListingQuerySchema } from '../lib/userListingQuery.js';

const row = { id: 'listing-b', price_gbp: '19.99', created_at: '2026-10-19T11:00:00.000Z' };
const updatedRow = { ...row, updated_at: '2026-10-20T09:30:00.000Z' };
const likedRow = { ...row, like_count: 7 };
const auctionRow = { ...row, auction_ends_at: '2026-11-01T18:00:00.000Z' };
const input = (values: Record<string, unknown> = {}) => userListingQuerySchema.parse(values);

describe('seller inventory query and cursor contract', () => {
  it('retains public visibility even when explicitly requesting private inventory', () => {
    const plan = buildUserListingQuery('seller-a', false, input({ status: 'draft', q: "x%' OR true --_\\" }));
    // The buyer-visible leg is the shared one — identical to the public catalogue's — so a
    // visitor asking for a private bucket is answered with nothing rather than with the row.
    expect(plan.conditions).toContain("l.status IN ('active', 'sold')");
    expect(plan.conditions.join(' ')).not.toContain('OR true');
    expect(plan.args).toEqual(['seller-a', 'draft', "%x\\%' OR true --\\_\\\\%"]);
  });

  it('keeps drafts available to their owner without broadening seller scope', () => {
    const plan = buildUserListingQuery('seller-a', true, input({ status: 'draft' }));
    expect(plan.conditions).toEqual(['l.seller_id = $1', 'l.status = $2']);
    expect(plan.args).toEqual(['seller-a', 'draft']);
  });

  it.each(['price_asc', 'price_desc', 'newest'] as const)('round-trips the %s keyset and exact decimal price', sort => {
    const first = buildUserListingQuery('seller-a', false, input({ sort, q: 'silk' }));
    const second = buildUserListingQuery('seller-a', false, input({ sort, q: 'silk', cursor: first.nextCursor(row) }));
    expect(second.orderBy).toBe(first.orderBy);
    expect(second.args.slice(-2)).toEqual([sort === 'newest' ? row.created_at : '19.99', 'listing-b']);
    expect(second.conditions.at(-1)).toContain(sort === 'price_asc' ? ' > ' : ' < ');
    expect(second.conditions.at(-1)).toContain('$3');
  });

  it.each(['newest', 'oldest', 'recently_updated'] as const)('round-trips the %s keyset on the timestamp it orders by', sort => {
    const first = buildUserListingQuery('seller-a', true, input({ sort, status: 'active' }));
    const second = buildUserListingQuery('seller-a', true, input({ sort, status: 'active', cursor: first.nextCursor(updatedRow) }));
    expect(second.orderBy).toBe(first.orderBy);
    // 'Recently updated' paginates on the same COALESCE the ORDER BY ranks by,
    // so a row written before updated_at existed still has a position.
    const expected = sort === 'recently_updated' ? updatedRow.updated_at : updatedRow.created_at;
    expect(second.args.slice(-2)).toEqual([expected, 'listing-b']);
    expect(second.conditions.at(-1)).toContain(sort === 'oldest' ? ' > ' : ' < ');
  });

  it('paginates a wishlist-ranked page on the count it ordered by', () => {
    const first = buildUserListingQuery('seller-a', true, input({ sort: 'most_liked', status: 'active' }));
    expect(first.orderBy).toContain('COALESCE(li.like_count, 0) DESC');
    const second = buildUserListingQuery('seller-a', true, input({ sort: 'most_liked', status: 'active', cursor: first.nextCursor(likedRow) }));
    expect(second.orderBy).toBe(first.orderBy);
    expect(second.args.slice(-2)).toEqual([7, 'listing-b']);
    expect(second.conditions.at(-1)).toContain('(COALESCE(li.like_count, 0), l.id) <');
  });

  it('treats a zero wishlist count as a position, not as a missing value', () => {
    const cursor = buildUserListingQuery('seller-a', true, input({ sort: 'most_liked', status: 'active' }))
      .nextCursor({ ...likedRow, like_count: 0 });
    const next = buildUserListingQuery('seller-a', true, input({ sort: 'most_liked', status: 'active', cursor }));
    expect(next.args.slice(-2)).toEqual([0, 'listing-b']);
  });

  it('paginates an auction-dated page, and then its no-auction tail', () => {
    const first = buildUserListingQuery('seller-a', true, input({ sort: 'ending_soon', status: 'active' }));
    expect(first.orderBy).toContain('a.ends_at ASC NULLS LAST, l.created_at DESC, l.id DESC');
    const second = buildUserListingQuery('seller-a', true, input({ sort: 'ending_soon', status: 'active', cursor: first.nextCursor(auctionRow) }));
    // A live-auction cursor carries the auction end *and* the recency position its ORDER BY
    // breaks ties on, or the next page skips the rows sharing that end time.
    expect(second.args.slice(-3)).toEqual([auctionRow.auction_ends_at, row.created_at, 'listing-b']);
    // A row with no live auction sits in the tail, which is ordered by recency: its cursor
    // carries no auction date but does carry that recency, so the tail continues inside itself.
    const tail = buildUserListingQuery('seller-a', true, input({ sort: 'ending_soon', status: 'active', cursor: first.nextCursor(row) }));
    expect(tail.conditions.at(-1)).toContain('a.ends_at IS NULL AND (l.created_at, l.id) <');
    expect(tail.args.slice(-2)).toEqual([row.created_at, 'listing-b']);
  });

  it('names only spellings the column can hold, leaving the legacy alias out of SQL', () => {
    const plan = buildUserListingQuery('seller-a', true, input({ status: 'sold' }));
    expect(plan.conditions[1]).toBe('l.status = $2');
    expect(plan.args).toEqual(['seller-a', 'sold']);
    // `reserved` resolves to Sold in a payload that still claims it, but no migration has ever
    // admitted it to listings.status. Naming it here would filter on a row the schema forbids.
    expect(plan.conditions.join(' ')).not.toContain('reserved');
  });

  it.each(['scheduled', 'risk_pending'] as const)('lets a seller ask the server for their own %s bucket', status => {
    const plan = buildUserListingQuery('seller-a', true, input({ status }));
    expect(plan.conditions).toEqual(['l.seller_id = $1', 'l.status = $2']);
    expect(plan.args).toEqual(['seller-a', status]);
    // …and a visitor still cannot reach it.
    expect(buildUserListingQuery('seller-a', false, input({ status })).conditions)
      .toContain("l.status IN ('active', 'sold')");
  });

  it('refuses reuse across seller, visibility, status, search, or sort', () => {
    const first = input({ status: 'active', q: 'silk', sort: 'price_asc' });
    const cursor = buildUserListingQuery('seller-a', false, first).nextCursor(row);
    for (const [seller, owner, values] of [
      ['seller-b', false, first], ['seller-a', true, first],
      ['seller-a', false, { ...first, status: 'sold' }],
      ['seller-a', false, { ...first, q: 'cotton' }],
      ['seller-a', false, { ...first, sort: 'price_desc' }],
    ] as const) {
      expect(() => buildUserListingQuery(seller, owner, input({ ...values, cursor }))).toThrow();
    }
  });

  it('accepts the previous newest cursor without accepting it for price or search', () => {
    const cursor = Buffer.from(JSON.stringify({ ts: row.created_at, id: row.id })).toString('base64url');
    expect(buildUserListingQuery('seller-a', false, input({ cursor })).args.slice(-2)).toEqual([row.created_at, row.id]);
    expect(() => buildUserListingQuery('seller-a', false, input({ cursor, sort: 'price_asc' }))).toThrow();
    expect(() => buildUserListingQuery('seller-a', false, input({ cursor, q: 'silk' }))).toThrow();
  });

  it.each(['invalid', Buffer.from('{"id":"x","ts":"bad-date"}').toString('base64url')])('rejects malformed cursors rather than looping the first page', cursor => {
    expect(() => buildUserListingQuery('seller-a', false, input({ cursor }))).toThrow();
  });
});
