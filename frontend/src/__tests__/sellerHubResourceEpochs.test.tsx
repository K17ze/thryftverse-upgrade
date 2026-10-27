/**
 * Regression tests for R7 (P1) — Seller Hub resource requests committing
 * stale results (`useSellerHubResources`).
 *
 * The pre-fix screen wrote every resource through independent setters with a
 * mounted flag that only protected `setIsLoading`, so an earlier request could
 * overwrite a later result and an account-A response could land in account-B
 * state. Post-fix every load carries a {key, seq} stamp — key = account
 * identity, seq = monotonic per-resource sequence — and only the latest stamp
 * may commit:
 *
 *  - a delayed old-refresh response resolving after a newer load is dropped;
 *  - a response issued under account A can never commit after the identity
 *    moved to account B (and B's retry issues under B's userId);
 *  - a failed refresh flips only the status — last-good data is retained and
 *    the retry is scoped to the failed resource, never a whole-hub blank.
 *
 * These tests FAIL on the pre-fix screen wiring.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Service mocks — one hoisted vi.fn per fetch the hook issues ──
const mocks = vi.hoisted(() => ({
  listUserOrders: vi.fn(),
  fetchDailyBreakdown: vi.fn(),
  fetchUserListingsFromApi: vi.fn(),
  fetchSellerHubOverview: vi.fn(),
  fetchSellerStandards: vi.fn(),
  submitStandardsAppeal: vi.fn(),
  fetchImportBatches: vi.fn(),
}));
vi.mock('../services/commerceApi', () => ({
  listUserOrders: mocks.listUserOrders,
  fetchDailyBreakdown: mocks.fetchDailyBreakdown,
}));
vi.mock('../services/listingsApi', () => ({
  fetchUserListingsFromApi: mocks.fetchUserListingsFromApi,
}));
vi.mock('../services/sellerHubApi', () => ({
  fetchSellerHubOverview: mocks.fetchSellerHubOverview,
}));
vi.mock('../services/sellerStandardsApi', () => ({
  fetchSellerStandards: mocks.fetchSellerStandards,
  submitStandardsAppeal: mocks.submitStandardsAppeal,
}));
vi.mock('../services/catalogImportApi', () => ({
  fetchImportBatches: mocks.fetchImportBatches,
}));

// ── Store mock — a mutable bag the test edits to simulate account switches ──
const storeState = vi.hoisted(() => ({
  currentUser: { id: 'user-a' } as { id: string } | null,
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof storeState) => unknown) => selector(storeState);
  useStore.getState = () => storeState;
  return { useStore };
});

import { useSellerHubResources } from '../hooks/useSellerHubResources';

// ── The returns signal — a value the test flips to simulate a notice arriving ──
// Mocked at the seam on purpose: what this file guards is that the hub re-derives
// when a return case on the account moved elsewhere, not how the notice is read.
// (interpretReturnCaseNotice carries its own guards in
// __tests__/orderLifecycleContracts.test.ts.)
type ReturnCaseNotice = {
  returnCaseId: string;
  orderId: string | null;
  status: string | null;
  requiresAction: boolean | null;
};
const returnsSignal = vi.hoisted(() => ({ current: null as ReturnCaseNotice | null }));
vi.mock('../hooks/useReturnCaseActivity', () => ({
  useReturnCaseActivity: () => returnsSignal.current,
}));

type HookValue = ReturnType<typeof useSellerHubResources>;

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

let latest!: HookValue;
const Probe = () => {
  latest = useSellerHubResources();
  return null;
};

const mount = async () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe />);
  });
  return renderer;
};

const orderPage = (ids: string[]) => ({ items: ids.map((id) => ({ id }) as never) });
const listingPage = (ids: string[]) => ({ items: ids.map((id) => ({ id }) as never) });
const overviewOf = (tag: string) => ({ tag } as never);
const standardsOf = (tag: string) => ({ tag } as never);

describe('useSellerHubResources — per-resource request epochs (R7)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    storeState.currentUser = { id: 'user-a' };
    // Default resolutions so loadAll's rail fan-out settles unless a test
    // layers a deferred/rejection on top with mockImplementationOnce.
    mocks.listUserOrders.mockResolvedValue(orderPage([]));
    mocks.fetchUserListingsFromApi.mockResolvedValue(listingPage([]));
    mocks.fetchDailyBreakdown.mockResolvedValue([]);
    mocks.fetchSellerStandards.mockResolvedValue(standardsOf('std'));
    mocks.fetchImportBatches.mockResolvedValue([]);
    mocks.fetchSellerHubOverview.mockResolvedValue(overviewOf('ov-default'));
    mocks.submitStandardsAppeal.mockResolvedValue({ ok: true });
  });

  it('drops a delayed old-refresh response that resolves after a newer load', async () => {
    const dOld = deferred<unknown>();
    const dNew = deferred<unknown>();
    mocks.listUserOrders
      .mockImplementationOnce(() => dOld.promise)
      .mockImplementationOnce(() => dNew.promise);
    const renderer = await mount();

    // Mount load, then a refresh issued while it is still in flight.
    let pOld!: Promise<void>;
    let pNew!: Promise<void>;
    await act(async () => {
      pOld = latest.loadOrders();
    });
    await act(async () => {
      pNew = latest.loadOrders();
    });

    // Newer load resolves first and commits.
    const newer = orderPage(['new-1', 'new-2']);
    await act(async () => {
      dNew.resolve(newer);
      await pNew;
    });
    expect(latest.sellingOrders).toBe(newer.items);
    expect(latest.sellingOrdersStatus).toBe('ready');

    // The stale load resolves last — every write from it is dead.
    await act(async () => {
      dOld.resolve(orderPage(['stale']));
      await pOld;
    });
    expect(latest.sellingOrders).toBe(newer.items);
    expect(latest.sellingOrdersStatus).toBe('ready');

    act(() => renderer.unmount());
  });

  it('a stale failure cannot flip status after a newer load committed', async () => {
    const dOld = deferred<unknown>();
    mocks.listUserOrders
      .mockImplementationOnce(() => dOld.promise)
      .mockImplementationOnce(() => Promise.resolve(orderPage(['kept'])));
    const renderer = await mount();

    let pOld!: Promise<void>;
    await act(async () => {
      pOld = latest.loadOrders();
    });
    await act(async () => {
      await latest.loadOrders();
    });
    expect(latest.sellingOrdersStatus).toBe('ready');

    // The superseded request rejects late — it must not mark the rail failed.
    await act(async () => {
      dOld.reject(new Error('stale failure'));
      await pOld;
    });
    expect(latest.sellingOrdersStatus).toBe('ready');
    expect(latest.sellingOrders).toEqual([{ id: 'kept' }]);

    act(() => renderer.unmount());
  });

  it('never commits an account-A response after the identity moved to B', async () => {
    const dA = deferred<unknown>();
    const dB = deferred<unknown>();
    mocks.listUserOrders
      .mockImplementationOnce(() => dA.promise)
      .mockImplementationOnce(() => dB.promise);
    const renderer = await mount();

    let pA!: Promise<void>;
    await act(async () => {
      pA = latest.loadOrders();
    });
    expect(mocks.listUserOrders).toHaveBeenLastCalledWith('user-a', { role: 'seller', sort: 'work', limit: 6 });

    // Account switch: the identity effect clears A's data and retires every
    // in-flight stamp A issued.
    storeState.currentUser = { id: 'user-b' };
    await act(async () => {
      renderer.update(<Probe />);
    });
    expect(latest.sellingOrders).toBeNull();
    expect(latest.sellingOrdersStatus).toBe('loading');

    // The retry/load under B issues against the LIVE identity, not the one
    // captured when the screen first mounted.
    let pB!: Promise<void>;
    await act(async () => {
      pB = latest.loadOrders();
    });
    expect(mocks.listUserOrders).toHaveBeenLastCalledWith('user-b', { role: 'seller', sort: 'work', limit: 6 });

    const bOrders = orderPage(['b-1']);
    await act(async () => {
      dB.resolve(bOrders);
      await pB;
    });
    expect(latest.sellingOrders).toBe(bOrders.items);

    // A's slow response lands last — it belongs to a dead identity.
    await act(async () => {
      dA.resolve(orderPage(['a-stale']));
      await pA;
    });
    expect(latest.sellingOrders).toBe(bOrders.items);
    expect(latest.sellingOrdersStatus).toBe('ready');

    act(() => renderer.unmount());
  });

  it('never commits an account-A overview after the identity moved to B', async () => {
    const dA = deferred<unknown>();
    const dB = deferred<unknown>();
    mocks.fetchSellerHubOverview
      .mockImplementationOnce(() => dA.promise)
      .mockImplementationOnce(() => dB.promise);
    const renderer = await mount();

    let pA!: Promise<void>;
    await act(async () => {
      pA = latest.loadAll();
    });

    storeState.currentUser = { id: 'user-b' };
    await act(async () => {
      renderer.update(<Probe />);
    });
    expect(latest.overview).toBeNull();

    let pB!: Promise<void>;
    await act(async () => {
      pB = latest.loadAll();
    });
    // B's load re-issues the rails under B's identity too.
    expect(mocks.listUserOrders).toHaveBeenLastCalledWith('user-b', { role: 'seller', sort: 'work', limit: 6 });

    const ovB = overviewOf('ov-b');
    await act(async () => {
      dB.resolve(ovB);
      await pB;
    });
    expect(latest.overview).toBe(ovB);

    await act(async () => {
      dA.resolve(overviewOf('ov-a'));
      await pA;
    });
    expect(latest.overview).toBe(ovB);
    expect(latest.loadError).toBe(false);

    act(() => renderer.unmount());
  });

  it('retains last-good data on a failed refresh and recovers via scoped retry', async () => {
    const renderer = await mount();

    const good = orderPage(['good-1']);
    mocks.listUserOrders.mockImplementationOnce(() => Promise.resolve(good));
    await act(async () => {
      await latest.loadOrders();
    });
    expect(latest.sellingOrders).toBe(good.items);
    expect(latest.sellingOrdersStatus).toBe('ready');

    // Refresh fails — data stays, only the status flips to 'failed'.
    mocks.listUserOrders.mockImplementationOnce(() => Promise.reject(new Error('network down')));
    await act(async () => {
      await latest.loadOrders();
    });
    expect(latest.sellingOrders).toBe(good.items);
    expect(latest.sellingOrdersStatus).toBe('failed');

    // The scoped retry touches ONLY the failed resource — no other fetcher
    // fires, so a single-rail failure can never fan out into a hub reload.
    const callsBefore = {
      listings: mocks.fetchUserListingsFromApi.mock.calls.length,
      daily: mocks.fetchDailyBreakdown.mock.calls.length,
      standards: mocks.fetchSellerStandards.mock.calls.length,
      overview: mocks.fetchSellerHubOverview.mock.calls.length,
    };
    const better = orderPage(['better-1']);
    mocks.listUserOrders.mockImplementationOnce(() => Promise.resolve(better));
    await act(async () => {
      await latest.loadOrders();
    });
    expect(latest.sellingOrders).toBe(better.items);
    expect(latest.sellingOrdersStatus).toBe('ready');
    expect(mocks.fetchUserListingsFromApi.mock.calls.length).toBe(callsBefore.listings);
    expect(mocks.fetchDailyBreakdown.mock.calls.length).toBe(callsBefore.daily);
    expect(mocks.fetchSellerStandards.mock.calls.length).toBe(callsBefore.standards);
    expect(mocks.fetchSellerHubOverview.mock.calls.length).toBe(callsBefore.overview);

    act(() => renderer.unmount());
  });

  it('keeps the last-good overview behind loadError when a hub refresh fails', async () => {
    const ovFirst = overviewOf('ov-first');
    mocks.fetchSellerHubOverview.mockImplementationOnce(() => Promise.resolve(ovFirst));
    const renderer = await mount();

    await act(async () => {
      await latest.loadAll();
    });
    expect(latest.overview).toBe(ovFirst);
    expect(latest.loadError).toBe(false);

    // Overview refresh fails — the committed overview stays on screen and
    // only the error flag flips (inline retry banner, not a blank gate).
    mocks.fetchSellerHubOverview.mockImplementationOnce(() =>
      Promise.reject(new Error('overview down'))
    );
    await act(async () => {
      await latest.loadAll();
    });
    expect(latest.overview).toBe(ovFirst);
    expect(latest.loadError).toBe(true);

    // Retry clears the flag on issue and re-commits on success.
    const ovSecond = overviewOf('ov-second');
    mocks.fetchSellerHubOverview.mockImplementationOnce(() => Promise.resolve(ovSecond));
    await act(async () => {
      await latest.loadAll();
    });
    expect(latest.overview).toBe(ovSecond);
    expect(latest.loadError).toBe(false);

    act(() => renderer.unmount());
  });

  it('a failed import-batch fetch degrades to importError without failing the hub', async () => {
    mocks.fetchImportBatches.mockImplementationOnce(() => Promise.reject(new Error('imports down')));
    const renderer = await mount();

    await act(async () => {
      await latest.loadAll();
    });
    expect(latest.overview).toEqual(overviewOf('ov-default'));
    expect(latest.loadError).toBe(false);
    expect(latest.importError).toBe(true);
    expect(latest.importBatches).toEqual([]);

    act(() => renderer.unmount());
  });

  it('drops commits landing after unmount', async () => {
    const d = deferred<unknown>();
    mocks.listUserOrders.mockImplementationOnce(() => d.promise);
    const renderer = await mount();

    let p!: Promise<void>;
    await act(async () => {
      p = latest.loadOrders();
    });
    act(() => renderer.unmount());

    // Resolves without throwing; the mounted guard swallows the commit.
    await act(async () => {
      d.resolve(orderPage(['post-unmount']));
      await p;
    });
    await expect(p).resolves.toBeUndefined();
  });
});

/**
 * The hub's returns queue, its task count and the order its response windows close
 * in are all derived from the same overview read. A buyer accepting a remedy or
 * withdrawing a claim from their own device changes all three while the seller is
 * looking at them. Refresh-on-focus covers the seller who left and came back; this
 * covers the seller who stayed.
 */
describe('useSellerHubResources — a return case moved elsewhere re-derives the hub', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    storeState.currentUser = { id: 'user-a' };
    returnsSignal.current = null;
    mocks.listUserOrders.mockResolvedValue(orderPage([]));
    mocks.fetchUserListingsFromApi.mockResolvedValue(listingPage([]));
    mocks.fetchDailyBreakdown.mockResolvedValue([]);
    mocks.fetchSellerStandards.mockResolvedValue(standardsOf('std'));
    mocks.fetchImportBatches.mockResolvedValue([]);
    mocks.fetchSellerHubOverview.mockResolvedValue(overviewOf('ov-default'));
    mocks.submitStandardsAppeal.mockResolvedValue({ ok: true });
  });

  it('re-reads the overview when a return case on the account moves', async () => {
    const renderer = await mount();
    // The hub's loads are issued by the screen on focus, not by the hook on mount —
    // so the baseline is one deliberate loadAll, exactly as the screen issues it.
    await act(async () => {
      await latest.loadAll();
    });
    const afterInitial = mocks.fetchSellerHubOverview.mock.calls.length;
    expect(afterInitial).toBe(1);

    returnsSignal.current = {
      returnCaseId: 'rc-1',
      orderId: 'o-1',
      status: 'approved',
      requiresAction: false,
    };
    await act(async () => {
      renderer.update(<Probe />);
    });

    expect(mocks.fetchSellerHubOverview.mock.calls.length).toBeGreaterThan(afterInitial);
    expect(latest.overview).toEqual(overviewOf('ov-default'));

    act(() => renderer.unmount());
  });

  it('a signal that names no case asks the hub for nothing', async () => {
    const renderer = await mount();
    await act(async () => {
      await latest.loadAll();
    });
    const afterInitial = mocks.fetchSellerHubOverview.mock.calls.length;
    expect(afterInitial).toBe(1);

    await act(async () => {
      returnsSignal.current = null;
      renderer.update(<Probe />);
      renderer.update(<Probe />);
    });

    expect(mocks.fetchSellerHubOverview.mock.calls.length).toBe(afterInitial);

    act(() => renderer.unmount());
  });
});
