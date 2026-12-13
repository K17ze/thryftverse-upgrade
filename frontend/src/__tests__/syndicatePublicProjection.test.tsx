import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../lib/apiClient';
import { fetchSyndicateById, listSyndicates, type Syndicate } from '../services/marketApi';
import {
  isMemberCapReached,
  memberByUserId,
  pooledGbp,
} from '../components/coown/syndicate/syndicateDomain';
import { SyndicateRow } from '../components/coown/syndicate/SyndicateRow';
import { MemberList } from '../components/coown/syndicate/MemberList';
import type { MarketCoOwnAsset } from '../services/marketApi';

// ── Members privacy projection (backend/api/src/routes/coOwnSyndicates.ts) ──
// Public reads omit members[] for viewers who are neither organizer nor
// member and emit pool-level aggregates instead. These tests pin the client
// side of that contract: discovery surfaces render memberCount /
// totalContributionsGbp and never a fabricated "0 members" claim from an
// omitted roster; member-detail surfaces keep listing the roster and
// degrade honestly when it is withheld.

vi.mock('../lib/apiClient', async (load) => ({
  ...await load<typeof import('../lib/apiClient')>(),
  fetchJson: vi.fn(),
}));
vi.mock('react-native', async () => ({
  ...(await import('./reactNativeTestSurface')),
  Keyboard: { dismiss: vi.fn() },
}));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../i18n/useAppTranslation', () => ({
  // Echo the resolved key + params so assertions pin the DATA the surface
  // fed the copy, not the translation table.
  useAppTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params
        ? `${key} ${Object.entries(params).map(([k, v]) => `${k}=${String(v)}`).join(' ')}`
        : key,
  }),
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../utils/media', () => ({ getCategoryFocalPoint: () => 'center' }));
vi.mock('../utils/readerLocale', () => ({ readerLocale: () => 'en-GB' }));

const request = vi.mocked(fetchJson);
afterEach(() => request.mockReset());

// ── Wire fixtures ───────────────────────────────────────────────────────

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

/** Pre-projection backend: full roster, no aggregate keys at all. */
const legacyWireSyndicate = () => {
  const wire = fullWireSyndicate() as Record<string, unknown>;
  delete wire.memberCount;
  delete wire.totalContributionsGbp;
  return wire;
};

const asset = {
  id: 'co1',
  title: 'Birkin 30',
  unitPriceGbp: 142.5,
  imageUrl: null,
  category: 'bags',
} as unknown as MarketCoOwnAsset;

const formatGbp = (value: number) => `£${value}`;

const allText = (tree: TestRenderer.ReactTestRenderer): string =>
  tree.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((node) => node.children.filter((child): child is string => typeof child === 'string'))
    .join(' ');

// ── Service boundary ────────────────────────────────────────────────────

describe('syndicate wire projection at the service boundary', () => {
  it('keeps a withheld roster omitted instead of defaulting it to an empty array', async () => {
    request.mockResolvedValueOnce({ ok: true, items: [publicWireSyndicate()], nextCursor: null });
    const page = await listSyndicates();
    const [pool] = page.items;
    // The contract parser defaults an omitted members[] to [] — the boundary
    // must restore the omission, or discovery would read "0 members" off it.
    expect(pool.members).toBeUndefined();
    expect(pool.memberCount).toBe(7);
    expect(pool.totalContributionsGbp).toBe(4350);
  });

  it('carries the full roster through for organizer/member viewers', async () => {
    request.mockResolvedValueOnce({ ok: true, syndicate: fullWireSyndicate() });
    const pool = await fetchSyndicateById('syn-1');
    expect(pool.members).toHaveLength(3);
    expect(pool.memberCount).toBe(7);
    expect(pool.totalContributionsGbp).toBe(4350);
  });

  it('derives aggregates from real member rows on pre-aggregate backends — never fabricates one', async () => {
    request.mockResolvedValueOnce({ ok: true, items: [legacyWireSyndicate()], nextCursor: null });
    const [pool] = (await listSyndicates()).items;
    expect(pool.memberCount).toBe(3);
    expect(pool.totalContributionsGbp).toBe(3600);
    expect(pool.members).toHaveLength(3);
  });
});

// ── Pool math (discovery surfaces read these) ───────────────────────────

describe('syndicateDomain under the public projection', () => {
  const publicPool = {
    ...publicWireSyndicate(),
    members: undefined,
    executions: [],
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

// ── Rendered discovery surface ──────────────────────────────────────────

describe('SyndicateRow on a public projection', () => {
  it('renders the aggregate member count and pooled total — never a 0-member claim', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <SyndicateRow
          syndicate={publicWireSyndicate() as Syndicate}
          asset={asset}
          viewerId={null}
          formatGbp={formatGbp}
          onPress={() => undefined}
        />,
      );
    });
    const text = allText(tree);
    expect(text).toContain('count=7');
    expect(text).not.toContain('count=0');
    expect(text).toContain('pooled=£4350');
    tree.unmount();
  });

  it('lists the roster for a member viewer and degrades honestly when it is withheld', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <MemberList
          syndicate={fullWireSyndicate() as Syndicate}
          asset={{ unitPriceGbp: 142.5 } as MarketCoOwnAsset}
          viewerId="u2"
          formatGbp={formatGbp}
        />,
      );
    });
    expect(allText(tree)).toContain('£1200');
    tree.unmount();

    act(() => {
      tree = TestRenderer.create(
        <MemberList
          syndicate={publicWireSyndicate() as Syndicate}
          asset={{ unitPriceGbp: 142.5 } as MarketCoOwnAsset}
          viewerId={null}
          formatGbp={formatGbp}
        />,
      );
    });
    // Withheld roster: no rows, and not the false "No members yet" claim —
    // the section label already carries the truthful memberCount.
    const withheldText = allText(tree);
    expect(withheldText).toBe('');
    expect(withheldText).not.toContain('pools.members.empty');
    tree.unmount();
  });
});