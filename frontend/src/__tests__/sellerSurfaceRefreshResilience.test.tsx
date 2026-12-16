/**
 * Regression tests for the background-refresh defect class across the
 * seller/wallet family — the surfaces the wallet wave (4cb4ad5b, 283ccb3c)
 * did not reach yet.
 *
 * The class: one channel for every failure. A failed background refetch —
 * focus return, pull-to-refresh, resync — either swapped populated content
 * for the full-screen error state (SellerVerificationScreen,
 * AssetLeaderboardScreen: the catch set `error`/`isError` with no
 * retained-data qualifier), or failed silently over it, or toasted over
 * data the reader could still see (AssetLeaderboardScreen, SyndicateHub-
 * Screen, usePortfolioData).
 *
 * Post-fix, following useWalletData's error-channel split:
 *
 *  - a refresh is silent — no `isLoading` flip, so retained content never
 *    flashes the skeleton;
 *  - a failed refresh with last-good data on screen keeps that data and
 *    surfaces the failure on the inline notice channel — no toast, no
 *    full-screen error;
 *  - the full-screen error and the toast are reserved for the LOAD channel:
 *    a read that never succeeded, so nothing is on screen to keep;
 *  - the has-loaded ledger resets on every non-silent load, so a fresh
 *    identity's or period's failed first read is a load failure, never a
 *    refresh failure over the previous selection's data.
 *
 * The two full-class screens are pinned at the render level. The milder
 * variants (analytics, inventory, auction centre, syndicate hub, portfolio)
 * are pinned as source contracts in the established audit dialect, plus the
 * portfolio toast-suppression in partialStateRecovery.test.tsx and the
 * syndicate-hub toast behaviour in coownHubInteraction.test.tsx.
 *
 * These tests FAIL on the pre-fix screens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// ── Service mocks ──
const demandsMock = vi.hoisted(() => vi.fn());
const leaderboardPageMock = vi.hoisted(() => vi.fn());
vi.mock('../services/marketApi', () => ({
  fetchSellerVerificationDemands: demandsMock,
  listCoOwnAssetsPage: leaderboardPageMock,
}));

// apiClient pulls expo constants / secure-store / network at module scope;
// the channel contract only needs parseApiError's message passthrough.
const parseApiErrorMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({ parseApiError: parseApiErrorMock }));

// ── Store, toast, connectivity, price — mutable bags the tests edit ──
const storeState = vi.hoisted(() => ({
  currentUser: { id: 'u1' } as { id: string } | null,
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

const toastShowMock = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: toastShowMock }),
}));

const connectivity = vi.hoisted(() => ({ isOffline: false }));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: connectivity.isOffline }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}`, currencyCode: 'GBP' }),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

// Key-passthrough i18n: the tests pin WHICH key each channel renders, not the
// sentence's wording (the catalogues are pinned by the copy tests).
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

// ── Component stubs — the tests assert this wave's channel contract, not
// these components' internals (SyncRetryBanner has its own suite). ──
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ header, children }: { header?: React.ReactNode; children?: React.ReactNode }) => (
    <>{header}{children}</>
  ),
  FlagshipHeader: ({ title }: { title?: React.ReactNode }) => <>{title}</>,
  FlagshipState: (props: Record<string, unknown>) => (
    React.createElement('ScreenState', {
      variant: props.variant,
      title: props.title,
      subtitle: props.subtitle,
      actionLabel: props.actionLabel,
      onAction: props.onAction,
    })
  ),
}));

vi.mock('../components/coown', () => ({
  CoOwnStateCanvas: (props: Record<string, unknown>) => (
    React.createElement('StateCanvas', props)
  ),
  CoOwnLeaderboardSkeleton: () => React.createElement('LeaderboardSkeleton'),
  CoOwnOfflineBanner: () => null,
}));

vi.mock('../components/SyncRetryBanner', () => ({
  SyncRetryBanner: (props: Record<string, unknown>) => (
    React.createElement('SyncNotice', {
      message: props.message,
      onRetry: props.onRetry,
      retryLabel: props.retryLabel,
    })
  ),
}));

vi.mock('../components/CachedImage', () => ({
  CachedImage: () => null,
}));

vi.mock('../components/charts/Sparkline', () => ({
  Sparkline: () => null,
}));

// AnimatedPressable reaches Reanimated; the channel contract needs its press
// surface, not its motion (same substitution as coownHubInteraction).
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});

import SellerVerificationScreen from '../screens/SellerVerificationScreen';
import AssetLeaderboardScreen from '../screens/AssetLeaderboardScreen';

// ── Fixtures shaped like the real reads ──
const demand = (id: number) => ({
  id,
  requestedBy: 'custodian',
  demandType: 'authenticity',
  deadline: '2026-12-30T00:00:00.000Z',
  status: 'pending',
  respondedAt: null,
  evidenceUrls: [],
  evidenceUrl: null,
  evidenceNotes: null,
  inspectorVerdict: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  assetId: `asset-${id}`,
  assetTitle: `Verification request ${id}`,
  assetImageUrl: null,
});

// One screener page — the real collectCoOwnScreenerPages runs against it, so
// the window metrics satisfy the coverage contract (one row per asset, empty
// candles are valid).
const leaderboardAsset = (id: string, title: string) => ({
  id,
  title,
  imageUrl: null,
  totalUnits: 100,
  availableUnits: 40,
  unitPriceGbp: 85,
  holders: 12,
  isOpen: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
  marketMovePct24h: null,
  volume24hGbp: null,
});

const screenerPage = (assets: ReturnType<typeof leaderboardAsset>[]) => ({
  items: assets,
  nextCursor: null,
  windowMetrics: {
    interval: '1h',
    items: assets.map((asset) => ({ assetId: asset.id, candles: [] })),
  },
});

// loadDemands()/loadLeaderboard() fire their read chain without handing back
// a promise. Drain the chain's microtasks inside act so the setState calls
// land batched — the walletRefreshResilience pattern.
async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

// Both plain Text and the ReanimatedText host the mocked Reanimated.Text
// renders as.
const texts = (tree: TestRenderer.ReactTestRenderer): string =>
  tree.root.findAll((node) => String(node.type) === 'Text' || String(node.type) === 'ReanimatedText')
    .flatMap((node) => node.children.filter((child) => typeof child === 'string'))
    .join(' ');

/** The node carrying the pull-to-refresh handler. */
const refreshTrigger = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.find((node) => typeof node.props.refreshControl?.props.onRefresh === 'function');

const mountVerification = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SellerVerificationScreen />);
  });
  await flushMicrotasks();
  return tree;
};

const mountLeaderboard = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<AssetLeaderboardScreen />);
  });
  await flushMicrotasks();
  return tree;
};

const unmount = (tree: TestRenderer.ReactTestRenderer) => {
  act(() => { tree.unmount(); });
};

beforeEach(() => {
  vi.clearAllMocks();
  storeState.currentUser = { id: 'u1' };
  connectivity.isOffline = false;
  demandsMock.mockImplementation(() => Promise.resolve({ ok: true, demands: [demand(1)] }));
  leaderboardPageMock.mockImplementation(() => Promise.resolve(screenerPage([leaderboardAsset('a1', 'Archival chair')])));
  parseApiErrorMock.mockImplementation(
    (error: unknown, fallback = 'Request failed') => ({
      message: error instanceof Error && error.message ? error.message : fallback,
    }),
  );
});

// ── Surface 1: SellerVerificationScreen (full defect class) ────────────────

describe('SellerVerificationScreen — a failed refresh keeps the retained demands', () => {
  it('keeps the populated screen with an inline retry, and no error canvas, when the refresh fails', async () => {
    const tree = await mountVerification();
    // The populated screen: the summary banner (outside the list) is the
    // retained-content anchor this harness can observe.
    expect(texts(tree)).toContain('verification.summaryTotal');
    expect(tree.root.findAllByType('ScreenState' as never)).toHaveLength(0);

    let rejectRefresh!: (err: Error) => void;
    demandsMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await flushMicrotasks();

    // The defect: pre-fix the catch set `error` unconditionally and the
    // `if (error)` gate swapped the populated screen for the full error
    // state over one network blip.
    expect(texts(tree)).toContain('verification.summaryTotal');
    expect(tree.root.findAllByType('ScreenState' as never)).toHaveLength(0);
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('Network request failed');
    expect(notice.props.retryLabel).toBe('common:buttons.retry');

    unmount(tree);
  });

  it('shows the full error state when the first load fails', async () => {
    demandsMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountVerification();

    // Nothing ever loaded — the load channel keeps the full-screen state and
    // no inline notice (there is no retained list to annotate).
    const state = tree.root.findByType('ScreenState' as never);
    expect(state.props.variant).toBe('error');
    expect(state.props.title).toBe('verification.loadFailed');
    expect(texts(tree)).not.toContain('verification.summaryTotal');
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });
});

// ── Surface 2: AssetLeaderboardScreen (full defect class) ──────────────────

describe('AssetLeaderboardScreen — a failed refresh keeps the retained board', () => {
  it('keeps the rows mounted with an inline retry, and no toast, when the refresh fails', async () => {
    const tree = await mountLeaderboard();
    expect(texts(tree)).toContain('Archival chair');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);

    let rejectRefresh!: (err: Error) => void;
    leaderboardPageMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await flushMicrotasks();

    // The defect: pre-fix the catch toasted and set isError with no
    // retained-data qualifier — the error canvas replaced the board and the
    // toast alarmed over markets the reader could still see.
    expect(texts(tree)).toContain('Archival chair');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);
    expect(toastShowMock).not.toHaveBeenCalled();
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('Network request failed');

    unmount(tree);
  });

  it('shows the full error canvas and toasts when the first load fails', async () => {
    leaderboardPageMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountLeaderboard();

    // Nothing ever loaded — the load channel keeps the toast and the canvas.
    expect(toastShowMock).toHaveBeenCalledOnce();
    const canvas = tree.root.findByType('StateCanvas' as never);
    expect(canvas.props.variant).toBe('error');
    expect(texts(tree)).not.toContain('Archival chair');
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });
});

// ── The refresh contract at the source (audit dialect, as walletRefreshResilience) ──

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('the milder variants route a refresh failure past the toast and the full error', () => {
  const portfolioHook = source('../hooks/portfolio/usePortfolioData.ts');
  const portfolioScreen = source('../screens/PortfolioScreen.tsx');
  const inventoryHook = source('../hooks/inventory/useInventoryData.ts');
  const inventoryScreen = source('../screens/InventoryManagementScreen.tsx');
  const auctionHook = source('../hooks/auction/useSellerAuctionCentreData.ts');
  const auctionScreen = source('../screens/SellerAuctionCentreScreen.tsx');
  const analyticsHook = source('../components/seller/analytics/useSellerAnalytics.ts');
  const analyticsScreen = source('../screens/SellerAnalyticsScreen.tsx');
  const syndicateScreen = source('../screens/SyndicateHubScreen.tsx');
  const walletScreen = source('../screens/WalletScreen.tsx');

  it('usePortfolioData splits the channels — the refresh branch returns before the toast', () => {
    expect(portfolioHook).toMatch(
      /if \(hasLoadedRef\.current\) \{[\s\S]*?setRefreshError\(parsed\.message\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?show\(parsed\.message, 'error'\);[\s\S]*?setIsError\(true\);/,
    );
    // A new identity's first read is the load channel, never a refresh over
    // the previous viewer's positions.
    expect(portfolioHook).toMatch(/setIsError\(false\);[\s\S]*?hasLoadedRef\.current = false;[\s\S]*?setRefreshError\(null\);/);
    // The screen keeps the length-qualified full-error gate and renders the
    // inline notice over the offline banner, one at a time.
    expect(portfolioScreen).toContain('if (isError && positions.length === 0)');
    expect(portfolioScreen).toMatch(/refreshError !== null \? \([\s\S]*?<SyncRetryBanner[\s\S]*?\) : \(\s*<CoOwnOfflineBanner/);
  });

  it('useInventoryData splits the channels on the per-scope ledger', () => {
    expect(inventoryHook).toMatch(
      /if \(hasLoadedRef\.current\) \{\s*setRefreshError\(parsed\.message\);\s*\} else \{\s*setError\(parsed\.message\);\s*\}/,
    );
    // A scope change retires the rows — this bucket's first read is a load.
    expect(inventoryHook).toMatch(/if \(isScopeChange\) \{[\s\S]*?hasLoadedRef\.current = false;/);
    expect(inventoryScreen).toMatch(/refreshError !== null \? \([\s\S]*?<SyncRetryBanner[\s\S]*?onRetry=\{\(\) => void load\(true\)\}/);
  });

  it('useSellerAuctionCentreData splits the channels — a failed resync never raises the load error', () => {
    expect(auctionHook).toMatch(
      /if \(hasLoadedRef\.current\) \{\s*setRefreshFailed\(true\);\s*\} else \{\s*setError\('Unable to load your auctions'\);/,
    );
    // The ledger resets on the load channel only — refresh, focus and resync
    // keep it.
    expect(auctionHook).toMatch(/if \(!isRefresh\) \{[\s\S]*?hasLoadedRef\.current = false;/);
    expect(auctionScreen).toMatch(/refreshFailed \? \([\s\S]*?<SyncRetryBanner[\s\S]*?\) : \(\s*<OfflineBanner/);
  });

  it('useSellerAnalytics splits the channels and resets the ledger on full loads only', () => {
    expect(analyticsHook).toMatch(
      /if \(hasLoadedRef\.current\) \{\s*setRefreshFailed\(true\);\s*\} else \{\s*setIsError\(true\);\s*\}/,
    );
    // Pull-to-refresh calls load() directly; the effect (mount / identity /
    // period) is the only reset.
    expect(analyticsHook).toMatch(/setIsLoading\(true\);[\s\S]*?hasLoadedRef\.current = false;[\s\S]*?setRefreshFailed\(false\);/);
    expect(analyticsScreen).toMatch(/refreshFailed \? \([\s\S]*?tt\('refreshFailed'\)/);
  });

  it('SyndicateHubScreen toasts on the load channel only and routes the band copy', () => {
    expect(syndicateScreen).toMatch(/if \(!hasLoadedRef\.current\) \{\s*show\(t\('hub\.toast\.loadFailed'\), 'error'\);\s*\}/);
    // A criteria change retires the catalogue — its first read is a load.
    expect(syndicateScreen).toMatch(/setRemoteAssets\(\[\]\);[\s\S]*?hasLoadedRef\.current = false;/);
    expect(syndicateScreen).toContain("t('hub.error.refreshFailed')");
    expect(syndicateScreen).not.toContain("Couldn't refresh markets. Showing previous results.");
  });

  it('WalletScreen keeps the error-screen retry an explicit zero-arg call', () => {
    // AnimatedPressable invokes onPress with the gesture event, which would
    // land in `silent` as a truthy value if the handler were passed bare.
    expect(walletScreen).toContain('onRetry={() => void loadBalance()}');
  });
});
