import { describe, expect, it } from 'vitest';
import { buildUserListingQuery, userListingQuerySchema } from '../lib/userListingQuery.js';

const row = { id: 'listing-b', price_gbp: '19.99', created_at: '2026-10-19T11:00:00.000Z' };
const input = (values: Record<string, unknown> = {}) => userListingQuerySchema.parse(values);

describe('seller inventory query and cursor contract', () => {
  it('retains public visibility even when explicitly requesting private inventory', () => {
    const plan = buildUserListingQuery('seller-a', false, input({ status: 'draft', q: "x%' OR true --_\\" }));
    expect(plan.conditions).toContain("l.status IN ('active', 'reserved', 'sold')");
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
