'use client';

/**
 * DropoffCodeSheet — the seller's scannable drop-off code, opened from a
 * to-post queue row once a tracking reference exists. Live mode reads
 * GET /orders/:id/dropoff-code; fixture mode derives the same shape
 * (dropoffCodeFor) and says so.
 *
 * Honest copy contract: 'carrier_issued' means the carrier produced the
 * code and it stands in for a printed label; 'platform_reference' means
 * the QR encodes our order + tracking reference — useful where a drop-off
 * point can scan a code to look up the parcel, never claimed otherwise.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sheet } from '@/components/ui/Sheet';
import { QrCode } from '@/components/ui/QrCode';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as commerceService from '@/lib/api/services/commerce';
import { dropoffCodeFor } from '@/lib/data/fixtures-dropoff';
import type { FulfilmentJob } from '@/lib/data/fixtures-seller';

export function DropoffCodeSheet({
  job,
  onClose,
}: {
  /** Null closes the sheet. */
  job: FulfilmentJob | null;
  onClose: () => void;
}) {
  const liveCode = useQuery({
    queryKey: ['dropoff-code', job?.id],
    queryFn: () => commerceService.fetchDropoffCode(job!.id),
    enabled: DATA_MODE === 'live' && !!job,
    // 409 NO_SHIPPING_ARTIFACT is a definitive answer (no label yet), not a
    // transient failure — never retry it.
    retry: (failureCount, error) =>
      parseApiError(error).status !== 409 && failureCount < 1,
  });

  const code = useMemo(() => {
    if (!job) return null;
    if (DATA_MODE === 'live') return liveCode.data ?? null;
    return dropoffCodeFor(job.id);
  }, [job, liveCode.data]);

  // "No code" copy asserts the label doesn't exist — only honest when the
  // server said so (409 NO_SHIPPING_ARTIFACT). Any other failure is a
  // transport/server error and gets an error+retry state instead.
  const liveError = DATA_MODE === 'live' && liveCode.isError
    ? parseApiError(liveCode.error)
    : null;
  const noArtifact =
    liveError?.status === 409 && liveError?.code === 'NO_SHIPPING_ARTIFACT';

  const carrier = code?.carrierLabel ?? job?.service ?? 'the carrier';

  return (
    <Sheet
      open={job != null}
      onClose={onClose}
      title="Drop-off code"
      maxWidth={400}
    >
      {DATA_MODE === 'live' && liveCode.isLoading ? (
        <div role="status" aria-busy aria-label="Loading drop-off code" className="py-4">
          <Skeleton className="mx-auto h-40 w-40 rounded-md" />
          <Skeleton className="mx-auto mt-4 h-4 w-40" />
        </div>
      ) : code ? (
        <div className="pb-2">
          <div className="flex justify-center py-4">
            <QrCode
              value={code.payload}
              size={176}
              ariaLabel={`Drop-off code for tracking ${code.trackingNumber}`}
              className="text-text-primary"
            />
          </div>
          <p className="tnum text-center text-numeric-meta text-text-primary">
            {code.trackingNumber}
          </p>
          <p className="mt-3 flex items-start gap-2 text-caption text-text-muted">
            <Icon name="info" size={14} className="mt-px shrink-0" />
            {code.codeSource === 'carrier_issued'
              ? `${carrier} issued this code — show it at a ${carrier} drop-off point instead of a printed label.`
              : `Encodes this order's tracking reference. Drop-off points that can scan a code may look the parcel up from it — if ${carrier}'s point can't, use the printed label.`}
          </p>
          {DATA_MODE !== 'live' ? (
            <p className="mt-2 text-caption text-text-muted">
              Demo — a preview of the drop-off code; no carrier is involved.
            </p>
          ) : null}
        </div>
      ) : liveError && !noArtifact ? (
        <div className="py-4">
          <p className="text-body text-text-secondary">
            {liveError.isNetworkError
              ? 'Couldn’t reach the server — check your connection.'
              : 'Couldn’t load the drop-off code.'}
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => void liveCode.refetch()}
            disabled={liveCode.isFetching}
          >
            Try again
          </Button>
        </div>
      ) : (
        <p className="py-4 text-body text-text-secondary">
          No code for this order — the shipping label creates the tracking
          reference it encodes.
        </p>
      )}
    </Sheet>
  );
}
