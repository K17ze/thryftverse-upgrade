/**
 * Regression tests for the wallet error-channel split (useWalletData).
 *
 * The pre-fix hook set `setIsError(true)` in its catch path regardless of
 * the `silent` flag, and WalletScreen swapped the populated wallet for the
 * full-screen error state on ANY failed read. Every focus return and
 * pull-to-refresh calls `loadBalance(true)` — deliberately avoiding the
 * skeleton flash — so one network blip reading "my money is gone" replaced
 * a fully-populated balance screen. On a money surface that is the defect.
 *
 * Post-fix, mirroring useForYouFeed's refreshError channel and
 * PortfolioScreen's `isError && positions.length === 0` guard:
 *
 *  - a failed SILENT refetch with last-good balances on screen keeps the
 *    balances, flips neither isLoading (anti-skeleton intact) nor isError,
 *    and surfaces the failure on the distinct `refreshError` channel;
 *  - the full-screen error (`isError`) is reserved for the load channel —
 *    a read that never succeeded, so nothing is on screen;
 *  - a fresh identity's failed first read is the load channel too: the
 *    previous identity's balances are never "last-good data" for it;
 *  - WalletScreen renders the inline retry notice for `refreshError`, and
 *    when the device is offline the notice says offline — the cause — in
 *    the wallet's own copy instead of a generic error.
 *
 * These tests FAIL on the pre-fix hook.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// ── Service mocks — the hook owns no fetches of its own ──
const izePositionMock = vi.hoisted(() => vi.fn());
const sellerBalancesMock = vi.hoisted(() => vi.fn());
const currencyBalancesMock = vi.hoisted(() => vi.fn());
const minorUnitsToMajorMock = vi.hoisted(() => vi.fn());
vi.mock('../services/walletApi', () => ({
  getIzePosition: izePositionMock,
  getSellerWalletBalances: sellerBalancesMock,
}));
vi.mock('../services/fxApi', () => ({
  getCurrencyBalances: currencyBalancesMock,
  minorUnitsToMajor: minorUnitsToMajorMock,
}));

// apiClient pulls expo constants / secure-store / network at module scope;
// the channel contract only needs parseApiError's message passthrough.
const parseApiErrorMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({ parseApiError: parseApiErrorMock }));

// ── Store mock — a mutable bag the test edits to simulate user changes ──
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
vi.mock('../context/CurrencyContext', () => ({
  useCurrencyContext: () => ({ currencyCode: 'GBP' }),
}));
vi.mock('../i18n', () => ({ t: (key: string) => key }));

import { useWalletData } from '../hooks/wallet/useWalletData';

type HookValue = ReturnType<typeof useWalletData>;

const position = (availableIze: number) => ({
  balances: {
    availableIze,
    reservedForOrders: 0,
    redemptionInProgress: 0,
    otherHolds: 0,
    pendingDeposit: 0,
    unsettledSaleProceeds: 0,
    settledCustomerClaim: 0,
    withdrawable: availableIze,
    safeguarded: true,
    safeguardingPartner: 'ledgerline',
    safeguardingEvidenceUrl: null,
    safeguardingTermsUrl: null,
    snapshotSequence: 1,
    serverTimestamp: '2026-12-16T00:00:00Z',
    reconciliationState: 'reconciled',
  },
});

const sellerPayload = {
  balances: { availableGbp: 40, pendingGbp: 10, heldInReserveGbp: 5, exceptionHeldGbp: 0 },
  pendingBreakdown: [],
};

const currencyPayload = {
  ok: true,
  walletId: 'wallet',
  onezeBalanceUnits: 0,
  fiatCurrency: 'gbp',
  fiatBalanceMinor: 2100,
  balances: [],
};

let latest!: HookValue;
const Probe = () => {
  latest = useWalletData();
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

// loadBalance() fires the read chain without handing back a promise (it
// returns a cancellation). Drain the chain's microtasks inside act so the
// setState calls land batched — the checkoutHydrationRefresh pattern.
async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

describe('useWalletData — refresh resilience (wallet error-channel split)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeState.currentUser = { id: 'u1' };
    izePositionMock.mockImplementation(() => Promise.resolve(position(120)));
    sellerBalancesMock.mockImplementation(() => Promise.resolve(sellerPayload));
    currencyBalancesMock.mockImplementation(() => Promise.resolve(currencyPayload));
    minorUnitsToMajorMock.mockImplementation((minor: number) => minor / 100);
    parseApiErrorMock.mockImplementation(
      (error: unknown, fallback = 'Request failed') => ({
        message: error instanceof Error && error.message ? error.message : fallback,
      }),
    );
  });

  it('keeps the last-good balances and flags refreshError when a silent refetch fails', async () => {
    const renderer = await mount();
    expect(latest.isLoading).toBe(false);
    expect(latest.isError).toBe(false);
    expect(latest.refreshError).toBeNull();
    expect(latest.balance.available).toBe(120);

    // The focus-return / pull-to-refresh path: a silent refetch that fails.
    izePositionMock.mockRejectedValueOnce(new Error('Network request failed'));
    await act(async () => { latest.loadBalance(true); });
    await flushMicrotasks();

    // The defect: pre-fix this flipped isError and the screen swapped the
    // populated wallet for the full-screen error state.
    expect(latest.balance.available).toBe(120);
    expect(latest.isError).toBe(false);
    expect(latest.refreshError).toBeTruthy();
    // Anti-skeleton intact: a failed silent refetch never flips isLoading.
    expect(latest.isLoading).toBe(false);
    // The inline notice is the channel; the transient toast does not fire
    // for a failure the user did not act on.
    expect(toastShowMock).not.toHaveBeenCalled();

    act(() => { renderer.unmount(); });
  });

  it('shows the full error channel when the first load fails', async () => {
    izePositionMock.mockRejectedValue(new Error('Network request failed'));
    const renderer = await mount();

    expect(latest.isError).toBe(true);
    expect(latest.refreshError).toBeNull();
    // Nothing ever loaded — the zeros in state are the initial placeholder,
    // not a readable balance.
    expect(latest.balance.available).toBe(0);
    // The load channel keeps the toast: this failure has no other surface.
    expect(toastShowMock).toHaveBeenCalledOnce();

    act(() => { renderer.unmount(); });
  });

  it('clears refreshError and applies the new balances when a retry succeeds', async () => {
    const renderer = await mount();
    izePositionMock.mockRejectedValueOnce(new Error('Network request failed'));
    await act(async () => { latest.loadBalance(true); });
    await flushMicrotasks();
    expect(latest.refreshError).toBeTruthy();

    izePositionMock.mockResolvedValueOnce(position(200));
    await act(async () => { latest.loadBalance(true); });
    await flushMicrotasks();

    expect(latest.refreshError).toBeNull();
    expect(latest.isError).toBe(false);
    expect(latest.balance.available).toBe(200);
    expect(latest.isLoading).toBe(false);

    act(() => { renderer.unmount(); });
  });

  it('treats a failed first read for a new identity as the load channel, not a refresh over the previous identity’s money', async () => {
    const renderer = await mount();
    expect(latest.balance.available).toBe(120);

    // u1 → u2: the balances in state are u1's. A failed first read for u2
    // must not qualify them as "last-good data" for u2.
    storeState.currentUser = { id: 'u2' };
    izePositionMock.mockImplementation((userId: string) =>
      userId === 'u2'
        ? Promise.reject(new Error('Network request failed'))
        : Promise.resolve(position(120)),
    );
    await act(async () => { renderer.update(<Probe />); });
    await flushMicrotasks();

    expect(latest.isError).toBe(true);
    expect(latest.refreshError).toBeNull();

    act(() => { renderer.unmount(); });
  });
});

// ── Screen contract (source-audit dialect, as walletFiatPocketTruth) ──

const source = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const screen = source('../screens/WalletScreen.tsx');
const hook = source('../hooks/wallet/useWalletData.ts');

describe('WalletScreen — the error-channel contract at the render site', () => {
  it('the full-screen error renders on the load channel only', () => {
    // isError is set by the hook only when nothing has ever loaded; the
    // screen keeps the plain guard and the comment states the invariant.
    expect(screen).toContain('if (isError)');
    expect(screen).toContain('WalletErrorScreen');
    // The refresh branch returns before setIsError(true) is reachable.
    expect(hook).toMatch(/if \(hasLoadedRef\.current\) \{[\s\S]*?\}[\s\S]*?setIsError\(true\);/);
  });

  it('a refresh failure with balances on screen renders the inline retry notice', () => {
    expect(screen).toContain('SyncRetryBanner');
    expect(screen).toMatch(/refreshError !== null \? \(/);
    // The retry is the silent reload — no skeleton flash over retained data.
    expect(screen).toContain('onRetry={reloadBalancesSilently}');
  });

  it('the notice says offline when the device is offline, not a generic error', () => {
    // Offline is the cause, so the notice carries the wallet's own offline
    // copy (stateCopy:wallet.offline — "You're offline. Your balance will
    // sync when you reconnect.") instead of the transport's message.
    expect(screen).toMatch(/isOffline \? t\('stateCopy:wallet\.offline'\) : refreshError/);
    // One notice at a time: the passive offline banner is not stacked
    // beneath the notice while the failure stands.
    expect(screen).toMatch(/<SyncRetryBanner[\s\S]*?\) : \(\s*<CoOwnOfflineBanner isOffline=\{isOffline\} \/>/);
  });

  it('the wallet truth rules survive the split — a failed pocket read stays null', () => {
    // walletFiatPocketTruth pins the full contract; this is the slice the
    // channel split must not have touched.
    expect(hook).toMatch(/setAvailableFiatBalance\(\s*currencyBalances\s*\?/);
    expect(hook).not.toMatch(/availableFiatBalance[\s\S]{0,200}\?\?\s*0/);
  });
});