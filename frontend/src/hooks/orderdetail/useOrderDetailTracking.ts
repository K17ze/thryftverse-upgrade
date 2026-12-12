import { useMemo } from 'react';
import {
  formatTimelineDate,
  getParcelEventDisplay,
  buildTimelineEntries,
  formatEtaWindowFromSnapshot,
  parseEstimatedDeliveryDate,
  formatPackageSummary } from '../../utils/orderDetailLogic';
import { isCarrierFailureStatus, resolveShipmentProgress } from '../../../../packages/domain/orderStatus';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { CommerceOrder, OrderParcelEvent } from '../../services/commerceApi';
import type { OrderReview } from '../../services/reviewApi';
import type { FulfilmentSnapshot } from '../../components/orders/orderCapabilities';
import type { IssueCategory } from '../../components/orders/IssueCategorySelector';
import type { TimelineEntry } from '../../components/orders/OrderTrackingTimeline';
import type { SupportTicket } from '../../store/useStore';
import { readerLocale } from '../../utils/readerLocale';

export interface UseOrderDetailTrackingParams {
  backendOrder: CommerceOrder | null;
  parcelEvents: OrderParcelEvent[];
  hasReview: boolean;
  /**
   * The order's review row when one exists — supplies provenance
   * (`isAuto`/`autoReason`) and the truthful timestamp for the timeline
   * entry. Platform-generated feedback is labelled "Automatic feedback",
   * never "Review submitted".
   */
  orderReview?: OrderReview | null;
  normalisedStatus: string;
  isBuyer: boolean;
  openTicket: SupportTicket | undefined;
}

export interface UseOrderDetailTrackingResult {
  timelineEntries: TimelineEntry[];
  latestParcelEvent: OrderParcelEvent | null;
  shipmentLastUpdated: string | undefined;
  latestEventSummary: string | null;
  snapshot: FulfilmentSnapshot | null;
  etaWindow: string | null;
  estimatedDeliveryDate: Date | null;
  estimatedDeliveryLabel: string | null;
  isStaleTracking: boolean;
  /** True while the parcel is on its way and has no outcome yet — the only
   * state a delivery promise belongs in. */
  shipmentLive: boolean;
  contextualIssues: IssueCategory[];
  packageSummary: string | null;
  showShipmentDetails: boolean;
}

/**
 * Tracking/timeline derived data for OrderDetailScreen: timeline entries
 * (via buildTimelineEntries — the logic owner), latest parcel event and
 * its summary line, ETA from the immutable fulfilment snapshot, stale
 * tracking detection, contextual issue categories, and package summary.
 *
 * All logic relocated verbatim from OrderDetailScreen.
 */
export function useOrderDetailTracking({
  backendOrder,
  parcelEvents,
  hasReview,
  orderReview,
  normalisedStatus,
  isBuyer,
  openTicket }: UseOrderDetailTrackingParams): UseOrderDetailTrackingResult {
  const { t } = useAppTranslation('orders');
  // --- Timeline ---
  const timelineEntries = useMemo(() => {
    if (!backendOrder) return [];
    return buildTimelineEntries(normalisedStatus, backendOrder, parcelEvents, {
      hasOpenResolution: backendOrder.hasOpenResolution === true || Boolean(openTicket),
      hasReview,
      reviewIsAuto: orderReview?.isAuto === true,
      reviewCreatedAt: orderReview?.createdAt ?? null,
      slaBreach: backendOrder.slaBreach ?? null,
      deliveredAt: backendOrder.deliveredAt });
  }, [backendOrder, normalisedStatus, parcelEvents, openTicket, hasReview, orderReview]);

  // --- Shipment details ---
  const latestParcelEvent = parcelEvents.length > 0
    ? [...parcelEvents].sort((a, b) => {
        const aTime = a.occurredAt ?? a.receivedAt;
        const bTime = b.occurredAt ?? b.receivedAt;
        return new Date(bTime).getTime() - new Date(aTime).getTime();
      })[0]
    : null;

  const shipmentLastUpdated = formatTimelineDate(
    latestParcelEvent?.occurredAt ?? latestParcelEvent?.receivedAt
  );

  // --- Latest parcel event summary ---
  // Per report §11.3: a single muted text line above the timeline gives the
  // buyer "where is my parcel now?" at a glance — carrier/source + freshness.
  // Format: "Latest: Out for delivery · Royal Mail · 2h ago"
  const latestEventSummary = useMemo(() => {
    if (!latestParcelEvent) return null;
    const display = getParcelEventDisplay(latestParcelEvent);
    const parts: string[] = [t('tracking.latest', { label: display.label })];
    // Carrier / source
    const carrier = latestParcelEvent.provider || backendOrder?.shippingProvider;
    if (carrier) parts.push(carrier);
    // Freshness — relative time
    const eventTime = latestParcelEvent.occurredAt ?? latestParcelEvent.receivedAt;
    const eventMs = new Date(eventTime).getTime();
    if (Number.isFinite(eventMs)) {
      const diffMs = Date.now() - eventMs;
      if (diffMs < 0) {
        // future-dated event — just show absolute
      } else if (diffMs < 60 * 1000) {
        parts.push(t('tracking.justNow'));
      } else if (diffMs < 60 * 60 * 1000) {
        parts.push(t('tracking.minutesAgo', { minutes: Math.floor(diffMs / (60 * 1000)) }));
      } else if (diffMs < 24 * 60 * 60 * 1000) {
        parts.push(t('tracking.hoursAgo', { hours: Math.floor(diffMs / (60 * 60 * 1000)) }));
      } else {
        const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
        parts.push(t('tracking.daysAgo', { days }));
      }
    }
    return parts.join(' · ');
  }, [latestParcelEvent, backendOrder?.shippingProvider, t]);

  // --- ETA from fulfilment snapshot ---
  const snapshot = backendOrder?.fulfilmentSnapshot ?? null;
  const etaWindow = formatEtaWindowFromSnapshot(snapshot);

  // Estimated delivery date is server-derived, not client-invented.
  // Per P0-4: "The client may format time. It must not invent a deadline
  // that changes rights, money, delivery promise or eligibility."
  // The server provides estimatedDeliveryAt; the client only formats it.
  const estimatedDeliveryDate = useMemo(() => {
    return parseEstimatedDeliveryDate(backendOrder);
  }, [backendOrder]);

  const estimatedDeliveryLabel = estimatedDeliveryDate
    ? estimatedDeliveryDate.toLocaleDateString(readerLocale(), { weekday: 'short', month: 'short', day: 'numeric' })
    : null;

  // --- Shipment progress ---
  // Where the parcel is comes from the carrier rows, through the shared owner.
  // The order status cannot answer this: it holds 'shipped' for the whole
  // journey, so reading shipment states out of it cannot tell a parcel that has
  // gone quiet from one the carrier already delivered — and this screen used to
  // tell the buyer "tracking may be delayed" about parcels that had an outcome.
  const shipmentProgress = useMemo(
    () => resolveShipmentProgress(normalisedStatus, parcelEvents),
    [normalisedStatus, parcelEvents],
  );

  // --- Stale event indicator ---
  // Only a parcel that is still moving can go quiet. A parcel the carrier
  // delivered, lost or returned is not delayed; it has a result, and the
  // timeline says what it is.
  const isStaleTracking = shipmentProgress?.isStale === true;

  // Whether a delivery promise is still worth printing. A window that ends on
  // Friday is not a promise once the carrier has said the box arrived.
  const shipmentLive = shipmentProgress !== null
    && shipmentProgress.stage !== 'delivered'
    && shipmentProgress.stage !== 'failed';

  // --- Contextual issue categories ---
  // Per report §11.3: problem entry is contextual — the buyer sees the
  // issue type relevant to their situation, not a generic support list.
  //   before first scan  → "Seller says it was dropped off, but the carrier hasn't scanned it"
  //   in transit overdue → "Delivery is taking longer than expected"
  //   delivered          → "I can't find the parcel" / "Something is wrong with the item"
  //   return             → "Track my return"
  const contextualIssues = useMemo((): IssueCategory[] => {
    if (!isBuyer) return [];

    // Before the carrier's first scan: the order says the parcel was sent and
    // the carrier has said nothing about the box yet. A `handoff_asserted` row
    // is the seller's claim, not the carrier's, so it does not close this case —
    // that is the situation the category exists for.
    if (shipmentProgress?.stage === 'awaiting_carrier_scan') {
      return [
        {
          id: 'carrier_not_scanned',
          label: t('issue.carrierNotScanned.label'),
          description: t('issue.carrierNotScanned.desc') },
      ];
    }

    // In transit overdue: stale tracking
    if (isStaleTracking) {
      return [
        {
          id: 'delivery_delayed',
          label: t('issue.deliveryDelayed.label'),
          description: t('issue.deliveryDelayed.desc') },
      ];
    }

    // Delivered: parcel or item problems
    if (normalisedStatus === 'delivered') {
      return [
        {
          id: 'parcel_not_found',
          label: t('issue.parcelNotFound.label'),
          description: t('issue.parcelNotFound.desc') },
        {
          id: 'item_problem',
          label: t('issue.itemProblem.label'),
          description: t('issue.itemProblem.desc') },
      ];
    }

    // Return flow
    if (isCarrierFailureStatus(normalisedStatus)) {
      return [
        {
          id: 'track_return',
          label: t('issue.trackReturn.label'),
          description: t('issue.trackReturn.desc') },
      ];
    }

    return [];
  }, [isBuyer, normalisedStatus, shipmentProgress, isStaleTracking, t]);

  // --- Package summary from snapshot ---
  const packageSummary = useMemo(() => {
    return formatPackageSummary(snapshot);
  }, [snapshot]);

  const showShipmentDetails = Boolean(
    backendOrder?.shippingProvider
    || backendOrder?.trackingNumber
    || backendOrder?.shippingLabelUrl
    || latestParcelEvent
  );

  return {
    timelineEntries,
    latestParcelEvent,
    shipmentLastUpdated,
    latestEventSummary,
    snapshot,
    etaWindow,
    estimatedDeliveryDate,
    estimatedDeliveryLabel,
    isStaleTracking,
    shipmentLive,
    contextualIssues,
    packageSummary,
    showShipmentDetails,
  };
}
