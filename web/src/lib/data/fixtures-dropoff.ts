/**
 * Drop-off code + parcel-size fixtures (W28-C) — the fixture half of the
 * seller-only drop-off contract. Live mode reads
 * GET /orders/:id/dropoff-code and GET /orders/:id/parcel-recommendation;
 * fixture mode derives the same shapes locally so the surfaces keep their
 * honest labels (codeSource 'platform_reference', recommendation — not
 * measurement — parcel sizing).
 */

import { listingById } from './fixtures';
import {
  FULFILMENT_QUEUE,
  saleListingTaxonomyFor,
  shippingLabelFor,
} from './fixtures-seller';
import {
  recommendParcelSize,
  type ParcelRecommendation,
} from '@/lib/parcel/recommendation';

/** Mirrors the live /orders/:id/dropoff-code payload. */
export interface DropoffCode {
  orderId: string;
  trackingNumber: string;
  carrierId: string | null;
  carrierLabel: string | null;
  /** 'carrier_issued' only when the carrier produced the code itself —
   *  fixtures never claim that; the platform encodes the tracking ref. */
  codeSource: 'carrier_issued' | 'platform_reference';
  payload: string;
  live: boolean;
}

/** Carrier name the fixture's own tracking convention implies — the same
 *  service→prefix rule generateTrackingNumber uses in fixtures-seller. */
function carrierForService(service: string): { id: string; label: string } {
  return service.toLowerCase().startsWith('evri')
    ? { id: 'evri', label: 'Evri' }
    : { id: 'royal_mail', label: 'Royal Mail' };
}

/**
 * Fixture drop-off code. Mints through shippingLabelFor so the code
 * encodes the SAME tracking number the printed label shows — one truth.
 */
export function dropoffCodeFor(jobId: string): DropoffCode | null {
  const label = shippingLabelFor(jobId);
  if (!label || !label.trackingNumber) return null;
  const carrier = carrierForService(label.service);
  return {
    orderId: jobId,
    trackingNumber: label.trackingNumber,
    carrierId: carrier.id,
    carrierLabel: carrier.label,
    codeSource: 'platform_reference',
    payload: `TVSHIP1|${jobId}|${label.trackingNumber}`,
    live: false,
  };
}

/**
 * Fixture parcel-size recommendation — the same derivation the live
 * endpoint runs, over whatever listing record the job references.
 */
export function parcelRecommendationFor(
  jobId: string,
): ParcelRecommendation | null {
  const job = FULFILMENT_QUEUE.find((j) => j.id === jobId);
  if (!job) return null;
  const listing = listingById(job.listingId);
  const taxonomy = listing
    ? { category: listing.category, subcategory: listing.subcategory ?? null }
    : saleListingTaxonomyFor(job.listingId);
  return recommendParcelSize({
    category: taxonomy?.category ?? null,
    subcategory: taxonomy?.subcategory ?? null,
    weightKg: listing?.weightKg ?? null,
    attributes: listing?.attributes ?? null,
  });
}
