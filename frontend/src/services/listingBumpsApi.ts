import { fetchJson } from '../lib/apiClient';
import { createStableId } from '../utils/createStableId';

// ────────────────────────────────────────────────────────────────────────────
// Listing Bump (backend routes in /listings/:id/bump + /seller/bump-pricing,
// migration 423). The one-off paid re-surfacing — the counterpart of the
// daily-fee Sponsored promotion. A single charged action puts the listing
// back at the top of the discovery feed for a fixed window, carrying a
// server-stamped "Bumped" marker for exactly that window.
//
// Truthfulness (AGENTS.md §11): the fee table is server-owned — the UI never
// hardcodes a price. The charge and the bump row commit in one transaction
// server-side; a bump that cannot pay is never created. Failures (402
// INSUFFICIENT_BALANCE, 409 BUMP_ALREADY_ACTIVE) surface as thrown errors
// whose parsed payload carries the server's reason — rendered verbatim.
// ────────────────────────────────────────────────────────────────────────────

export type BumpDurationDays = 1 | 3 | 7;

export interface BumpPricingRow {
  durationDays: BumpDurationDays;
  priceMinor: number;
  priceGbp: string;
}

export interface ListingBumpState {
  id: string;
  listingId: string;
  sellerId: string;
  priceMinor: number;
  durationDays: number;
  chargedAt: string;
  expiresAt: string;
  status: 'active' | 'expired';
}

export interface ListingBumpStateResult {
  ok: boolean;
  /** The live bump, when one exists — null means no marker, no boost. */
  active: ListingBumpState | null;
  /** The most recent bump row (active or expired) — owner history. */
  latest: ListingBumpState | null;
  /** The server fee table for the durations it supports. */
  pricing: BumpPricingRow[];
}

export interface CreateListingBumpResult {
  ok: boolean;
  bump?: ListingBumpState;
  replayed?: boolean;
}

/** Owner-gated bump state + the server fee table. */
export async function fetchListingBumpState(
  listingId: string,
): Promise<ListingBumpStateResult> {
  return fetchJson<ListingBumpStateResult>(
    `/listings/${encodeURIComponent(listingId)}/bump`,
  );
}

/**
 * Create + charge a bump. `durationDays` selects the server-priced window;
 * `idempotencyKey` defaults to a stable client id so a retried submit never
 * double-charges. Throws on 402/409 with the server's reason in the payload.
 */
export async function createListingBump(input: {
  listingId: string;
  durationDays: BumpDurationDays;
  idempotencyKey?: string;
}): Promise<CreateListingBumpResult> {
  return fetchJson<CreateListingBumpResult>(
    `/listings/${encodeURIComponent(input.listingId)}/bump`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        durationDays: input.durationDays,
        idempotencyKey: input.idempotencyKey ?? createStableId('bump'),
      }),
    },
  );
}