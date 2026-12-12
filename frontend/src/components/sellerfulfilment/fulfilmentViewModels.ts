import type { CommerceOrder } from '../../services/commerceApi';
import type { DispatchExtension, FulfilmentSnapshot } from '../orders/orderCapabilities';
import { namespaceT } from '../../i18n/i18n';
import { resolveEscrowReleaseState } from '../../utils/orderDetailLogic';
// Money is held from 'paid' until the trade settles — the in-transit half of
// that is the shared vocabulary's answer, not a list kept here.
import { isInTransitStatus } from '../../../../packages/domain/orderStatus';
import { resolveDispatchDeadline, resolveEtaWindow } from '../../../../packages/domain/orderCapabilities';

/**
 * Pure view-model derivations for SellerFulfilmentScreen.
 *
 * Ship-by deadline is server truth only — no client-invented fallback.
 * If the server hasn't provided a deadline we return null and the UI
 * shows "Deadline unavailable" rather than inventing one.
 */

// Carriers offered only for MANUAL shipping (when the buyer did NOT purchase
// an integrated service). For integrated purchases, the buyer-selected
// service is shown and the picker is suppressed.
export const MANUAL_CARRIERS = [
  'Royal Mail',
  'DPD',
  'Evri',
  'Yodel',
  'UPS',
  'DHL',
  'FedEx',
];

export function formatShipByDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/**
 * Whole calendar days until a dispatch deadline.
 *
 * Delegates to resolveDispatchDeadline. The local version was a rolling 24-hour
 * clock (`Math.ceil` over an instant difference), so a deadline at 09:00 read as
 * "1 day left" at 09:01 and flipped to "today" eleven hours later while the
 * seller was still looking at the same order — and the orders list measured it a
 * different way at its own render time. A deadline is a date, so it counts in
 * dates.
 */
export function daysUntil(iso: string | null | undefined): number | null {
  return resolveDispatchDeadline({ shipByDate: iso })?.daysLeft ?? null;
}

/**
 * Ship-by deadline is server truth only.
 * No client-invented fallback. If the server hasn't provided a deadline,
 * we return null and show "Deadline unavailable" rather than inventing one.
 */
export function getShipByDate(order: CommerceOrder): string | null {
  if (order.shipByDate) return order.shipByDate;
  const snap = order.fulfilmentSnapshot;
  if (snap?.shipByDate) return snap.shipByDate;
  return null;
}

/**
 * Human-readable ETA window ("2–3 days", "1 day") for the seller's fulfilment
 * panel.
 *
 * This used to build English text with a template literal — `2–3 days`,
 * untranslated in every locale, on the screen a seller opens to dispatch — while
 * the same file localised its escrow footnote two functions below it. The window
 * now resolves through `resolveEtaWindow` (packages/domain/orderCapabilities),
 * the rule the buyer's detail screen and the order capabilities projection use,
 * and is worded with `orders.eta.window.*`, the ETA vocabulary every supported
 * locale carries. A seller shipping one order now sees the same window the buyer
 * does, in their own language.
 */
export function formatEtaWindow(snapshot: FulfilmentSnapshot | null): string | null {
  const window = resolveEtaWindow({
    minDays: snapshot?.etaMinDays,
    maxDays: snapshot?.etaMaxDays,
  });
  if (!window) return null;
  const translate = namespaceT('orders');
  return window.kind === 'range'
    ? translate('eta.window.range', { min: window.minDays, max: window.maxDays })
    : translate('eta.window.day', { count: window.days });
}

/**
 * The single "Ship by …" line in the item header, urgency copy included.
 *
 * Every sentence here is catalogue copy. This function used to compose English
 * fragments with template literals — 'Dispatch deadline unavailable', 'Past
 * deadline · …', 'today', 'N days left' — none of which appeared in any non-
 * English locale, on the screen a seller opens to dispatch. The base line uses
 * `orders.list.deadlineBy`, which all 13 catalogues carry, and the urgency states
 * use the same keys the orders list already ships.
 */
export function formatShipByLine(
  shipByLabel: string | null,
  shipByDaysLeft: number | null,
  shipByOverdue: boolean,
): string {
  const t = namespaceT('orders');
  if (!shipByLabel) return t('list.deadlineUnavailable');
  if (shipByOverdue) return t('list.deadlineOverdue');
  if (shipByDaysLeft === 0) return t('list.deadlineToday');
  if (shipByDaysLeft === 1) return t('list.deadlineTomorrow', { date: shipByLabel });
  return t('list.deadlineBy', { date: shipByLabel });}

/** The order payload only surfaces the latest PENDING extension. */
export function getPendingExtension(order: CommerceOrder | null): DispatchExtension | null {
  return order?.dispatchExtension?.status === 'pending'
    ? order.dispatchExtension
    : null;
}

/**
 * Escrow footnote on the seller's fulfilment panel: one quiet line, shown only
 * while this order's money is stated as still held. No invented countdown, no
 * decorative panel, no "safely held" narrative.
 *
 * The line comes from the same resolver the buyer's banners use, over the facts
 * GET /orders/:orderId projects in the statement that loads the order
 * (resolveEscrowReleaseState; backend src/lib/escrowRelease.ts). It used to count
 * `estimatedReleaseAt` against the device clock — which, on this route, meant it
 * never rendered at all: `escrow_release_scheduled_at` is written when the parcel
 * is delivered (index.ts:6424), and the only statuses this panel calls held are
 * paid and shipped, so `estimatedReleaseAt` was null whenever the footnote was
 * asked for. A seller shipping an order had no stated answer about when their
 * money arrives, and the code that looked like an answer was dead.
 *
 * A read that states nothing still renders the generic line rather than nothing:
 * the seller is owed a true sentence about held money, not a device measurement.
 */
export function buildEscrowFootnote(
  normalisedStatus: string,
  order: CommerceOrder,
): string | null {
  const isHeld = normalisedStatus === 'paid' || isInTransitStatus(normalisedStatus);
  if (!isHeld) return null;
  const state = resolveEscrowReleaseState(order.moneyProjection);
  if (state === null) return null;
  const translate = namespaceT('commerce');
  switch (state) {
    case 'awaiting_delivery':
      return translate('order.escrowSellerHoldsUntilDelivery');
    case 'window_closed':
      return translate('order.escrowWindowClosed');
    default:
      return translate('order.escrowHeldUnspecified');
  }
}
