import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Wallet refresh resilience — the load-vs-refresh error-channel split
 * (native 4cb4ad5b: "a failed background refetch no longer nukes the
 * populated balance screen").
 *
 * The contract, behaviorally: the ledger-backed balances read FAILS the
 * wallet query — it never resolves with zeroed buckets. A failed first
 * read is the load channel (isError with no data — the full-screen error
 * is honest); a failed background refetch is the refresh channel —
 * react-query retains the last-good WalletData, the surfaces keep the
 * balances on screen, and the failure rides an inline retry notice.
 * Resolving a failed balances read as £0.00 would replace good balances
 * on every network blip — on a money surface that reads as "my money is
 * gone".
 *
 * The transport is mocked at fetchJson (the established technique) so
 * fetchWallet and the real QueryClient run against controlled wire
 * responses; the surface split is pinned by source scan — the wallet
 * surfaces are provider-bound containers (rendering them would need the
 * app's providers), while the query contract itself runs behaviorally.
 */

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_DATA_MODE = 'live';
});

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/http')>();
  return { ...actual, fetchJson: transport.fetchJson };
});
// The wallet hook's import chain reaches SessionProvider.tsx — the
// technique syndicateContributionDurability.test.ts established. The
// lifecycle under test never renders a session; the mock keeps the
// session out of the module graph.
vi.mock('@/lib/session/SessionProvider', () => ({
  useSession: () => ({ user: null, isGuest: true }),
}));

import { QueryClient } from '@tanstack/react-query';
import { fetchWallet } from '@/components/wallet/useWalletData';
import { ApiRequestError } from '@/lib/api/http';

const WALLET_VIEW_PATH = fileURLToPath(
  new URL('../../../web/src/components/wallet/WalletView.tsx', import.meta.url),
);
const WALLET_HOOK_PATH = fileURLToPath(
  new URL('../../../web/src/components/wallet/useWalletData.ts', import.meta.url),
);
const NATIVE_HOOK_PATH = fileURLToPath(
  new URL('../../../frontend/src/hooks/wallet/useWalletData.ts', import.meta.url),
);
const EARNINGS_PATH = fileURLToPath(
  new URL('../../../web/src/app/seller-hub/earnings/page.tsx', import.meta.url),
);
const CONVERT_PATH = fileURLToPath(
  new URL('../../../web/src/components/wallet/ConvertView.tsx', import.meta.url),
);
const HISTORY_PATH = fileURLToPath(
  new URL('../../../web/src/components/wallet/HistoryView.tsx', import.meta.url),
);

const read = (path: string) => readFileSync(path, 'utf-8');

/** Fail switch for the balances read — the second fetch fails. */
let failBalances = false;

const okBalances = {
  ok: true,
  balances: {
    availableGbp: 250.5,
    pendingGbp: 40,
    heldInReserveGbp: 10,
    exceptionHeldGbp: 0,
  },
  pendingBreakdown: [],
};

transport.fetchJson.mockImplementation(async (url: string) => {
  if (url.startsWith('/users/') && url.includes('/wallet/balances')) {
    if (failBalances) throw new ApiRequestError('balances unavailable', 503);
    return okBalances;
  }
  if (url.includes('/ledger')) return { ok: true, wallet: null, items: [] };
  if (url.includes('/position')) {
    return { ok: true, balances: { userIze: 100, availableIze: 90, reservedForOrders: 10 } };
  }
  if (url.includes('/snapshot')) {
    return { payoutSummary: { currentPendingWithdrawalGbp: 5, cumulativeWithdrawnGbp: 20 } };
  }
  throw new ApiRequestError(`unrouted test url: ${url}`, 404);
});

describe('wallet balances failure — the error channel', () => {
  it('the first load resolves the real balances', async () => {
    failBalances = false;
    const wallet = await fetchWallet('user-1');
    expect(wallet.available).toBe(250.5);
    expect(wallet.pending).toBe(40);
    expect(wallet.heldInReserve).toBe(10);
    // The zero-collapse flag is gone — a failure rejects the query instead.
    expect(wallet).not.toHaveProperty('balanceError');
  });

  it('a failed balances read REJECTS — it never resolves zeroed buckets', async () => {
    failBalances = true;
    // The pre-fix contract resolved { available: 0, balanceError: true } —
    // good balances replaced with £0.00 on a failed refetch.
    await expect(fetchWallet('user-1')).rejects.toThrow('balances unavailable');
    failBalances = false;
  });

  it('react-query retains the last-good wallet over a failed refetch', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 0 } },
    });
    const key = ['wallet', 'user-1'];

    // First load succeeds and populates the cache.
    const first = await queryClient.fetchQuery({ queryKey: key, queryFn: () => fetchWallet('user-1') });
    expect(first.available).toBe(250.5);

    // A background refetch fails — the refresh channel.
    failBalances = true;
    await expect(
      queryClient.fetchQuery({ queryKey: key, queryFn: () => fetchWallet('user-1') }),
    ).rejects.toThrow('balances unavailable');

    // The last-good balances survive in the cache — the surface keeps them
    // on screen (isError with data present) instead of swapping the
    // populated money surface for an error canvas.
    const retained = queryClient.getQueryData<typeof first>(key);
    expect(retained?.available).toBe(250.5);
    expect(retained?.pending).toBe(40);
    failBalances = false;
    queryClient.clear();
  });
});

describe('wallet surfaces — the load-vs-refresh split scan', () => {
  it('the wallet hook propagates the balances failure and documents the channel', () => {
    const src = read(WALLET_HOOK_PATH);
    // No soft-fail on the balances read — the failure rejects the query.
    expect(src).toContain('commerceService.fetchWalletBalances(userId),');
    expect(src).not.toContain('fetchWalletBalances(userId).catch');
    // The zero-collapse flag is gone from the contract.
    expect(src).not.toContain('balanceError');
    // The channel contract is documented where the data shape lives.
    expect(src).toContain('Error-channel contract');
  });

  it('WalletView gates the full screen on no-data and rides the notice on a refresh failure', () => {
    const src = read(WALLET_VIEW_PATH);
    // The load channel: nothing ever loaded → the full-screen gate.
    expect(src).toContain('if (!data)');
    // The old unconditional nuke is gone.
    expect(src).not.toContain('isError || !data');
    expect(src).not.toContain('balanceError');
    // The refresh channel: retained balances + the inline retry notice.
    expect(src).toContain('Notice');
    expect(src).toContain('Couldn’t refresh your balances');
    expect(src).toContain('last confirmed');
  });

  it('the seller-hub earnings page carries the same split', () => {
    const src = read(EARNINGS_PATH);
    // Load channel only — a populated page never swaps for the gate.
    expect(src).toContain('isError={!data}');
    expect(src).not.toContain('isError || !data');
    // Refresh channel: retained figures + the inline notice.
    expect(src).toContain('Notice');
    expect(src).toContain('Couldn’t refresh your earnings');
  });

  it('the convert and history surfaces carry the same split', () => {
    const convert = read(CONVERT_PATH);
    expect(convert).not.toContain('isError || !data');
    expect(convert).toContain('Couldn’t refresh your wallet');
    const history = read(HISTORY_PATH);
    // The primary-read rule: no data (wallet snapshot, or a live feed with
    // no rows ever retained) is the load channel; a failed refetch over
    // retained rows is the refresh channel.
    expect(history).toContain('primaryReadMissing');
    expect(history).toContain('Couldn’t refresh your activity');
  });

  it('the native reference owns the same split — refreshError beside isError', () => {
    const src = read(NATIVE_HOOK_PATH);
    // The native hook's channel shape this web contract mirrors: isError is
    // the load channel, refreshError the inline-notice channel over
    // last-good balances, and hasLoadedRef decides which one a failure is.
    expect(src).toContain('refreshError');
    expect(src).toContain('hasLoadedRef');
  });
});