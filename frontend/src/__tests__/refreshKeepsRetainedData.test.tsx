/**
 * Regression tests for the background-refresh defect class on two money
 * surfaces: SellerEarningsScreen and WalletTransactionHistory.
 *
 * The pre-fix code ran one channel for every failure. SellerEarningsScreen's
 * `loadBalances` flipped `setIsLoading(true)` unconditionally, so every
 * pull-to-refresh swapped the rendered earnings breakdown for a skeleton and
 * back, and a failed refresh replaced it with the error canvas (plus a toast)
 * even though balances were on it. WalletTransactionHistory's `fetchLedger`
 * set `setIsError(true)` in its catch regardless of what was on screen, so a
 * failed pull-to-refresh swapped a populated activity list for the error
 * EmptyState — "your history is gone" over one network blip.
 *
 * Post-fix, following useWalletData's error-channel split (4cb4ad5b) and
 * useForYouFeed's refreshError channel:
 *
 *  - a refresh is SILENT — no `isLoading` flip, so retained content never
 *    flashes the skeleton (the RefreshControl spinner is the affordance);
 *  - a failed refresh with last-good data on screen keeps that data and
 *    surfaces the failure on the inline SyncRetryBanner channel — no toast,
 *    no full-screen error;
 *  - the full-screen error is reserved for the LOAD channel: a read that
 *    never succeeded, so nothing is on screen to keep;
 *  - when the device is offline the notice says offline in the wallet
 *    family's copy — the cause — and owns the status band while it stands.
 *
 * These tests FAIL on the pre-fix screens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// ── Service mocks — both surfaces own their reads through walletApi ──
const sellerBalancesMock = vi.hoisted(() => vi.fn());
const ledgerMock = vi.hoisted(() => vi.fn());
vi.mock('../services/walletApi', () => ({
  getSellerWalletBalances: sellerBalancesMock,
  getWalletLedger: ledgerMock,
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
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

// Key-passthrough i18n: the tests pin WHICH key each channel renders, in the
// surface's own namespace, not the sentence's wording (the catalogues are
// pinned by walletStateFamilyWired.test.ts).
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
}));

vi.mock('../components/coown', () => ({
  CoOwnStateCanvas: (props: Record<string, unknown>) => (
    React.createElement('StateCanvas', props)
  ),
  CoOwnWalletBreakdownSkeleton: () => React.createElement('EarningsSkeleton'),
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

vi.mock('../components/wallet/WalletLedgerDetailSheet', () => ({
  WalletLedgerDetailSheet: () => null,
}));

vi.mock('../platform/screenCapture', () => ({
  useScreenCaptureProtection: () => {},
  useScreenshotTracking: () => {},
}));

vi.mock('../utils/haptics', () => ({
  haptics: { tap: vi.fn(), selection: vi.fn() },
}));

import SellerEarningsScreen from '../screens/SellerEarningsScreen';
import { WalletTransactionHistory } from '../components/wallet/WalletTransactionHistory';

// ── Fixtures shaped like the real reads ──
const sellerPayload = (availableGbp: number) => ({
  ok: true as const,
  balances: { availableGbp, pendingGbp: 10, heldInReserveGbp: 5, exceptionHeldGbp: 0 },
  pendingBreakdown: [],
  pendingOrderCount: 0,
  exceptionHeldCount: 0,
});

const ledgerItem = (id: number, amountDisplay: number) => ({
  id,
  walletId: 'w1',
  txId: `tx-${id}`,
  asset: 'FIAT',
  amount: amountDisplay * 100,
  amountDisplay,
  balanceAfter: 100,
  balanceAfterDisplay: 100,
  currency: 'GBP',
  kind: 'CREDIT',
  refType: null,
  refId: null,
  settlementStatus: null,
  anchorValueInInr: null,
  goldRateInrPerG: null,
  metadata: null,
  createdAt: '2026-12-15T10:00:00.000Z',
});

const navigationMock = {
  navigate: vi.fn(),
  goBack: vi.fn(),
  canGoBack: () => true,
} as never;

// NativeStackScreenProps requires a route alongside navigation; the screen
// reads neither beyond the navigation callbacks under test.
const routeMock = { key: 'earnings', name: 'SellerEarnings', params: undefined } as never;

// loadBalances()/fetchLedger fire their read chain without handing back a
// promise. Drain the chain's microtasks inside act so the setState calls land
// batched — the walletRefreshResilience pattern.
async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

// Both plain Text and the ReanimatedText host the mocked Reanimated.Text
// renders as (AppEmptyState's title/description live there).
const texts = (tree: TestRenderer.ReactTestRenderer): string =>
  tree.root.findAll((node) => String(node.type) === 'Text' || String(node.type) === 'ReanimatedText')
    .flatMap((node) => node.children.filter((child) => typeof child === 'string'))
    .join(' ');

/** The node carrying the pull-to-refresh handler — ScrollView (earnings) or
 *  the FlashList harness element (ledger). */
const refreshTrigger = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.find((node) => typeof node.props.refreshControl?.props.onRefresh === 'function');

const mountEarnings = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<SellerEarningsScreen navigation={navigationMock} route={routeMock} />);
  });
  await flushMicrotasks();
  return tree;
};

const mountLedger = async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<WalletTransactionHistory limit={20} />);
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
  sellerBalancesMock.mockImplementation(() => Promise.resolve(sellerPayload(40)));
  ledgerMock.mockImplementation(() => Promise.resolve({ items: [ledgerItem(1, 25)], nextCursor: null }));
  parseApiErrorMock.mockImplementation(
    (error: unknown, fallback = 'Request failed') => ({
      message: error instanceof Error && error.message ? error.message : fallback,
    }),
  );
});

// ── Surface 1: SellerEarningsScreen ────────────────────────────────────────

describe('SellerEarningsScreen — a failed refresh keeps the retained balances', () => {
  it('keeps the breakdown mounted with an inline retry, and no toast, when the refresh fails', async () => {
    const tree = await mountEarnings();
    expect(texts(tree)).toContain('£40.00');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);

    // A refresh whose promise stays pending: the silent mode must not flip
    // isLoading, so the breakdown is still on screen mid-pull (the pre-fix
    // code swapped it for the skeleton here).
    let rejectRefresh!: (err: Error) => void;
    sellerBalancesMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    expect(texts(tree)).toContain('£40.00');
    expect(tree.root.findAllByType('EarningsSkeleton' as never)).toHaveLength(0);

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await flushMicrotasks();

    // The defect: pre-fix this replaced the populated screen with the error
    // canvas and toasted over a balance the user could still read.
    expect(texts(tree)).toContain('£40.00');
    expect(tree.root.findAllByType('StateCanvas' as never)).toHaveLength(0);
    expect(toastShowMock).not.toHaveBeenCalled();
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('Network request failed');
    expect(notice.props.retryLabel).toBe('common:buttons.retry');

    unmount(tree);
  });

  it('shows the full error canvas and toasts when the first load fails', async () => {
    sellerBalancesMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountEarnings();

    // Nothing ever loaded — the load channel keeps the toast and the canvas.
    expect(toastShowMock).toHaveBeenCalledOnce();
    const canvas = tree.root.findByType('StateCanvas' as never);
    expect(canvas.props.variant).toBe('error');
    expect(canvas.props.subtitle).toBe('wallet.error');
    expect(texts(tree)).not.toContain('£');
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });

  it('clears the notice and applies the new balances when the banner retry succeeds', async () => {
    const tree = await mountEarnings();
    sellerBalancesMock.mockRejectedValueOnce(new Error('Network request failed'));
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    await flushMicrotasks();
    expect(tree.root.findByType('SyncNotice' as never)).toBeDefined();

    sellerBalancesMock.mockResolvedValueOnce(sellerPayload(55));
    await act(async () => {
      tree.root.findByType('SyncNotice' as never).props.onRetry();
    });
    await flushMicrotasks();

    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);
    expect(texts(tree)).toContain('£55.00');
    expect(texts(tree)).not.toContain('£40.00');

    unmount(tree);
  });

  it('says offline in the wallet family copy when the failed refresh happens offline', async () => {
    connectivity.isOffline = true;
    const tree = await mountEarnings();
    sellerBalancesMock.mockRejectedValueOnce(new Error('Network request failed'));
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    await flushMicrotasks();

    // Offline is the cause, so the notice carries the wallet's own offline
    // copy instead of the transport's message.
    expect(texts(tree)).toContain('£40.00');
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('wallet.offline');

    unmount(tree);
  });
});

// ── Surface 2: WalletTransactionHistory ────────────────────────────────────

describe('WalletTransactionHistory — a failed refresh keeps the retained ledger', () => {
  it('keeps the rows mounted with an inline retry when the refresh fails', async () => {
    const tree = await mountLedger();
    expect(texts(tree)).toContain('+£25.00');

    // Pending refresh: the list stays mounted (no skeleton, no swap).
    let rejectRefresh!: (err: Error) => void;
    ledgerMock.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectRefresh = reject; }),
    );
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    expect(texts(tree)).toContain('+£25.00');

    await act(async () => { rejectRefresh(new Error('Network request failed')); });
    await flushMicrotasks();

    // The defect: pre-fix this swapped the populated list for the error
    // EmptyState because the gate had no retained-data qualifier.
    expect(texts(tree)).toContain('+£25.00');
    expect(texts(tree)).not.toContain('wallet.history.errorTitle');
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('wallet.history.errorSubtitle');
    expect(notice.props.retryLabel).toBe('wallet.history.retry');

    unmount(tree);
  });

  it('shows the full error state when the first load fails', async () => {
    ledgerMock.mockRejectedValue(new Error('Network request failed'));
    const tree = await mountLedger();

    // Nothing ever loaded — the load channel is the full error state.
    expect(texts(tree)).toContain('wallet.history.errorTitle');
    expect(texts(tree)).not.toContain('+£25.00');
    expect(tree.root.findAll((node) => String(node.type) === 'FlashList')).toHaveLength(0);
    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);

    unmount(tree);
  });

  it('clears the notice and renders the new rows when the banner retry succeeds', async () => {
    const tree = await mountLedger();
    ledgerMock.mockRejectedValueOnce(new Error('Network request failed'));
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    await flushMicrotasks();
    expect(tree.root.findByType('SyncNotice' as never)).toBeDefined();

    ledgerMock.mockResolvedValueOnce({ items: [ledgerItem(2, 30)], nextCursor: null });
    await act(async () => {
      tree.root.findByType('SyncNotice' as never).props.onRetry();
    });
    await flushMicrotasks();

    expect(tree.root.findAllByType('SyncNotice' as never)).toHaveLength(0);
    expect(texts(tree)).toContain('+£30.00');
    expect(texts(tree)).not.toContain('+£25.00');

    unmount(tree);
  });

  it('says offline in the wallet family copy when the failed refresh happens offline', async () => {
    connectivity.isOffline = true;
    const tree = await mountLedger();
    ledgerMock.mockRejectedValueOnce(new Error('Network request failed'));
    act(() => { refreshTrigger(tree).props.refreshControl.props.onRefresh(); });
    await flushMicrotasks();

    expect(texts(tree)).toContain('+£25.00');
    const notice = tree.root.findByType('SyncNotice' as never);
    expect(notice.props.message).toBe('stateCopy:wallet.offline');

    unmount(tree);
  });
});

// ── Screen contract (source-audit dialect, as walletRefreshResilience) ──

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const earnings = source('../screens/SellerEarningsScreen.tsx');
const ledger = source('../components/wallet/WalletTransactionHistory.tsx');

describe('the refresh contract at the render sites', () => {
  it('SellerEarningsScreen refreshes silently — the skeleton never flashes over retained balances', () => {
    expect(earnings).toContain('loadBalances(true);');
    // The skeleton renders on the load channel only.
    expect(earnings).toMatch(/isLoading \? \(\s*<CoOwnWalletBreakdownSkeleton \/>/);
  });

  it('SellerEarningsScreen routes a refresh failure past the toast and the canvas', () => {
    // The refresh branch returns before the load channel's toast + isError.
    expect(earnings).toMatch(
      /if \(hasLoadedRef\.current\) \{[\s\S]*?setRefreshError\(parsed\.message\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?show\(parsed\.message, 'error'\);[\s\S]*?setIsError\(true\);/,
    );
  });

  it('SellerEarningsScreen renders the offline-aware notice and keeps one banner at a time', () => {
    expect(earnings).toMatch(/message=\{isOffline \? t\('wallet\.offline'\) : refreshError\}/);
    // The passive offline banner yields while the notice stands.
    expect(earnings).toMatch(/refreshError !== null \? \([\s\S]*?<SyncRetryBanner[\s\S]*?\) : \(\s*<OfflineBanner/);
  });

  it('SellerEarningsScreen keeps the canvas retry an explicit zero-arg call', () => {
    // AnimatedPressable invokes onPress with the gesture event, which would
    // land in `silent` as a truthy value if the handler were passed bare.
    expect(earnings).toContain('onAction={() => void loadBalances()}');
  });

  it('WalletTransactionHistory refreshes silently and splits the failure channels', () => {
    expect(ledger).toContain('void fetchLedger(false);');
    expect(ledger).toMatch(
      /if \(hasLoadedRef\.current\) \{[\s\S]*?setRefreshFailed\(true\);[\s\S]*?\} else \{[\s\S]*?setIsError\(true\);/,
    );
  });

  it('WalletTransactionHistory renders the offline-aware notice over the retained list', () => {
    expect(ledger).toMatch(
      /message=\{isOffline \? t\('stateCopy:wallet\.offline'\) : t\('wallet\.history\.errorSubtitle'\)\}/,
    );
    expect(ledger).toMatch(/refreshFailed \? \([\s\S]*?<SyncRetryBanner[\s\S]*?\) : isOffline \? \(\s*<OfflineBanner compact \/>/);
  });

  it('neither surface fabricates data on a failed refresh — retained values are never zeroed or cleared', () => {
    expect(earnings).not.toMatch(/setBalances\(null\)/);
    expect(ledger).not.toMatch(/setItems\(\[\]\)/);
  });
});