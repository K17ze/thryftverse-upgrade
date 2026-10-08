'use client';

/**
 * /seller-hub/fulfilment/label?job=<id> — the printable shipping label.
 * Fixture mode mints the job's tracking number once on read (the same
 * reference "Mark posted" keeps), so the label, the queue and the posted
 * row stay one truth. Live mode never mints — it asks the server for the
 * order's real label artifact (POST /orders/:id/shipping-label) and
 * renders only what the carrier produced. window.print() does the real
 * handoff; a hosted label URL surfaces as a direct link.
 *
 * Print grammar: the page mounts a scoped stylesheet that strips the app
 * chrome (global header/footer/tab bar live outside this tree) and forces
 * the sheet monochrome, so a dark theme never prints light-on-white.
 * "Mark posted" completes the loop here so the seller doesn't have to
 * round-trip through the queue.
 */

import { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { QrCode } from '@/components/ui/QrCode';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { DATA_MODE } from '@/lib/api/client';
import * as commerceService from '@/lib/api/services/commerce';
import { shippingLabelFor, type ShippingLabel } from '@/lib/data/fixtures-seller';
import { dropoffCodeFor, parcelRecommendationFor } from '@/lib/data/fixtures-dropoff';
import { useAssertHandoff, useFulfilmentQueue, useMarkPosted } from '@/lib/hooks/seller-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { formatPrice } from '@/lib/utils/format';

function LabelSheet() {
  const router = useRouter();
  const { show } = useToast();
  const { user } = useSession();
  const params = useSearchParams();
  const jobId = params.get('job');
  // The job's live stage — the label page offers "Mark posted" only while
  // the job is still in the to-post lane.
  const { data: jobs, isLoading: jobsLoading } = useFulfilmentQueue();
  const job = (jobs ?? []).find((j) => j.id === jobId);
  const markPosted = useMarkPosted();
  const assertHandoff = useAssertHandoff();

  // Live labels are server artifacts — POST /orders/:id/shipping-label is
  // idempotent and returns the real tracking number + hosted label URL.
  // Fixture mode mints the job's tracking number once on read (the same
  // reference "Mark posted" keeps). Never call the fixture mint live.
  const liveLabel = useQuery({
    queryKey: ['shipping-label', jobId],
    queryFn: () => commerceService.generateShippingLabel(jobId!),
    enabled: DATA_MODE === 'live' && !!jobId && !!job,
    retry: 1,
  });

  const labelUrl = DATA_MODE === 'live' ? (liveLabel.data?.shippingLabelUrl ?? null) : null;

  // Drop-off code + parcel-size recommendation — live reads the server
  // contract (seller-auth'd), fixture derives the same shapes locally.
  const dropoffQuery = useQuery({
    queryKey: ['dropoff-code', jobId],
    queryFn: () => commerceService.fetchDropoffCode(jobId!),
    // The code encodes the tracking reference — no artifact, nothing to
    // encode. The label query (or an already-tracked job) is the signal.
    enabled:
      DATA_MODE === 'live' &&
      !!jobId &&
      !!job &&
      (!!liveLabel.data || !!job.trackingNumber),
    retry: 1,
  });
  const parcelQuery = useQuery({
    queryKey: ['parcel-recommendation', jobId],
    queryFn: () => commerceService.fetchParcelRecommendation(jobId!),
    enabled: DATA_MODE === 'live' && !!jobId && !!job,
    retry: 1,
  });

  const dropoff = useMemo(() => {
    if (!jobId) return null;
    if (DATA_MODE === 'live') return dropoffQuery.data ?? null;
    return dropoffCodeFor(jobId);
  }, [jobId, dropoffQuery.data]);

  const parcelRec = useMemo(() => {
    if (!jobId) return null;
    if (DATA_MODE === 'live') return parcelQuery.data?.recommendation ?? null;
    return parcelRecommendationFor(jobId);
  }, [jobId, parcelQuery.data]);

  const label = useMemo<ShippingLabel | null>(() => {
    if (!jobId) return null;
    if (DATA_MODE === 'live') {
      if (!job || !liveLabel.data) return null;
      return {
        jobId,
        orderRef: jobId.toUpperCase(),
        service: job.service || 'Tracked delivery',
        trackingNumber: liveLabel.data.trackingNumber ?? job.trackingNumber ?? '',
        itemTitle: job.title,
        paid: job.paid,
        buyerName: job.buyer.name,
        sellerName: user?.username ?? 'you',
        shipBy: job.shipBy,
      };
    }
    return shippingLabelFor(jobId);
  }, [jobId, job, liveLabel.data, user?.username]);

  const loading =
    jobsLoading ||
    (DATA_MODE === 'live' && !!jobId && (job != null ? liveLabel.isLoading : false));

  // The gate renders loading/empty; children stay null because the label
  // document below dereferences the resolved label eagerly.
  if (loading || !label) {
    return (
      <div className="mx-auto w-full max-w-compact px-4 py-16 sm:px-6">
        <StateGate
          domain="orders"
          isLoading={loading}
          isEmpty={!label}
          skeleton={
            <div role="status" className="py-8" aria-busy aria-label="Loading label">
              <Skeleton className="h-8 w-32" />
              <Skeleton className="mt-6 h-64 w-full rounded-lg" />
            </div>
          }
          copy={{
            empty: 'No label for this order — labels are generated for orders in your dispatch queue, and this one may have been completed already.',
          }}
          emptyAction={{
            label: 'Back to fulfilment',
            onClick: () => router.push('/seller-hub/fulfilment'),
          }}
        >
          {null}
        </StateGate>
      </div>
    );
  }

  const shipBy = new Date(label.shipBy).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const stillToPost = job?.stage === 'to-post';
  const markThisPosted = () => {
    if (!jobId) return;
    // The label IS the tracking artifact — post with the reference it
    // minted (live: the server label; fixture: the same number the queue
    // keeps) so shipOrder never fires bare and 422s.
    markPosted.mutate(
      {
        jobId,
        trackingNumber: label.trackingNumber || undefined,
        carrier: job?.service || label.service,
      },
      {
        onSuccess: (posted) =>
          show(
            posted?.trackingNumber
              ? `Marked posted — tracking ${posted.trackingNumber}`
              : 'Marked posted',
            'success',
          ),
        onError: () => show('Could not mark posted — try again', 'error'),
      },
    );
  };

  /**
   * Dropped-off recovery — the seller handed the parcel to the carrier
   * but no scan has landed, so the ship write still can't run. POST
   * /orders/:id/fulfilment/handoff-assertion records the claim with the
   * label's own tracking/service/URL; it never marks the job posted —
   * the carrier's first scan is still owed.
   */
  const recordHandoff = () => {
    if (!jobId) return;
    assertHandoff.mutate(
      {
        jobId,
        trackingNumber: label.trackingNumber || undefined,
        carrier: job?.service || label.service,
        labelUrl: labelUrl ?? undefined,
      },
      {
        onSuccess: () =>
          show('Handoff recorded — waiting for the carrier scan to confirm tracking.', 'success'),
        onError: (err) =>
          show(
            err instanceof Error && err.message !== 'HANDOFF_UNAVAILABLE'
              ? err.message
              : 'This order is no longer awaiting dispatch.',
            'error',
          ),
      },
    );
  };

  const rows: [string, string][] = [
    ['To', `@${label.buyerName}`],
    ['From', `@${label.sellerName} · ThryftVerse seller`],
    ['Item', `${label.itemTitle} — ${formatPrice(label.paid)}`],
    ['Order', label.orderRef],
  ];

  return (
    <div className="mx-auto w-full max-w-compact px-4 pb-16 pt-8 sm:px-6">
      {/* Scoped print sheet — mounted only on this route. Hides the global
          chrome and flattens the label to ink-on-paper. */}
      <style>{`
        @media print {
          header, footer, nav { display: none !important; }
          body { background: #fff !important; }
          [data-print-label] { border-color: #999 !important; }
          [data-print-label] * {
            color: #111 !important;
            border-color: #ccc !important;
            background: transparent !important;
          }
        }
      `}</style>

      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link
          href="/seller-hub/fulfilment"
          className="pressable inline-flex h-9 items-center gap-1.5 text-body font-medium text-text-secondary hover:text-text-primary"
        >
          <Icon name="back" size={16} />
          Fulfilment
        </Link>
        <div className="flex items-center gap-2">
          {stillToPost ? (
            <Button
              variant="secondary"
              size="md"
              onClick={markThisPosted}
              disabled={markPosted.isPending}
            >
              {markPosted.isPending ? 'Marking…' : 'Mark posted'}
            </Button>
          ) : null}
          <Button variant="primary" size="md" onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </div>

      {/* The label — one flat sheet, readable at arm's length. */}
      <div data-print-label className="mt-6 rounded-lg border border-border p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-label text-text-muted">
              Shipping label
            </p>
            <p className="mt-1 text-item-title font-semibold text-text-primary">
              {label.service}
            </p>
          </div>
          <Icon name="box" size={32} className="shrink-0 text-text-muted" aria-hidden />
        </div>

        <div className="mt-6 border-y border-border-subtle py-5">
          <p className="text-label text-text-muted">
            Tracking number
          </p>
          <p className="tnum mt-1.5 text-screen-title font-bold tracking-wide text-text-primary">
            {label.trackingNumber}
          </p>
          <p suppressHydrationWarning className="tnum mt-1.5 text-caption text-text-secondary">
            Ship by {shipBy}
          </p>
        </div>

        <dl className="mt-5">
          {rows.map(([k, v]) => (
            <div
              key={k}
              className="flex items-baseline justify-between gap-4 border-b border-border-subtle py-2.5 last:border-0"
            >
              <dt className="shrink-0 text-caption text-text-muted">{k}</dt>
              <dd className="tnum clamp-1 text-right text-body font-medium text-text-primary">{v}</dd>
            </div>
          ))}
        </dl>

        {/* Parcel-size recommendation — derived from listing data and said
            so; the packed parcel still needs weighing before the seller
            commits to a service band. */}
        {parcelRec ? (
          <div className="mt-5 border-t border-border-subtle pt-4">
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-caption text-text-muted">Suggested parcel size</p>
              <p className="text-body font-medium text-text-primary">{parcelRec.label}</p>
            </div>
            <p className="mt-1 flex items-start gap-1.5 text-caption text-text-muted">
              <Icon name="info" size={14} className="mt-px shrink-0" />
              <span>
                {parcelRec.reason}
                {parcelRec.approxMaxWeightKg != null
                  ? ` — fits up to ~${parcelRec.approxMaxWeightKg} kg, ${parcelRec.approxMaxDimsCm}`
                  : ` — ${parcelRec.approxMaxDimsCm}`}
                . An estimate from listing data, not a measurement.
              </span>
            </p>
          </div>
        ) : null}

        {/* Drop-off code — scannable form of the tracking reference. The
            copy says who issued it: a carrier-issued code stands in for a
            printed label; a platform reference only helps where the
            drop-off point can scan codes. */}
        {dropoff ? (
          <div className="mt-5 border-t border-border-subtle pt-5">
            <p className="text-label text-text-muted">Drop-off code</p>
            <div className="mt-3 flex items-center gap-4">
              <QrCode
                value={dropoff.payload}
                size={104}
                ariaLabel={`Drop-off code for tracking ${dropoff.trackingNumber}`}
                className="shrink-0 text-text-primary"
              />
              <p className="text-caption text-text-secondary">
                {dropoff.codeSource === 'carrier_issued'
                  ? `${dropoff.carrierLabel ?? 'The carrier'} issued this code — show it at a ${dropoff.carrierLabel ?? 'carrier'} drop-off point instead of a printed label.`
                  : `A scannable form of this order's tracking reference — a drop-off point that reads codes can pull the parcel up from it. Where it can't, this sheet carries the same reference.`}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {job?.stage === 'posted' ? (
        <p className="mt-4 flex items-center gap-1.5 text-caption text-success-text print:hidden">
          <Icon name="check" size={14} />
          Marked posted — this order is in the Posted lane.
        </p>
      ) : null}

      {/* Dropped-off recovery — the claim records evidence for the
          parcel trail; it never moves the job out of to-post (the
          carrier's scan still owes the dispatch truth). */}
      {stillToPost && !job?.handoffAssertedAt ? (
        <button
          type="button"
          onClick={recordHandoff}
          disabled={assertHandoff.isPending}
          className="pressable mt-4 inline-flex items-center gap-1.5 text-caption font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50 print:hidden"
        >
          <Icon name="check" size={14} />
          {assertHandoff.isPending ? 'Recording…' : 'Already dropped it off? Record the handoff'}
        </button>
      ) : null}
      {job?.handoffAssertedAt ? (
        <p className="mt-4 flex items-center gap-1.5 text-caption text-text-muted print:hidden">
          <Icon name="check" size={14} />
          Dropped off — waiting for the carrier scan to confirm tracking.
        </p>
      ) : null}

      {labelUrl ? (
        <a
          href={labelUrl}
          target="_blank"
          rel="noreferrer"
          className="pressable mt-4 inline-flex items-center gap-1.5 text-caption font-semibold text-text-secondary underline underline-offset-2 hover:text-text-primary print:hidden"
        >
          <Icon name="document" size={14} />
          Open the carrier label (PDF)
        </a>
      ) : null}

      {DATA_MODE !== 'live' ? (
        <p className="mt-4 text-caption text-text-muted print:hidden">
          Demo mode — the label is generated locally; no carrier is charged. The tracking
          number is the same one recorded when you mark the order posted.
        </p>
      ) : null}
    </div>
  );
}

export default function ShippingLabelPage() {
  return (
    // Reads ?job=<id> via useSearchParams — boundary required for prerendering.
    <Suspense fallback={null}>
      <LabelSheet />
    </Suspense>
  );
}
