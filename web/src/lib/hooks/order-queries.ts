'use client';

/**
 * Order-detail queries — the single-order read the order surfaces own.
 *
 * GET /orders/:id is the truth for one order. The list endpoint is
 * paginated (limit 100), so resolving a detail page by list-find
 * fabricated "Order not found" for any order outside the fetched page —
 * a deep link to a real order must never depend on what a list page
 * happened to load.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { data, DATA_MODE } from '@/lib/api/client';
import * as commerceService from '@/lib/api/services/commerce';
import { useSessionIdentity } from '@/lib/session/SessionProvider';
import { allCommerceOrders, orderEnrichmentFor } from '@/lib/data/fixtures-commerce';
import type { CommerceOrder, OrderAuthentication, OrderSaleReceipt } from '@/lib/contracts/domain';
import type { OrderVerificationRecord } from '@/lib/contracts/verification';
import type { OrderLedgerEntry } from '../../../../packages/contracts/orders';
import { isTerminalStatus } from '@/components/orders/orderCapabilities';

// Native polling cadence (frontend/src/hooks/orders/useOrderDetail.ts):
// orders keep refreshing after payment — carrier scans, return cases and
// extensions move server-side — 30s while live, 300s once terminal.
const LIVE_POLL_MS = 30_000;
const TERMINAL_POLL_MS = 300_000;

/**
 * The order itself — live reads GET /orders/:id (404 folds to null, the
 * verdict); fixture mode resolves the same composed session set the
 * orders list reads, so locally created orders resolve identically on
 * both surfaces.
 *
 * Live mode polls on the native cadence: every 30s while the order can
 * still move, every 300s after a terminal status. Fixture rows only move
 * on local writes (which invalidate explicitly), so they never poll.
 */
export function useOrder(orderId: string) {
  const { user } = useSessionIdentity();
  return useQuery<CommerceOrder | null>({
    queryKey: ['order', orderId],
    // Member-scoped — the detail page renders its own sign-in wall for
    // guests; an empty id is a not-yet-resolved route param.
    enabled: Boolean(orderId) && (DATA_MODE !== 'live' || Boolean(user)),
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        return commerceService.fetchOrderById(orderId, signal);
      }
      const base = await data.orders(signal);
      return allCommerceOrders(base).find((o) => o.id === orderId) ?? null;
    },
    refetchInterval:
      DATA_MODE === 'live'
        ? (query) => {
            // A resolved null is the 404 verdict — stable, stop polling.
            if (query.state.data === null) return false;
            const status = query.state.data?.status;
            return status && isTerminalStatus(status)
              ? TERMINAL_POLL_MS
              : LIVE_POLL_MS;
          }
        : undefined,
  });
}

/**
 * GET /orders/:id/authentication — the live verification-pipeline read.
 * The pipeline is Redis-backed and ephemeral: `request_pending` is the
 * honest state for "the durable flag exists but no pipeline record is
 * live yet" — it is never presented as a check already running.
 *
 * Fixture mode resolves the session enrichment so locally requested
 * verification round-trips identically.
 */
export function useOrderAuthentication(orderId: string) {
  const { user } = useSessionIdentity();
  return useQuery<OrderAuthentication | null>({
    queryKey: ['order', orderId, 'authentication'],
    enabled: Boolean(orderId) && (DATA_MODE !== 'live' || Boolean(user)),
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        return commerceService.fetchOrderAuthentication(orderId, signal);
      }
      return orderEnrichmentFor(orderId).authentication ?? null;
    },
    // Pipeline transitions are server-driven — ride the same cadence as
    // the order read while the check can still move; a terminal verdict
    // drops to the slow lane and 'not_requested' stops polling entirely.
    refetchInterval:
      DATA_MODE === 'live'
        ? (query) => {
            const status = query.state.data?.status;
            if (status === 'not_requested') return false;
            if (
              status === 'authenticated' ||
              status === 'counterfeit' ||
              status === 'inconclusive' ||
              status === 'cancelled'
            ) {
              return TERMINAL_POLL_MS;
            }
            return LIVE_POLL_MS;
          }
        : undefined,
  });
}

/**
 * GET /orders/:id/verification — the durable VerificationRecord (O3).
 * Distinct from useOrderAuthentication: the pipeline read is ephemeral
 * Redis scratch; this is the produced artefact both parties can rely on.
 * `null` is honest absence — the report renders nothing.
 *
 * Fixture mode resolves the enrichment seam (`OrderEnrichment.verification`)
 * — no fixture authors QC records, so fixture orders resolve null and the
 * report stays hidden rather than demoing a fabricated verdict.
 *
 * `pollWhileAbsent` keeps a slow poll while a record is expected
 * (order.verificationRequested is true but the record hasn't landed yet —
 * e.g. created asynchronously on older backends). `expected` gates the
 * live read entirely on the durable orders.verification_requested flag —
 * a record can only exist for a flagged order, so unflagged orders never
 * issue the request (the route may be absent on pre-migration backends).
 */
export function useOrderVerification(
  orderId: string,
  options?: { expected?: boolean; pollWhileAbsent?: boolean },
) {
  const { user } = useSessionIdentity();
  const expected = options?.expected === true;
  return useQuery<OrderVerificationRecord | null>({
    queryKey: ['order', orderId, 'verification'],
    enabled:
      Boolean(orderId) &&
      (DATA_MODE !== 'live' || (expected && Boolean(user))),
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        return commerceService.fetchOrderVerification(orderId, signal);
      }
      return orderEnrichmentFor(orderId).verification ?? null;
    },
    refetchInterval:
      DATA_MODE === 'live'
        ? (query) => {
            const status = query.state.data?.status;
            if (status == null) {
              return options?.pollWhileAbsent ? LIVE_POLL_MS : false;
            }
            if (status === 'verified' || status === 'rejected' || status === 'cancelled') {
              return TERMINAL_POLL_MS;
            }
            return LIVE_POLL_MS;
          }
        : undefined,
  });
}

/**
 * GET /orders/:id/sale-receipt — the live-sale "video receipt" (W28-A).
 * Party-gated server-side; `null` is the honest verdict for an order that
 * was not a live sale (the section stays hidden).
 *
 * Fixture mode resolves the authored enrichment receipt and marks it
 * `isPreview` — the simulated receipt is always labelled, never passed
 * off as a real clip. No polling: the clip's lifecycle moves with the
 * session, not the order.
 */
export function useOrderSaleReceipt(orderId: string) {
  const { user } = useSessionIdentity();
  return useQuery<OrderSaleReceipt | null>({
    queryKey: ['order', orderId, 'sale-receipt'],
    enabled: Boolean(orderId) && (DATA_MODE !== 'live' || Boolean(user)),
    queryFn: async ({ signal }) => {
      if (DATA_MODE === 'live') {
        return commerceService.fetchOrderSaleReceipt(orderId, signal);
      }
      const receipt = orderEnrichmentFor(orderId).saleReceipt ?? null;
      return receipt ? { ...receipt, isPreview: true } : null;
    },
  });
}

/**
 * GET /orders/:orderId/ledger — the order's posted money-movement legs
 * (buyer charge / escrow release / refund reversals; participant-gated
 * server-side). `null` is the absence verdict (gated 403/404 or a failed
 * first read) — the Money movement section stays hidden rather than
 * inventing movements; an array, even empty, is the projection having
 * answered (see orderMoneyMovementVisible for the mount rule).
 *
 * The read rides the order's own refresh cycle so a refund or an escrow
 * release posted mid-session lands here without a re-mount (§37.6 — the
 * mutation propagates to its full surface set): order mutations invalidate
 * the ['order', orderId] prefix this key sits under, window focus re-reads
 * it (the ['order'] focus family), and the poll cadence mirrors the order
 * read's — 30s while the order can still move, 300s once terminal.
 * Fixture mode has no ledger projection; the query stays disabled and the
 * section renders nothing.
 */
export function useOrderLedger(orderId: string) {
  const { user } = useSessionIdentity();
  const queryClient = useQueryClient();
  return useQuery<OrderLedgerEntry[] | null>({
    queryKey: ['order', orderId, 'ledger'],
    enabled: DATA_MODE === 'live' && Boolean(orderId) && Boolean(user),
    queryFn: async ({ signal }) => commerceService.fetchOrderLedger(orderId, signal),
    refetchInterval: () => {
      const status = queryClient.getQueryData<CommerceOrder | null>(['order', orderId])?.status;
      return status && isTerminalStatus(status) ? TERMINAL_POLL_MS : LIVE_POLL_MS;
    },
  });
}
