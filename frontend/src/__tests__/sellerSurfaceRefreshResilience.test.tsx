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
 * The sweep's last three surfaces join the render-level pinning:
 * VerificationStatusScreen (a failed refresh set `error` with the retained
 * status on screen, and the `error && !backendStatus` gate rendered nothing —
 * a silent failure over a status the user could still read), MyBidsScreen (a
 * failed first-page refetch set `error`, which only renders inside the list's
 * empty component — silent over retained rows), and DistributionHistoryScreen
 * (the full class: the catch set `error` unconditionally and the gate swapped
 * a populated ledger for the error canvas).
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
const getMyAuctionBidsMock = vi.hoisted(() => vi.fn());
const getWatchlistMock = vi.hoisted(() => vi.fn());
const listAuctionsMock = vi.hoisted(() => vi.fn());
const fetchCoOwnDistributionsMock = vi.hoisted(() => vi.fn());
const fetchDripEnrollmentsMock = vi.hoisted(() => vi.fn());
const updateDripEnrollmentMock = vi.hoisted(() => vi.fn());
const fetchCoOwnAssetByIdMock = vi.hoisted(() => vi.fn());
vi.mock('../services/marketApi', () => ({
  fetchSellerVerificationDemands: demandsMock,
  listCoOwnAssetsPage: leaderboardPageMock,
  getMyAuctionBids: getMyAuctionBidsMock,
  getWatchlist: getWatchlistMock,
  listAuctions: listAuctionsMock,
  fetchCoOwnDistributions: fetchCoOwnDistributionsMock,
  fetchDripEnrollments: fetchDripEnrollmentsMock,
  updateDripEnrollment: updateDripEnrollmentMock,
  fetchCoOwnAssetById: fetchCoOwnAssetByIdMock,
}));

// VerificationStatusScreen owns its read through complianceApi.
const kycStatusMock = vi.hoisted(() => vi.fn());
vi.mock('../services/complianceApi', () => ({
  fetchKycStatus: kycStatusMock,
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
  // VerificationStatusScreen's status sections and timeline live in form
  // sections; rendering their children keeps the populated screen observable.
  FlagshipFormSection: ({ title, children }: { title?: React.ReactNode; children?: React.ReactNode }) => (
    <>{title}{children}</>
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

// My Bids' loading skeleton runs a Reanimated shimmer the shared harness does
// not model (the myBidsWindow substitution).
vi.mock('../components/flagship/skeleton/PremiumSkeletonTile', () => ({
  PremiumSkeletonTile: () => null,
}));

// The distribution ledger's skeleton and calendar are native-adjacent
// furniture; the channel contract needs neither.
vi.mock('../components/coown/CoOwnSkeletons', () => ({
  CoOwnActivitySkeleton: () => null,
}));
vi.mock('../components/coown/CoOwnDistributionCalendar', () => ({
  CoOwnDistributionCalendar: () => null,
}));

vi.mock('../platform/screenCapture', () => ({
  useScreenCaptureProtection: () => {},
  useScreenshotTracking: () => {},
}));

// The auction clock supplies the "time left" column only, and its resync
// lifecycle would re-fire the board probe. Stable handles keep the screen's
// fetch callback — and so its window effect — stable (the myBidsWindow
// substitution).
const clockHandles = vi.hoisted(() => ({
  nowMs: Date.parse('2026-01-01T00:00:00.000Z'),
  resync: vi.fn(),
  markResyncFailed: vi.fn(),
  clearResyncFailed: vi.fn(),
}));
vi.mock('../hooks/useServerClock', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useServerClock')>();
  return {
    ...actual,
    useBucketedServerClock: () => ({
      minuteClock: clockHandles.nowMs,
      secondClock: clockHandles.nowMs,
      serverNowMs: clockHandles.nowMs,
      offsetMs: 0,
      resync: clockHandles.resync,
      needsResync: false,
      resyncFailed: false,
      markResyncFailed: clockHandles.markResyncFailed,
      clearResyncFailed: clockHandles.clearResyncFailed,
    }),
  };
});

// My Bids keeps its loading / empty / error states in ListEmptyComponent and
// the distribution ledger renders its furniture as header and footer; the
// shared harness models EmptyComponent only. This one renders the list in
// order — header, rows, footer, empty — and passes refreshControl through so
// the pull-to-refresh handler stays reachable.
vi.mock('@shopify/flash-list', async () => {
  const ReactModule = await import('react');
  const asNode = (slot: unknown): React.ReactNode =>
    typeof slot === 'function'
      ? ReactModule.createElement(slot as React.ComponentType, {})
      : ((slot ?? null) as React.ReactNode);
  return {
    FlashList: ({
      data = [],
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
      ...rest
    }: {
      data?: readonly unknown[];
      renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
      keyExtractor?: (item: unknown, index: number) => string;
      ListHeaderComponent?: React.ReactNode;
      ListFooterComponent?: React.ReactNode;
      ListEmptyComponent?: React.ReactNode | React.ComponentType;
      [prop: string]: unknown;
    }) =>
      ReactModule.createElement(
        'FlashList',
        rest,
        asNode(ListHeaderComponent),
        data.length === 0 ? asNode(ListEmptyComponent) : null,
        ...data.map((item, index) =>
          ReactModule.createElement(
            ReactModule.Fragment,
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem ? renderItem({ item, index }) : null,
          ),
        ),
        asNode(ListFooterComponent),
      ),
  };
});

// AnimatedPressable reaches Reanimated; the channel contract needs its press
// surface, not its motion (same substitution as coownHubInteraction).
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});

import SellerVerificationScreen from '../screens/SellerVerificationScreen';
import AssetLeaderboardScreen from '../screens/AssetLeaderboardScreen';
import VerificationStatusScreen from '../screens/VerificationStatusScreen';
import MyBidsScreen from '../screens/MyBidsScreen';
import DistributionHistoryScreen from '../screens/DistributionHistoryScreen';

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

// ── Fixtures for the sweep's last three surfaces, shaped like the real reads ──

// A verified reader: the hero title is the retained-content anchor.
const kycVerified = {
  ok: true as const,
  kycStatus: {
    status: 'verified' as const,
    level: 'enhanced' as const,
    vendor: 'onfido',
    documentStatus: 'approved' as const,
    livenessStatus: 'passed' as const,
    tradingEnabled: true,
  },
};

// One bid-ledger row — the myBidsWindow row shape.
const bidRow = (id: number, auctionId: string) => ({
  id,
  auctionId,
  amountGbp: 120,
  createdAt: `2026-01-0${id}T00:00:00.000Z`,
  bidState: 'leading' as const,
  auction: {
    id: auctionId,
    title: `Lot ${auctionId}`,
    imageUrl: null,
    currentBidGbp: 120,
    bidCount: 3,
    reserveStatus: 'not_set' as const,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-02-01T00:00:00.000Z',
    lifecycle: 'live',
    terminalReason: null,
    sellerUsername: 'seller',
  },
});

// One settled distribution — £25.00 of revenue share.
const distributionRow = (id: number) => ({
  id: `dist-${id}`,
  assetId: `asset-${id}`,
  amountGbpMinor: 2500,
  unitsAtRecord: 10,
  perUnitGbpMinor: 250,
  distributionType: 'revenue_share',
  status: 'settled',
  reference: `REF-${id}`,
  createdAt: '2026-12-01T00:00:00.000Z',
  settledAt: '2026-12-10T00:00:00.000Z',
});

const distributionsPage = () => ({
  ok: true as const,
  scope: 'user' as const,
  items: [distributionRow(1)],
  nextCursor: null,
  aggregates: [],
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

// loadStatus()/fetchItems()/loadDistributions() resolve through promise
// chains, and the distribution screen's focus refetch re-fires when
// `loading` settles — separate act turns per drain so effect cascades
// commit between them (the myBidsWindow settle).
async function settle() {
  for (let index = 0; index < 10; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
}

// NativeStackScreenProps requires navigation alongside the screen; the
// verification screen reads neither beyond the back callback under test.
const verificationNavigation = {
  goBack: vi.fn(),
  navigate: vi.fn(),
  canGoBack: () => true,
} as never;
const verificationRoute = { key: 'verification', name: 'VerificationStatus', params: undefined } as never;

const mountVerificationStatus = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <VerificationStatusScreen navigation={verificationNavigation} route={verificationRoute} />,
    );
  });
  await settle();
  return tree;
};

const mountMyBids = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<MyBidsScreen />);
  });
  await settle();
  return tree;
};

const mountDistributionHistory = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<DistributionHistoryScreen />);
  });
  await settle();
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
  kycStatusMock.mockImplementation(() => Promise.resolve(kycVerified));
  getMyAuctionBidsMock.mockImplementation(() => Promise.resolve({ items: [bidRow(1, 'auc-1')], nextCursor: null }));
  listAuctionsMock.mockImplementation(() => Promise.resolve({ items: [], nextCursor: null, serverNow: '2026-01-01T00:00:00.000Z' }));
  getWatchlistMock.mockImplementation(() => Promise.resolve({ items: [], nextCursor: null }));
  fetchCoOwnDistributionsMock.mockImplementation(() => Promise.resolve(distributionsPage()));
  fetchDripEnrollmentsMock.mockImplementation(() => Promise.resolve([]));
  fetchCoOwnAssetByIdMock.mockImplementation(() => Promise.resolve({ title: 'Archival chair' }));
  updateDripEnrollmentMock.mockImplementation(() => Promise.resolve({ ok: true }));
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

// ── Surface 3: VerificationStatusScreen (silent failure over the retained status) ──

describe('VerificationStatusScreen — a failed refresh keeps the retained status', () => {
  it('keeps the populated status with an inline retry, and no error canvas, when the refresh fails', async () => {
    const tree = await mountVerificationStatus();
    // The populated screen: the verified hero is the retained-content anchor.
    expect(texts(tree)).toContain('statusScreen.hero.verified.title');
    expect(tree.root.findAllByType('ScreenState' as never)).toHaveLength(0);

    let rejectRefresh!: (err: Error) => void;
    kycStatusMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await settle();

    // The defect: pre-fix the catch set `error` unconditionally, and with the
    // retained status on screen the `error && !backendStatus` gate rendered
    // nothing at all — a silent failure over a status the reader could still
    // see, with no notice and no way to ask again.
    expect(texts(tree)).toContain('statusScreen.hero.verified.title');
    expect(tree.root.findAllByType('ScreenState' as never)).toHaveLength(0);
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('Network request failed');
    expect(notice.props.retryLabel).toBe('common:buttons.retry');
    // No toast alarms over a status the reader can still see.
    expect(toastShowMock).not.toHaveBeenCalled();

    unmount(tree);
  });

  it('shows the full error state when the first load fails', async () => {
    kycStatusMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountVerificationStatus();

    // Nothing ever loaded — the load channel keeps the full-screen state and
    // no inline notice (there is no retained status to annotate).
    const state = tree.root.findByType('ScreenState' as never);
    expect(state.props.variant).toBe('error');
    expect(state.props.title).toBe('statusScreen.errorTitle');
    expect(texts(tree)).not.toContain('statusScreen.hero.verified.title');
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });
});

// ── Surface 3b: VerificationStatusScreen — the decline reason the vendor recorded ──
//
// Coinbase's KYC_FAILURE_REASON grammar (OBSERVED via REA): a declined user is
// told WHY. The status read carries the vendor's human-readable reason on a
// rejected/expired status; the declined section shows it in place of the
// generic causes list — and keeps the generic copy when the vendor recorded
// none. Never a fabricated reason (§11).

const kycRejectedBase = {
  status: 'rejected' as const,
  level: 'basic' as const,
  vendor: 'stripe_identity',
  documentStatus: 'rejected' as const,
  livenessStatus: 'failed' as const,
  tradingEnabled: false,
};

describe('VerificationStatusScreen — the decline reason the vendor recorded', () => {
  it('shows the vendor reason in place of the generic causes when the read carries one', async () => {
    kycStatusMock.mockImplementation(() => Promise.resolve({
      ok: true as const,
      kycStatus: { ...kycRejectedBase, failureReason: 'The document image was too blurry to read.' },
    }));
    const tree = await mountVerificationStatus();

    expect(texts(tree)).toContain('statusScreen.hero.rejected.title');
    expect(texts(tree)).toContain('The document image was too blurry to read.');
    // The specific reason replaces the generic causes list — rendering both
    // would restate the same fact in two voices.
    expect(texts(tree)).not.toContain('statusScreen.rejected.body');

    unmount(tree);
  });

  it('keeps the generic causes copy when the vendor recorded no reason', async () => {
    kycStatusMock.mockImplementation(() => Promise.resolve({
      ok: true as const,
      kycStatus: { ...kycRejectedBase, failureReason: null },
    }));
    const tree = await mountVerificationStatus();

    expect(texts(tree)).toContain('statusScreen.hero.rejected.title');
    expect(texts(tree)).toContain('statusScreen.rejected.body');

    unmount(tree);
  });
});

// ── Surface 4: MyBidsScreen (silent failure over the retained rows) ────────

describe('MyBidsScreen — a failed refresh keeps the retained rows', () => {
  it('keeps the rows mounted with an inline retry, and no error state, when the refresh fails', async () => {
    const tree = await mountMyBids();
    expect(texts(tree)).toContain('Lot auc-1');

    let rejectRefresh!: (err: Error) => void;
    getMyAuctionBidsMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await settle();

    // The defect: pre-fix the catch set `error` with no retained-data
    // qualifier — and `error` only renders inside the list's empty component,
    // so over retained rows the failure was silent: the list looked like it
    // had simply not refreshed, with no notice and no way to ask again.
    expect(texts(tree)).toContain('Lot auc-1');
    expect(texts(tree)).not.toContain('auction.activity.unavailableTitle');
    expect(toastShowMock).not.toHaveBeenCalled();
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('auction.activity.refreshFailed');
    expect(notice.props.retryLabel).toBe('common:buttons.retry');

    unmount(tree);
  });

  it('shows the list error state when the first load fails', async () => {
    getMyAuctionBidsMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountMyBids();

    // Nothing ever loaded — the load channel keeps the list-shaped error
    // state, and no inline notice (there are no retained rows to annotate).
    expect(texts(tree)).toContain('auction.activity.unavailableTitle');
    expect(texts(tree)).not.toContain('Lot auc-1');
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });
});

// ── Surface 5: DistributionHistoryScreen (full class — the canvas swap) ────

describe('DistributionHistoryScreen — a failed refresh keeps the retained ledger', () => {
  it('keeps the ledger mounted with an inline retry, and no error canvas, when the refresh fails', async () => {
    const tree = await mountDistributionHistory();
    expect(texts(tree)).toContain('£25.00');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);

    // Drain the mount's reads (the focus refetch re-fires once `loading`
    // settles) before arming the failing refresh, so the rejection below is
    // provably the refresh's own.
    const callsAtMount = fetchCoOwnDistributionsMock.mock.calls.length;

    let rejectRefresh!: (err: Error) => void;
    fetchCoOwnDistributionsMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await settle();

    // The refresh issued exactly one read and consumed the rejection — no
    // stray load slipped in behind the notice.
    expect(fetchCoOwnDistributionsMock.mock.calls.length).toBe(callsAtMount + 1);
    // The defect: pre-fix the catch set `error` unconditionally and the
    // `error ?` gate swapped the populated ledger for the full error canvas
    // over one network blip.
    expect(texts(tree)).toContain('£25.00');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);
    expect(toastShowMock).not.toHaveBeenCalled();
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('Network request failed');
    expect(notice.props.retryLabel).toBe('distributions.actions.retry');

    unmount(tree);
  });

  it('shows the full error canvas when the first load fails', async () => {
    fetchCoOwnDistributionsMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountDistributionHistory();

    // Nothing ever loaded — the load channel keeps the canvas and no inline
    // notice (there is no retained ledger to annotate).
    const canvas = tree.root.findByType('StateCanvas' as never);
    expect(canvas.props.variant).toBe('error');
    expect(texts(tree)).not.toContain('£25.00');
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

describe('the sweep last-three surfaces carry the split at the source', () => {
  const verificationStatusScreen = source('../screens/VerificationStatusScreen.tsx');
  const myBidsScreen = source('../screens/MyBidsScreen.tsx');
  const distributionScreen = source('../screens/DistributionHistoryScreen.tsx');

  it('VerificationStatusScreen keys the has-loaded ledger by identity', () => {
    // The loader re-runs when connectivity or language changes — they are
    // loader deps, and neither is an identity change. A boolean ledger reset
    // on every non-silent load would route a failed connectivity re-read to
    // the load channel over a retained status. Keying the ledger by identity
    // answers "no" exactly when currentUser.id changes, so a fresh identity's
    // failed first read is a load failure, never a refresh failure over
    // someone else's status.
    expect(verificationStatusScreen).toMatch(/hasLoadedForUserIdRef\.current = currentUser\.id;/);
    expect(verificationStatusScreen).toMatch(/hasLoadedForUserIdRef\.current === currentUser\.id/);
    // The load channel's gate carries no retained-data qualifier of its own —
    // the ledger is the qualifier.
    expect(verificationStatusScreen).toMatch(/if \(error\) \{/);
  });

  it('MyBidsScreen splits the failed first-page read on the window ledger', () => {
    // The tab-switch effect retires the window: its first read is a load.
    expect(myBidsScreen).toMatch(/setRefreshFailed\(false\);[\s\S]*?setPageFailed\(false\);[\s\S]*?hasLoadedRef\.current = false;/);
    expect(myBidsScreen).toMatch(
      /\} else if \(hasLoadedRef\.current\) \{[\s\S]*?setRefreshFailed\(true\);[\s\S]*?\} else \{[\s\S]*?setError\(true\);/,
    );
  });

  it('DistributionHistoryScreen splits the channels on the scope ledger and refreshes silently', () => {
    expect(distributionScreen).toMatch(
      /if \(hasLoadedRef\.current\) \{\s*setRefreshError\(message\);\s*return;\s*\}\s*setError\(message\);/,
    );
    // Every refetch path — focus, pull-to-refresh, the DRIP retry — is
    // silent; only the mount/scope effect and the error-canvas retry are not.
    expect(distributionScreen).toContain('void loadDistributions(true);');
    expect(distributionScreen).toMatch(/if \(!silent\) \{[\s\S]*?hasLoadedRef\.current = false;/);
  });
});
