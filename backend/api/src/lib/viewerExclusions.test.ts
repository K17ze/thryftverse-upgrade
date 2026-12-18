import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';

import {
  hashViewerExclusionSet,
  resolveViewerExcludedListingIds,
} from './viewerExclusions.js';

/**
 * Viewer hard exclusion — resolver semantics (lib/viewerExclusions.ts).
 *
 * The scripted pool answers the two exclusion reads by SQL shape; the
 * SQL-side action filter (`action IN ('not_interested', 'report_content')`)
 * and the latest-mutation window are the DB's job, so the rows below are
 * fed as the DB would return them post-filter. The JS composition under
 * test is the S21-03 reversal the personalised feed serve already honors —
 * search must not invent a second, weaker dialect.
 */

type InteractionRow = { listing_id: string; action: string; created_at: string };
type MutationRow = { target_id: string; direction: string; created_at: string };

function scriptedPool(options: {
  interactions?: InteractionRow[];
  mutations?: MutationRow[];
}): { pool: Pool; queries: string[] } {
  const queries: string[] = [];
  const pool = {
    async query(text: string) {
      queries.push(text);
      if (text.includes('FROM interactions')) {
        const rows = options.interactions ?? [];
        return { rows, rowCount: rows.length };
      }
      if (text.includes('FROM user_intent_mutations')) {
        const rows = options.mutations ?? [];
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  return { pool, queries };
}

const T = (secondsAgo: number) =>
  new Date(Date.now() - secondsAgo * 1000).toISOString();

describe('resolveViewerExcludedListingIds', () => {
  it('excludes a listing the viewer marked not_interested', async () => {
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_1', action: 'not_interested', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual(['lst_1']);
  });

  it('excludes a reported listing unconditionally', async () => {
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_9', action: 'report_content', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual(['lst_9']);
  });

  it('never excludes on show_fewer — dampening lives in ranking, not the predicate', async () => {
    const { pool, queries } = scriptedPool({
      // Fed through even though the SQL filters it out: the JS guard is the
      // backstop, the SQL filter is the primary lock.
      interactions: [{ listing_id: 'lst_1', action: 'show_fewer', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual([]);
    const interactionQuery = queries.find((q) => q.includes('FROM interactions')) ?? '';
    expect(interactionQuery).not.toContain('show_fewer');
  });

  it('binds a ledger item exclude with no interaction row behind it', async () => {
    const { pool } = scriptedPool({
      mutations: [{ target_id: 'lst_5', direction: 'exclude', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual(['lst_5']);
  });

  it('a later ledger restore reverses the hide (S21-03)', async () => {
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_1', action: 'not_interested', created_at: T(120) }],
      mutations: [{ target_id: 'lst_1', direction: 'usual', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual([]);
  });

  it('a hide newer than the restore still binds', async () => {
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_1', action: 'not_interested', created_at: T(60) }],
      mutations: [{ target_id: 'lst_1', direction: 'usual', created_at: T(120) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual(['lst_1']);
  });

  it('a tied timestamp resolves to the reversal (in-flight hide vs undo)', async () => {
    const same = T(60);
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_1', action: 'not_interested', created_at: same }],
      mutations: [{ target_id: 'lst_1', direction: 'usual', created_at: same }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual([]);
  });

  it('a less/more directive never lifts a hide — ranking adjustments, not restores', async () => {
    const { pool } = scriptedPool({
      interactions: [{ listing_id: 'lst_1', action: 'not_interested', created_at: T(120) }],
      mutations: [{ target_id: 'lst_1', direction: 'less', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual(['lst_1']);
  });

  it('returns a sorted, deduplicated set — the stable form the cache hash rides', async () => {
    const { pool } = scriptedPool({
      interactions: [
        { listing_id: 'lst_b', action: 'not_interested', created_at: T(60) },
        { listing_id: 'lst_a', action: 'report_content', created_at: T(30) },
        { listing_id: 'lst_b', action: 'not_interested', created_at: T(10) },
      ],
      mutations: [{ target_id: 'lst_c', direction: 'remove', created_at: T(60) }],
    });
    expect(await resolveViewerExcludedListingIds(pool, 'usr_1')).toEqual([
      'lst_a', 'lst_b', 'lst_c',
    ]);
  });
});

describe('hashViewerExclusionSet', () => {
  it('is order-independent — the resolved set, not its arrival order, is the identity', () => {
    expect(hashViewerExclusionSet(['lst_b', 'lst_a'])).toBe(
      hashViewerExclusionSet(['lst_a', 'lst_b']),
    );
  });

  it('is set-sensitive — a different exclusion set is a different cache identity', () => {
    expect(hashViewerExclusionSet(['lst_a'])).not.toBe(
      hashViewerExclusionSet(['lst_a', 'lst_b']),
    );
    expect(hashViewerExclusionSet(['lst_a'])).not.toBe(
      hashViewerExclusionSet(['lst_b']),
    );
  });

  it('is stable across calls for the same set', () => {
    const first = hashViewerExclusionSet(['lst_a', 'lst_b']);
    expect(hashViewerExclusionSet(['lst_b', 'lst_a'])).toBe(first);
  });
});