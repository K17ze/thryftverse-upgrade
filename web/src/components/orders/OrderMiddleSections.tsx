'use client';

import Link from 'next/link';

/**
 * OrderMiddleSections — renders the timeline, escrow trust, tracking scan trail,
 * physical authentication status, return case workflow, and seller review reply.
 */

import type {
  CommerceOrder,
  OrderAuthentication,
  ReturnCase,
  OrderTrackingEvent,
  DispatchExtension,
} from '@/lib/contracts/domain';
import type { OrderDetailInfo } from '@/lib/data/fixtures-commerce';
import type { OrderVerificationRecord } from '@/lib/contracts/verification';
import type { ConfirmSheetState } from './ConfirmSheet';
import { EscrowBanner } from './EscrowBanner';
import { DispatchExtensionBanner } from './DispatchExtensionBanner';
import { InspectionBanner } from './InspectionBanner';
import { OrderTrackingSection } from './OrderTrackingSection';
import { OrderTimeline } from './OrderTimeline';
import { OrderAuthenticationSection } from './OrderAuthenticationSection';
import { OrderVerificationReport } from './OrderVerificationReport';
import { ReturnCaseCard } from './ReturnCaseCard';
import { OrderReviewCard, type OrderReviewView } from './OrderReviewCard';
import { OrderSaleReceiptSection } from './OrderSaleReceiptSection';
import { OrderMoneyMovementSection } from './OrderMoneyMovementSection';
import { isCarrierFailureStatus, isInTransitStatus } from './orderCapabilities';
import type { useOrderActions } from '@/lib/hooks/queries';
import type { OrderMutationOutcomeContract } from './useOrderDetailActions';
import { DATA_MODE } from '@/lib/api/client';

interface OrderMiddleSectionsProps {
  order: CommerceOrder;
  detail: OrderDetailInfo;
  isBuyer: boolean;
  /** The signed-in reader — the Money movement section itemizes only the
   *  ledger legs posted against an account they own. */
  viewerId?: string | null;
  statusKey: string;
  estimatedReleaseAt?: string | null;
  inspectionDeadlineAt?: string | null;
  inspectionWindowOpen: boolean;
  estimatedDeliveryAt?: string | null;
  etaWindow?: string | null;
  serviceName?: string | null;
  pendingExtension?: DispatchExtension | null;
  canRespondExtension: boolean;
  trackingEvents: OrderTrackingEvent[];
  /** Parcel-events fetch state — 'ready' in fixture mode. Loading and
   *  failure mount the panel with their own honest line; absent tracking
   *  on a moving parcel is stated, never silent. */
  trackingState: 'loading' | 'error' | 'ready';
  /** The purchased service's tracking flag — null when the contract
   *  doesn't say, and the copy stays non-committal then. */
  trackingIncluded?: boolean | null;
  onRetryTracking?: () => void;
  authentication: OrderAuthentication | null;
  isAuthenticationError: boolean;
  /** The durable VerificationRecord (O3) — when it exists it supersedes
   *  the ephemeral pipeline row (the record IS the party-facing truth). */
  verification: OrderVerificationRecord | null;
  isVerificationError: boolean;
  returnCase: ReturnCase | null;
  sellerReview: OrderReviewView | null;
  orderReviewId?: string | null;
  busy: boolean;
  actions: ReturnType<typeof useOrderActions>;
  run: (fn: () => Promise<unknown>, toast?: string, outcome?: OrderMutationOutcomeContract) => void;
  setConfirmSheet: (sheet: ConfirmSheetState | null) => void;
  onConfirmReceipt: () => void;
  onReportIssue: () => void;
  onCopyTracking: () => void;
}

export function OrderMiddleSections({
  order,
  detail,
  isBuyer,
  viewerId,
  statusKey,
  estimatedReleaseAt,
  inspectionDeadlineAt,
  inspectionWindowOpen,
  estimatedDeliveryAt,
  etaWindow,
  serviceName,
  pendingExtension,
  canRespondExtension,
  trackingEvents,
  trackingState,
  trackingIncluded,
  onRetryTracking,
  authentication,
  isAuthenticationError,
  verification,
  isVerificationError,
  returnCase,
  sellerReview,
  orderReviewId,
  busy,
  actions,
  run,
  setConfirmSheet,
  onConfirmReceipt,
  onReportIssue,
  onCopyTracking,
}: OrderMiddleSectionsProps) {
  const isCompleted = statusKey === 'completed';
  const showEscrow =
    isBuyer &&
    !isCompleted &&
    (statusKey === 'paid' || isInTransitStatus(statusKey));
  const showInspection = isBuyer && statusKey === 'delivered' && inspectionWindowOpen;
  // Evidence mounts the tracking panel at any stage. While the parcel is
  // moving (in transit or failed) the panel also mounts so loading,
  // fetch-failure and genuinely-absent tracking each get their own honest
  // line instead of silence — eBay/Vinted both hold the region open. On
  // 'delivered' without evidence it only mounts to report a fetch that
  // hasn't resolved yet; a settled empty trail stays hidden.
  const hasTrackingEvidence = !!order.trackingNumber || trackingEvents.length > 0;
  const parcelMoving =
    isInTransitStatus(order.status) || isCarrierFailureStatus(order.status);
  const showTracking =
    !isCompleted &&
    (hasTrackingEvidence ||
      parcelMoving ||
      (statusKey === 'delivered' && trackingState !== 'ready'));

  return (
    <>
      {/* Live-sale receipt (W28-A) — self-fetching; stays hidden for orders
          that were not won during a show, so it costs nothing to mount. */}
      <OrderSaleReceiptSection orderId={order.id} />

      {showEscrow ? (
        <section className="border-b border-border-subtle py-4">
          <EscrowBanner status={order.status} estimatedReleaseAt={estimatedReleaseAt} />
        </section>
      ) : null}

      {pendingExtension?.status === 'pending' ? (
        <section className="border-b border-border-subtle py-4">
          <DispatchExtensionBanner
            extension={pendingExtension}
            isBuyer={isBuyer}
            canRespondExtension={canRespondExtension}
            isResponding={busy}
            onRespond={(accept) =>
              run(
                () => actions.respondExtension(accept, pendingExtension.id),
                accept ? 'Extension accepted — new deadline applies.' : 'Extension declined.',
              )
            }
          />
        </section>
      ) : null}

      {showInspection ? (
        <section id="inspection" className="border-b border-border-subtle py-4">
          <InspectionBanner
            inspectionDeadlineAt={inspectionDeadlineAt ?? null}
            onConfirmReceipt={onConfirmReceipt}
            onReportIssue={onReportIssue}
          />
        </section>
      ) : null}

      {showTracking ? (
        <section className="border-b border-border-subtle py-4">
          <OrderTrackingSection
            trackingNumber={order.trackingNumber}
            carrier={detail.carrier}
            service={detail.service}
            isBuyer={isBuyer}
            status={order.status}
            etaWindow={etaWindow ?? null}
            estimatedDeliveryAt={estimatedDeliveryAt ?? null}
            serviceName={serviceName ?? null}
            events={trackingEvents}
            eventsState={trackingState}
            trackingIncluded={trackingIncluded ?? null}
            onRetryTracking={onRetryTracking}
            onCopyTracking={onCopyTracking}
          />
        </section>
      ) : null}

      {!isCarrierFailureStatus(order.status) ? (
        <section className="border-b border-border-subtle py-4">
          <OrderTimeline order={order} detail={detail} />
        </section>
      ) : null}

      {/* Money movement — the order's posted ledger legs (a buyer: their
          charge and any refund; a seller: the release and any recovery).
          The read rides the order's refresh cycle and is participant-gated;
          a gated or failed read leaves the section absent rather than
          inventing movements, and an empty projection says so honestly
          instead of rendering a £0.00 total. The section self-hides, so it
          mounts unconditionally (fixture orders have no projection). */}
      <OrderMoneyMovementSection
        orderId={order.id}
        viewerId={viewerId}
        awaitingPayment={statusKey === 'created'}
      />

      {verification ? (
        // The produced record supersedes the flat pipeline row — the
        // report renders verdict, itemised checks, SLA and the buyer
        // decision window; both parties load the same payload.
        <section id="verification" className="border-b border-border-subtle py-4">
          <OrderVerificationReport
            verification={verification}
            isBuyer={isBuyer}
            busy={busy}
            onAccept={() =>
              setConfirmSheet({
                title: 'Accept this item?',
                message:
                  'The check found differences we consider acceptable. Accepting records your decision — the seller can then dispatch, and the noted differences stay on the order record.',
                confirmLabel: 'Accept item',
                cancelLabel: 'Keep reviewing',
                onConfirm: () =>
                  run(
                    () => actions.acceptVerification(),
                    'Accepted — the seller can now dispatch.',
                  ),
              })
            }
            onRequestRefund={() =>
              setConfirmSheet({
                title: 'Request a full refund?',
                message:
                  'The item won’t be sent and your payment is refunded in full through buyer protection.',
                confirmLabel: 'Request refund',
                cancelLabel: 'Keep reviewing',
                variant: 'destructive',
                onConfirm: () =>
                  run(
                    () => actions.requestVerificationRefund(),
                    'Refund requested — we’ll process it through buyer protection.',
                  ),
              })
            }
          />
        </section>
      ) : order.verificationRequested || authentication ? (
        <section id="verification" className="border-b border-border-subtle py-4">
          <OrderAuthenticationSection
            authentication={authentication}
            verificationRequested={order.verificationRequested === true}
          />
          {DATA_MODE === 'live' && (isAuthenticationError || isVerificationError) ? (
            <p className="mt-1 text-caption text-text-muted">
              {isVerificationError
                ? 'The verification report couldn’t be loaded — the request status is shown.'
                : 'Verification status couldn’t be refreshed — the recorded request is shown.'}
            </p>
          ) : null}
        </section>
      ) : null}

      {returnCase ? (
        <section className="border-b border-border-subtle py-4">
          <ReturnCaseCard
            returnCase={returnCase}
            isBuyer={isBuyer}
            isSubmitting={busy}
            onStepIn={() =>
              setConfirmSheet({
                title: 'Ask Thryft to step in?',
                message:
                  'Our team will review the case and decide the outcome. The seller will no longer be able to resolve it directly.',
                confirmLabel: 'Ask Thryft to step in',
                cancelLabel: 'Not yet',
                onConfirm: () =>
                  run(
                    () => actions.stepIn(returnCase.id),
                    'Thryft is now reviewing this case.',
                  ),
              })
            }
            onAction={(action) =>
              run(() => actions.returnCaseAction(action, returnCase.id), 'Return case updated.')
            }
          />
          {DATA_MODE === 'live' ? (
            <Link className="inline-flex min-h-11 items-center text-body font-medium text-text-primary underline underline-offset-4" href={`/returns/${encodeURIComponent(returnCase.id)}`}>
              View return case
            </Link>
          ) : null}
        </section>
      ) : null}

      {sellerReview ? (
        <section className="border-b border-border-subtle py-4">
          <h2 className="mb-3 text-body font-semibold text-text-primary">
            Buyer review
          </h2>
          <OrderReviewCard
            review={sellerReview}
            busy={busy}
            onSubmit={(text) =>
              run(
                () =>
                  actions.respondToReview(
                    DATA_MODE === 'live' && orderReviewId ? orderReviewId : order.id,
                    text,
                  ),
                'Response published.',
              )
            }
          />
        </section>
      ) : null}
    </>
  );
}
