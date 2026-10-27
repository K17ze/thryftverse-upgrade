import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store/useStore';
import {
  listUserOrders,
  fetchDailyBreakdown,
  type CommerceUserOrder,
  type DailyBreakdownPoint,
} from '../services/commerceApi';
import { fetchUserListingsFromApi, type ListingApiItem } from '../services/listingsApi';
import { fetchSellerHubOverview, type SellerHubOverview } from '../services/sellerHubApi';
import {
  fetchSellerStandards,
  submitStandardsAppeal,
  type SellerStandards,
  type SubmitStandardsAppealInput,
} from '../services/sellerStandardsApi';
import { fetchImportBatches, type BatchSummaryDTO } from '../services/catalogImportApi';
import { useReturnCaseActivity } from './useReturnCaseActivity';

/** Per-resource fetch lifecycle — replaces the overloaded `data === null` signal. */
export type SellerHubResourceStatus = 'loading' | 'ready' | 'failed';

/**
 * Request identity for one resource, mirroring the identity-epoch pattern in
 * useForYouFeed (FRESH-02): every issued load stamps {key, seq} where `key`
 * is the account identity the load was issued under and `seq` is a monotonic
 * per-resource sequence. A response may commit only while it still holds the
 * latest stamp, so:
 *
 *  - an earlier-issued response resolving after a newer load is discarded
 *    (mount/focus/refresh overlap can never write out of order);
 *  - a response issued under account A can never commit after the identity
 *    moved to account B;
 *  - writes landing after unmount are dropped.
 */
interface RequestStamp {
  key: string | null;
  seq: number;
}

interface GuardedResource<T> {
  data: T | null;
  status: SellerHubResourceStatus;
  issue: (fetcher: () => Promise<T>) => Promise<void>;
}

function useGuardedResource<T>(identity: string | null, label: string): GuardedResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<SellerHubResourceStatus>('loading');
  const reqRef = useRef<RequestStamp>({ key: identity, seq: 0 });
  // Re-arm inside the effect, not just at useRef init: a StrictMode replay or
  // remount runs the cleanup (mounted=false) then re-runs the body, and the
  // guard must come back up or every later commit is dropped silently.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Identity change is the ONLY place committed data is cleared: the old
  // account's data must not linger, and bumping the sequence retires every
  // in-flight request the previous identity issued. Declared inside the
  // hook so it runs before the screen's load effect on an identity render.
  useEffect(() => {
    reqRef.current = { key: identity, seq: reqRef.current.seq + 1 };
    setData(null);
    setStatus('loading');
  }, [identity]);

  // Stable across renders: reads identity/sequence through the ref, so
  // retries and loadAll composition always stamp against the live key.
  const issue = useCallback(
    (fetcher: () => Promise<T>) => {
      const key = reqRef.current.key;
      const seq = ++reqRef.current.seq;
      const canCommit = () =>
        mountedRef.current && reqRef.current.key === key && reqRef.current.seq === seq;
      setStatus('loading');
      // Never rejects — a rejected fetch becomes 'failed' + retained data.
      return Promise.resolve()
        .then(fetcher)
        .then(
          (value) => {
            if (canCommit()) {
              setData(value);
              setStatus('ready');
            }
          },
          (err: unknown) => {
            console.warn(
              `[SellerHub] ${label} fetch failed:`,
              err instanceof Error ? err.message : err
            );
            // Retain last-good data: failure flips only the status, so a
            // failed refresh degrades to an inline retry banner over the
            // stale rail instead of blanking it.
            if (canCommit()) setStatus('failed');
          }
        );
    },
    [label]
  );

  return { data, status, issue };
}

export interface SellerHubResources {
  overview: SellerHubOverview | null;
  importBatches: BatchSummaryDTO[];
  importError: boolean;
  /** Set when the overview fetch fails; with a retained overview it renders
   *  as an inline retry banner, without one it drives the gate's error phase. */
  loadError: boolean;
  sellingOrders: CommerceUserOrder[] | null;
  sellingOrdersStatus: SellerHubResourceStatus;
  ownListings: ListingApiItem[] | null;
  ownListingsStatus: SellerHubResourceStatus;
  dailyPoints: DailyBreakdownPoint[] | null;
  dailyPointsStatus: SellerHubResourceStatus;
  standards: SellerStandards | null;
  standardsStatus: SellerHubResourceStatus;
  /** Load the overview + every rail. Latest-issued-wins per resource. */
  loadAll: () => Promise<void>;
  /** Single-resource reloads — used by each module's inline retry banner. */
  loadOrders: () => Promise<void>;
  loadOwnListings: () => Promise<void>;
  loadDailyPoints: () => Promise<void>;
  loadStandards: () => Promise<void>;
  submitAppeal: (input: SubmitStandardsAppealInput) => Promise<{ appealId: string }>;
}

/**
 * Owns every Seller Hub resource load. Extracted from SellerHubScreen so the
 * commit guards are unit-testable and the screen stays an orchestrator.
 */
export function useSellerHubResources(): SellerHubResources {
  const currentUser = useStore((s) => s.currentUser);
  const userId = currentUser?.id ?? null;

  const orders = useGuardedResource<CommerceUserOrder[]>(userId, 'orders');
  const listings = useGuardedResource<ListingApiItem[]>(userId, 'own listings');
  const daily = useGuardedResource<DailyBreakdownPoint[]>(userId, 'daily breakdown');
  const standardsRes = useGuardedResource<SellerStandards>(userId, 'standards');

  // The overview channel commits three pieces of state together, so it
  // carries its own stamp rather than sharing a GuardedResource.
  const [overview, setOverview] = useState<SellerHubOverview | null>(null);
  const [importBatches, setImportBatches] = useState<BatchSummaryDTO[]>([]);
  const [importError, setImportError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const hubReqRef = useRef<RequestStamp>({ key: userId, seq: 0 });
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    hubReqRef.current = { key: userId, seq: hubReqRef.current.seq + 1 };
    setOverview(null);
    setImportBatches([]);
    setImportError(false);
    setLoadError(false);
  }, [userId]);

  const loadOrders = useCallback(() => {
    if (!userId) return Promise.resolve();
    return orders.issue(async () => (await listUserOrders(userId, { role: 'seller', sort: 'work', limit: 6 })).items);
  }, [userId, orders.issue]);
  const loadOwnListings = useCallback(() => {
    if (!userId) return Promise.resolve();
    return listings.issue(async () => (await fetchUserListingsFromApi(userId, { limit: 6 })).items);
  }, [userId, listings.issue]);
  const loadDailyPoints = useCallback(() => {
    if (!userId) return Promise.resolve();
    return daily.issue(() => fetchDailyBreakdown(userId, '30d'));
  }, [userId, daily.issue]);
  const loadStandards = useCallback(() => {
    if (!userId) return Promise.resolve();
    return standardsRes.issue(() => fetchSellerStandards(userId));
  }, [userId, standardsRes.issue]);

  const loadAll = useCallback(async () => {
    if (!userId) return;
    const key = hubReqRef.current.key;
    const seq = ++hubReqRef.current.seq;
    const canCommit = () =>
      mountedRef.current && hubReqRef.current.key === key && hubReqRef.current.seq === seq;
    // A retry supersedes any previous failed refresh flag immediately; a
    // repeated failure re-raises it on commit.
    setLoadError(false);

    // Fire the rail loads first — each is self-guarded by its own
    // sequence, so whichever loadAll/retry issued last is the only one
    // that can commit, regardless of resolution order.
    const rails = Promise.all([loadOrders(), loadOwnListings(), loadDailyPoints(), loadStandards()]);
    try {
      const [hubOverview, importResult] = await Promise.all([
        fetchSellerHubOverview(),
        // Never rejects — a failed import fetch gets an inline banner,
        // not a screen error.
        fetchImportBatches()
          .then((batches) => ({ batches, error: false }))
          .catch(() => ({ batches: [] as BatchSummaryDTO[], error: true })),
      ]);
      if (canCommit()) {
        setOverview(hubOverview);
        setImportBatches(importResult.batches);
        setImportError(importResult.error);
        setLoadError(false);
      }
    } catch {
      // Retain the last-good overview: only the error flag flips. The gate
      // shows its error phase only when there is no overview to render.
      if (canCommit()) setLoadError(true);
    }
    // Preserve the previous contract: loadAll resolves only after every
    // rail has settled, so the caller's loading flag covers the whole hub.
    await rails;
  }, [userId, loadOrders, loadOwnListings, loadDailyPoints, loadStandards]);

  const submitAppeal = useCallback(
    (input: SubmitStandardsAppealInput) => {
      if (!userId) return Promise.reject(new Error('Not signed in'));
      return submitStandardsAppeal(userId, input);
    },
    [userId]
  );

  // A return case on this account moving while the hub is on screen changes what the
  // hub is showing: the task count, the order the response windows close in, and
  // whether a row in the returns queue is still open at all. The signal is the notice
  // the server already sends to the party who did not act (see
  // useReturnCaseActivity); loadAll is sequence-guarded and silent, so the hub
  // re-derives without blanking or flashing, and a case the seller themselves just
  // moved never triggers this because a notice is never addressed to its author.
  const returnCaseMoved = useReturnCaseActivity();
  const loadAllRef = useRef(loadAll);
  useEffect(() => {
    loadAllRef.current = loadAll;
  }, [loadAll]);
  useEffect(() => {
    if (!returnCaseMoved) return;
    void loadAllRef.current();
  }, [returnCaseMoved]);

  return {
    overview,
    importBatches,
    importError,
    loadError,
    sellingOrders: orders.data,
    sellingOrdersStatus: orders.status,
    ownListings: listings.data,
    ownListingsStatus: listings.status,
    dailyPoints: daily.data,
    dailyPointsStatus: daily.status,
    standards: standardsRes.data,
    standardsStatus: standardsRes.status,
    loadAll,
    loadOrders,
    loadOwnListings,
    loadDailyPoints,
    loadStandards,
    submitAppeal,
  };
}
