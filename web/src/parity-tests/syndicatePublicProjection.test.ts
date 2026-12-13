import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Members privacy projection (backend/api/src/routes/coOwnSyndicates.ts) ──
// Public reads omit members[] for viewers who are neither organizer nor
// member and emit pool-level aggregates instead. These tests pin the web
// side of that contract: the service boundary keeps a withheld roster
// omitted (never defaulted to a fabricated empty one), mapSyndicate carries
// the aggregates, and the pool math reads them on public surfaces while
// member-detail helpers degrade honestly when the roster is absent.

import {
  fetchSyndicates,
  fetchSyndicate,
} from '@/lib/api/services/syndicates';
import {
  isMemberCapReached,
  memberByUserId,
  pooledGbp,
} from '@/lib/contracts/syndicate';
import type { Syndicate } from '@/lib/contracts/syndicate';
import { SYNDICATES } from '@/lib/data/fixtures-syndicate';

const memberRow = (userId: string, contributionGbp: number) => ({
  id: `m-${userId}`,
  userId,
  username: userId,
  displayName: null,
  avatar: null,
  role: 'member' as const,
  contributionGbp,
  joinedAt: '2026-09-14T11:20:00Z',
});

/** The public projection: aggregates present, members[] OMITTED entirely. */
const publicWireSyndicate = () => ({
  id: 'syn-1',
  name: 'Birkin Circle',
  assetId: 'co1',
  organizerId: 'u1',
  organizerUsername: 'marie',
  memberCap: 8,
  unitsTarget: 40,
  minContributionGbp: 100,
  maxContributionGbp: 1500,
  termsNote: null,
  status: 'open',
  executions: [],
  createdAt: '2026-09-14T11:05:00Z',
  memberCount: 7,
  totalContributionsGbp: 4350,
});

/** The organizer/member projection: full roster alongside the aggregates. */
const fullWireSyndicate = () => ({
  ...publicWireSyndicate(),
  members: [memberRow('u1', 1500), memberRow('u2', 1200), memberRow('u3', 900)],
});

beforeEach(() => {
  process.env.NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:4000';
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NEXT_PUBLIC_API_BASE_URL;
});

describe('syndicate wire projection at the web service boundary', () => {
  it('keeps a withheld roster omitted instead of defaulting it to an empty array', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json({ ok: true, items: [publicWireSyndicate()], nextCursor: null }),
    ));
    const [pool] = (await fetchSyndicates()).items;
    // The contract parser defaults an omitted members[] to [] — the boundary
    // must restore the omission, or discovery would read "0 members" off it.
    expect(pool.members).toBeUndefined();
    expect(pool.memberCount).toBe(7);
    expect(pool.totalContributionsGbp).toBe(4350);
  });

  it('carries the full roster through for organizer/member viewers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json({ ok: true, syndicate: fullWireSyndicate() }),
    ));
    const pool = await fetchSyndicate('syn-1');
    expect(pool?.members).toHaveLength(3);
    expect(pool?.memberCount).toBe(7);
    expect(pool?.totalContributionsGbp).toBe(4350);
  });

  it('derives aggregates from real member rows on pre-aggregate backends', async () => {
    const legacy = fullWireSyndicate() as Record<string, unknown>;
    delete legacy.memberCount;
    delete legacy.totalContributionsGbp;
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json({ ok: true, items: [legacy], nextCursor: null }),
    ));
    const [pool] = (await fetchSyndicates()).items;
    expect(pool.memberCount).toBe(3);
    expect(pool.totalContributionsGbp).toBe(3600);
    expect(pool.members).toHaveLength(3);
  });
});

describe('pool math under the public projection', () => {
  const publicPool = {
    ...publicWireSyndicate(),
    members: undefined,
  } as Syndicate;

  it('pools from the aggregate when the roster is withheld', () => {
    expect(pooledGbp(publicPool)).toBe(4350);
  });

  it('caps joining from the aggregate count, not a missing roster', () => {
    expect(isMemberCapReached({ ...publicPool, memberCount: 8 })).toBe(true);
    expect(isMemberCapReached(publicPool)).toBe(false);
  });

  it('finds no member row in a withheld roster — none is synthesized', () => {
    expect(memberByUserId(publicPool, 'u2')).toBeUndefined();
  });
});

describe('fixture pools', () => {
  it('carry aggregates derived from their rosters', () => {
    for (const pool of SYNDICATES) {
      expect(pool.memberCount).toBe(pool.members?.length);
      expect(pool.totalContributionsGbp).toBeCloseTo(
        (pool.members ?? []).reduce((sum, m) => sum + m.contributionGbp, 0),
        2,
      );
    }
  });
});