'use client';

/**
 * ChatTransactionStrip — port of mobile ChatTransactionStrip: the active
 * order's milestone, deadline/ETA, and one contextual CTA as a flat
 * strip above the message list for marketplace conversations.
 *
 * Data path mirrors native: the viewer's orders (useCommerceOrders —
 * live /users/:id/orders, fixture dataset in fixture mode) are filtered
 * by the thread's linked listing; the most recent match wins. Nothing
 * renders while the read is in flight or when no order exists — the
 * strip never fabricates a milestone (AGENTS.md §11).
 *
 * The strip is a navigation surface, not a mutation surface: every CTA
 * deep-links to the route that owns the action (order detail, the
 * order-bound checkout resume, or the review composer) — the same
 * destinations the order detail actions use.
 */

import Link from 'next/link';
import { useMemo } from 'react';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import type { CommerceUserOrderApi } from '@/lib/api/mappers';
import {
  useCommerceOrders,
  useCommerceOrderRows,
} from '@/lib/hooks/queries';
import { useSession } from '@/lib/session/SessionProvider';
import { orderEnrichmentFor } from '@/lib/data/fixtures-commerce';
import {
  humaniseStatus,
  isTerminalStatus,
  needsAction,
  normaliseOrderStatus,
  resolveCapabilities,
  type OrderAction,
} from '@/components/orders/orderCapabilities';

const LIVE = DATA_MODE === 'live';

/** Action → (label, icon, href). Mirrors the native ACTION_PRESENTATION
 *  map — web dispatch/receipt/review live on the order routes, so the
 *  destinations differ while the trigger grammar is identical. */
const ACTION_PRESENTATION: Record<
  OrderAction,
  { label: string; icon: AppIconName; href: (orderId: string) => string }
> = {
  pay: { label: 'View order', icon: 'card', href: (id) => `/orders/${id}` },
  dispatch: { label: 'Dispatch', icon: 'box', href: (id) => `/orders/${id}` },
  propose_extension: { label: 'View order', icon: 'clock', href: (id) => `/orders/${id}` },
  respond_extension: { label: 'View order', icon: 'clock', href: (id) => `/orders/${id}` },
  confirm_delivery: { label: 'Check item', icon: 'check', href: (id) => `/orders/${id}` },
  cancel: { label: 'View order', icon: 'closeCircle', href: (id) => `/orders/${id}` },
  report_issue: { label: 'Report issue', icon: 'flag', href: (id) => `/orders/${id}` },
  view_resolution: { label: 'View order', icon: 'shieldCheck', href: (id) => `/orders/${id}` },
  leave_review: { label: 'Check item', icon: 'star', href: (id) => `/review/${id}` },
  view_review: { label: 'View order', icon: 'star', href: (id) => `/orders/${id}` },
  view_receipt: { label: 'View order', icon: 'receipt', href: (id) => `/orders/${id}/receipt` },
  track_order: { label: 'Track parcel', icon: 'location', href: (id) => `/orders/${id}` },
  inspect: { label: 'Check item', icon: 'check', href: (id) => `/orders/${id}` },
  contact: { label: 'View order', icon: 'chat', href: (id) => `/orders/${id}` },
};

export function ChatTransactionStrip({ listingId }: { listingId: string }) {
  const { user } = useSession();
  const viewerId = user?.id ?? '';
  const { data: orders, isLoading } = useCommerceOrders();
  const { data: rows } = useCommerceOrderRows();

  // The native strip takes the first match off a newest-first page —
  // the orders payload rides the same ordering here.
  const order = useMemo(
    () => (orders ?? []).find((o) => o.listingId === listingId) ?? null,
    [orders, listingId],
  );
  const rowById = useMemo(() => {
    const map = new Map<string, CommerceUserOrderApi>();
    for (const r of rows ?? []) map.set(r.id, r);
    return map;
  }, [rows]);

  if (isLoading || !order) return null;

  const normalised = normaliseOrderStatus(order.status);
  const terminal = isTerminalStatus(normalised);
  const statusLabel = humaniseStatus(order.status);
  const isSeller = order.sellerId === viewerId;
  const role = isSeller ? 'seller' : 'buyer';
  const isNeedsAction = needsAction(order.status, role);

  // The canonical capability resolver owns which action is legal for
  // this (status, role) pair — same consumption contract as the orders
  // list rows: live wire flags where the server projects them, fixture
  // enrichment in fixture mode.
  const row = rowById.get(order.id);
  const enr = LIVE ? null : orderEnrichmentFor(order.id);
  const rc = enr?.returnCase ?? null;
  const capabilities = resolveCapabilities({
    status: order.status,
    role,
    hasOpenResolution:
      row?.hasOpenResolution === true ||
      (rc != null && rc.status !== 'closed' && rc.status !== 'refund_confirmed'),
    hasReview: row?.hasReview ?? enr?.hasReview === true,
    hasTracking: Boolean(order.trackingNumber) || (enr?.trackingEvents?.length ?? 0) > 0,
    fulfilmentSnapshot: order.fulfilmentSnapshot ?? enr?.fulfilmentSnapshot ?? null,
    shipByDate: order.shipByDate ?? enr?.shipByDate ?? null,
    dispatchExtension:
      enr?.dispatchExtension !== undefined
        ? enr.dispatchExtension
        : (order.dispatchExtension ?? null),
  });

  // Ship-by deadline for the seller — the resolver output already folds
  // accepted dispatch extensions.
  const shipByDate = capabilities.shipByDate;
  const shipByDaysLeft = shipByDate
    ? Math.ceil((new Date(shipByDate).getTime() - Date.now()) / (24 * 60 * 60 * 1000))
    : null;
  const shipByOverdue = shipByDaysLeft != null && shipByDaysLeft < 0;
  const etaWindow = capabilities.etaWindow;

  const deadlineLabel = (() => {
    if (terminal) return null;
    if (isSeller && normalised === 'paid' && shipByDate) {
      if (shipByOverdue) return 'Overdue — dispatch now';
      if (shipByDaysLeft === 0) return 'Dispatch today';
      if (shipByDaysLeft === 1) return 'Ship tomorrow';
      return `Ship by ${new Date(shipByDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
    }
    if (
      !isSeller &&
      etaWindow &&
      (normalised === 'shipped' ||
        normalised === 'in transit' ||
        normalised === 'out for delivery')
    ) {
      return `ETA ${etaWindow}`;
    }
    return null;
  })();

  // Status tone — the resolver's tone grammar wins; the legacy
  // normalised check is the fallback, same as native.
  const toneClass = (() => {
    switch (capabilities.statusTone) {
      case 'danger':
        return 'text-danger-text';
      case 'success':
        return 'text-success-text';
      case 'muted':
        return 'text-text-muted';
      case 'pending':
        return 'text-warning-text';
      default:
        return normalised === 'paid' ||
          normalised === 'shipped' ||
          normalised === 'in transit' ||
          normalised === 'out for delivery'
          ? 'text-brand'
          : 'text-text-primary';
    }
  })();
  const dotClass = (() => {
    switch (capabilities.statusTone) {
      case 'danger':
        return 'bg-danger-text';
      case 'success':
        return 'bg-success-text';
      case 'muted':
        return 'bg-text-muted';
      case 'pending':
        return 'bg-warning-text';
      default:
        return normalised === 'paid' ||
          normalised === 'shipped' ||
          normalised === 'in transit' ||
          normalised === 'out for delivery'
          ? 'bg-brand'
          : 'bg-text-primary';
    }
  })();

  const cta = (() => {
    if (terminal || !capabilities.primaryAction) return null;
    return ACTION_PRESENTATION[capabilities.primaryAction];
  })();
  const href = cta ? cta.href(order.id) : `/orders/${order.id}`;

  return (
    <Link
      href={href}
      aria-label={`Order ${statusLabel}${deadlineLabel ? `, ${deadlineLabel}` : ''}${cta ? `, ${cta.label}` : ''}`}
      className={`pressable flex min-h-11 shrink-0 items-center gap-2.5 border-b border-border px-3 py-2 md:px-4 ${
        isNeedsAction ? 'bg-brand-subtle' : 'bg-background'
      }`}
    >
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-meta font-medium ${toneClass}`}>
          {statusLabel}
        </span>
        {deadlineLabel ? (
          <span
            className={`block truncate text-meta ${
              shipByOverdue ? 'text-danger-text' : 'text-text-secondary'
            }`}
          >
            {deadlineLabel}
          </span>
        ) : null}
      </span>
      {cta ? (
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border border-brand px-2 py-1">
          <Icon name={cta.icon} size={12} className="text-brand" />
          <span className="text-meta font-medium text-brand">{cta.label}</span>
        </span>
      ) : null}
      <Icon name="forward" size={14} className="shrink-0 text-text-muted" />
    </Link>
  );
}
