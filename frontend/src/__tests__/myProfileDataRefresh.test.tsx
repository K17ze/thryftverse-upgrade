import React from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Owner-profile data refresh — propagation (§37.6) and count honesty.
 *
 * The owner screen's follow counts and co-own holdings used to load once per
 * mount into local state that no mutation invalidation could reach: a follow
 * or purchase made elsewhere never appeared without an app restart. They now
 * ride the focus-refetch pattern the file already used for looks/boards.
 * The owner tab counts used to read the first loaded page (24 looks for a
 * seller with 50); the looks count now comes from the profile aggregate the
 * publish flow and follow mutations already invalidate, and the boards count
 * withholds while unsettled per the locked boardsTabCount grammar.
 *
 * The focus harness runs the screen's focus effect once on mount — a mounted
 * screen is a focused screen — and exposes an explicit refocus trigger, so a
 * test can play "navigate away, come back" without a navigator behind it.
 */

const harness = vi.hoisted(() => ({
  userId: 'owner-1',
  fetchFollowCounts: vi.fn(),
  listCoOwnAssets: vi.fn(),
  fetchCoOwnHoldings: vi.fn(),
  fetchLooks: vi.fn(),
  fetchMyMoodboards: vi.fn(),
  fetchMyStorefront: vi.fn(),
  fetchMyProfile: vi.fn(),
  show: vi.fn(),
  aggregate: undefined as { stats: { publishedLookCount: number } } | undefined,
}));

const focus = vi.hoisted(() => ({
  refocus: null as null | (() => void),
}));

vi.mock('@react-navigation/native', () => ({
  useFocusEffect: (effect: () => void | (() => void)) => {
    const latest = React.useRef(effect);
    latest.current = effect;
    React.useEffect(() => {
      focus.refocus = () => {
        const cleanup = latest.current();
        if (typeof cleanup === 'function') cleanup();
      };
      const cleanup = latest.current();
      return () => {
        if (typeof cleanup === 'function') cleanup();
        focus.refocus = null;
      };
    }, []);
  },
}));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(
    (selector: (state: { fetchMyProfile: unknown }) => unknown) =>
      selector({ fetchMyProfile: harness.fetchMyProfile }),
    { getState: () => ({ fetchMyProfile: harness.fetchMyProfile }) },
  ),
}));

vi.mock('../services/profileApi', () => ({
  fetchFollowCounts: (...args: unknown[]) => harness.fetchFollowCounts(...args),
}));
vi.mock('../services/marketApi', () => ({
  listCoOwnAssets: (...args: unknown[]) => harness.listCoOwnAssets(...args),
  fetchCoOwnHoldings: (...args: unknown[]) => harness.fetchCoOwnHoldings(...args),
}));
vi.mock('../services/looksApi', () => ({
  fetchLooksFromApi: (...args: unknown[]) => harness.fetchLooks(...args),
}));
vi.mock('../services/moodboardApi', () => ({
  fetchMyMoodboardsPage: (...args: unknown[]) => harness.fetchMyMoodboards(...args),
}));
vi.mock('../services/storefrontApi', () => ({
  fetchMyStorefront: (...args: unknown[]) => harness.fetchMyStorefront(...args),
}));
vi.mock('../lib/apiClient', () => ({
  parseApiError: (err: unknown, fallback: string) => ({
    message: err instanceof Error ? err.message : fallback,
  }),
}));
vi.mock('../platform/product', () => ({
  useSellerTrust: () => ({ data: undefined }),
}));
vi.mock('../platform/server', () => {
  const reviewsQuery = { data: undefined, refetch: () => {}, isLoading: false, error: null };
  return {
    useSellerReviewsInfinite: () => reviewsQuery,
    usePublicProfileQuery: () => ({ aggregate: harness.aggregate }),
  };
});
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: harness.show }) }));
vi.mock('../i18n/useAppTranslation', () => {
  // Stable identity: the hook's loader callbacks depend on t(), and a fresh
  // function per render would re-fire the load effects forever.
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});

import { useMyProfileData } from '../hooks/myprofile/useMyProfileData';

let current!: ReturnType<typeof useMyProfileData>;
function Reader() {
  current = useMyProfileData(harness.userId);
  return null;
}

async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<Reader />);
  });
  return tree;
}

beforeEach(() => {
  vi.resetAllMocks();
  harness.aggregate = undefined;
  harness.fetchFollowCounts.mockResolvedValue({ followerCount: 0, followingCount: 0 });
  harness.listCoOwnAssets.mockResolvedValue([]);
  harness.fetchCoOwnHoldings.mockResolvedValue([]);
  harness.fetchLooks.mockResolvedValue({ items: [], nextCursor: null });
  harness.fetchMyMoodboards.mockResolvedValue({ items: [], nextOffset: null });
  harness.fetchMyStorefront.mockResolvedValue(null);
  // The hook's mount effect calls fetchMyProfile().catch(...) — an
  // implementation-less vi.fn() would hand it undefined and throw in-effect.
  harness.fetchMyProfile.mockResolvedValue({ id: harness.userId });
});

describe('owner follow counts — propagation on return (§37.6)', () => {
  it('refetch on focus: a follow made elsewhere lands on return without a restart', async () => {
    harness.fetchFollowCounts.mockResolvedValue({ followerCount: 12, followingCount: 3 });
    const tree = await mount();
    expect(current.followCountsStatus).toBe('loaded');
    expect(current.followCounts).toEqual({ followerCount: 12, followingCount: 3 });
    // Mount fires exactly one counts request — the owner-change trigger and
    // the focus trigger in the same tick collapse into one.
    const mountCalls = harness.fetchFollowCounts.mock.calls.length;
    expect(mountCalls).toBe(1);

    // Someone follows the owner elsewhere; the owner returns to the tab.
    harness.fetchFollowCounts.mockResolvedValue({ followerCount: 13, followingCount: 3 });
    await act(async () => { focus.refocus?.(); });
    expect(harness.fetchFollowCounts.mock.calls.length).toBe(mountCalls + 1);
    expect(current.followCounts).toEqual({ followerCount: 13, followingCount: 3 });
    expect(current.followCountsStatus).toBe('loaded');
    act(() => tree.unmount());
  });

  it('a failed counts fetch keeps the dash contract — status error, never a fabricated zero', async () => {
    harness.fetchFollowCounts.mockRejectedValue(new Error('network down'));
    const tree = await mount();
    // The M2 grammar: unknown renders the dash (the hero maps loading/error
    // to '—'); the hook never turns a failure into a factual zero.
    expect(current.followCountsStatus).toBe('error');
    expect(current.followCounts).toEqual({ followerCount: 0, followingCount: 0 });

    // A later focus retries; success restores the loaded grammar.
    harness.fetchFollowCounts.mockResolvedValue({ followerCount: 4, followingCount: 1 });
    await act(async () => { focus.refocus?.(); });
    expect(current.followCountsStatus).toBe('loaded');
    expect(current.followCounts).toEqual({ followerCount: 4, followingCount: 1 });
    act(() => tree.unmount());
  });

  it('a refetch failure after loaded counts flips to the dash, not stale-as-truth', async () => {
    harness.fetchFollowCounts.mockResolvedValue({ followerCount: 12, followingCount: 3 });
    const tree = await mount();
    expect(current.followCountsStatus).toBe('loaded');

    harness.fetchFollowCounts.mockRejectedValue(new Error('network down'));
    await act(async () => { focus.refocus?.(); });
    expect(current.followCountsStatus).toBe('error');
    act(() => tree.unmount());
  });
});

describe('owner co-own holdings — propagation on return', () => {
  const asset = {
    id: 'a1', title: 'Asset', imageUrl: '', totalUnits: 10, availableUnits: 4,
    unitPriceGbp: 100, unitPriceStable: '100', settlementMode: 'fixed', issuerId: 'i1',
    marketMovePct24h: 1, holders: 3, volume24hGbp: 50, isOpen: true,
  };

  it('refetch on focus: a purchase made elsewhere lands on return', async () => {
    harness.listCoOwnAssets.mockResolvedValue([asset]);
    harness.fetchCoOwnHoldings.mockResolvedValue([
      { assetId: 'a1', unitsOwned: 2, avgEntryPriceGbp: 90, realizedPnlGbp: 5 },
    ]);
    const tree = await mount();
    expect(current.coOwnHoldings).toHaveLength(1);
    expect(current.coOwnHoldings[0].yourUnits).toBe(2);
    const mountCalls = harness.listCoOwnAssets.mock.calls.length;

    harness.fetchCoOwnHoldings.mockResolvedValue([
      { assetId: 'a1', unitsOwned: 3, avgEntryPriceGbp: 95, realizedPnlGbp: 8 },
    ]);
    await act(async () => { focus.refocus?.(); });
    expect(harness.listCoOwnAssets.mock.calls.length).toBe(mountCalls + 1);
    expect(current.coOwnHoldings[0].yourUnits).toBe(3);
    act(() => tree.unmount());
  });

  it('a failed holdings load toasts the failure instead of passing as an empty portfolio', async () => {
    harness.listCoOwnAssets.mockRejectedValue(new Error('market down'));
    const tree = await mount();
    expect(harness.show).toHaveBeenCalled();
    act(() => tree.unmount());
  });
});

describe('owner tab counts — the server total, never the loaded page', () => {
  it('the published-look total rides the profile aggregate', async () => {
    harness.aggregate = { stats: { publishedLookCount: 50 } };
    const tree = await mount();
    expect(current.publishedLookCount).toBe(50);
    act(() => tree.unmount());
  });

  it('an unsettled aggregate withholds the count — null, not a partial number', async () => {
    harness.aggregate = undefined;
    const tree = await mount();
    expect(current.publishedLookCount).toBeNull();
    act(() => tree.unmount());
  });

  it('the owner screen wires the honest counts — no loaded-page badge', () => {
    const src = readFileSync(fileURLToPath(new URL('../screens/MyProfileScreen.tsx', import.meta.url)), 'utf8');
    // Pre-repair: count: myLooks.length / boardItems.length — a first page of
    // 24 rendered as the total for a seller with 50 looks.
    expect(src).not.toMatch(/count: myLooks\.length/);
    expect(src).not.toMatch(/count: boardItems\.length/);
    expect(src).toMatch(/publishedLookCount/);
    expect(src).toMatch(/boardsTabCount\(/);
  });
});