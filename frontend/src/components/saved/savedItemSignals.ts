/**
 * Saved-surface signal derivations — pure functions over Listing fields.
 *
 * Honesty contract (eBay watchlist parity pass):
 *  - `auctionEndsAt` is server-sourced (live auctions join in feed/search
 *    and saved-lists payloads — see services/savedListsApi.ts). Signals
 *    render only when the field is
 *    present AND still in the future. Absent data stays absent: no
 *    fabricated scarcity, no inferred watchers, no guessed price history.
 *  - `status` lifecycle values come straight from the backend row. A *hold* is not a status: an
 *    item another buyer is checking out, an item its seller has hidden and an item a live auction
 *    is running on are all the same `status = 'paused'` row, and what separates them is
 *    `listings.pause_source` (migration 305), which the API now serves as `holdSource` through
 *    packages/domain/listingHold.js. Reading `status === 'reserved'` here was a claim the database
 *    can never answer — no migration admits 'reserved' to `listings.status` — so the branch that
 *    existed for exactly this case could not fire.
 *  - There is NO stock/quantity field anywhere in the contract, so
 *    "Almost gone" / "Last one" scarcity pills are impossible to render
 *    honestly and are deliberately not derived here.
 *  - `originalPrice > price` is the only real price-drop signal; a
 *    "lowest price in 30 days" claim has no backing field.
 */
import type { Listing } from '../../domain';
import { isCheckoutHeldListing } from '../../../../packages/domain/listingHold';

type EndsAtCarrier = { auctionEndsAt?: string | null };
type StatusCarrier = {
  status?: Listing['status'];
  holdSource?: Listing['holdSource'];
  isSold?: boolean;
};

/**
 * Milliseconds until the live auction ends, or null when the listing has
 * no live auction (absent field, unparseable, or already ended). An ended
 * auction is never surfaced as "ending soon" — the terminal state belongs
 * to the auction surfaces, not the saved grid.
 */
export function liveAuctionMsRemaining(item: EndsAtCarrier, nowMs: number): number | null {
  if (typeof item.auctionEndsAt !== 'string' || item.auctionEndsAt.length === 0) {
    return null;
  }
  const endsAtMs = Date.parse(item.auctionEndsAt);
  if (!Number.isFinite(endsAtMs)) return null;
  const remaining = endsAtMs - nowMs;
  return remaining > 0 ? remaining : null;
}

/** Count of items carrying a genuinely live auction end time. */
export function countLiveAuctions<T extends EndsAtCarrier>(
  items: readonly T[],
  nowMs: number,
): number {
  return items.reduce((n, item) => (liveAuctionMsRemaining(item, nowMs) !== null ? n + 1 : n), 0);
}

/**
 * "Ending soon" segment — keep only items with a live auction clock and
 * order soonest-first. Non-auction rows are excluded rather than sunk to
 * the bottom so the segment never implies an end time the data lacks.
 */
export function filterLiveAuctionsSoonest<T extends EndsAtCarrier>(
  items: readonly T[],
  nowMs: number,
): T[] {
  return items
    .filter((item) => liveAuctionMsRemaining(item, nowMs) !== null)
    .sort(
      (a, b) =>
        (liveAuctionMsRemaining(a, nowMs) ?? 0) - (liveAuctionMsRemaining(b, nowMs) ?? 0),
    );
}

/**
 * Compact "time left" fragment for the one-line tile metadata.
 * `< 1h` → "42m" · `< 2d` → "5h 12m" · otherwise → "3d 4h".
 * This is a duration only — callers wrap it in translated copy
 * ("Ends in {time}") so the phrase stays localisable.
 */
export function formatEndsInDuration(msRemaining: number): string {
  const totalMinutes = Math.max(1, Math.floor(msRemaining / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** The single availability/lifecycle signal a saved tile may claim. */
export type SavedSignalKind = 'endingSoon' | 'reserved' | 'paused';

/**
 * Pick the ONE honest signal line for a saved tile, or null.
 * Priority: a live auction clock always wins (it is time-critical and
 * actionable); holds follow. Sold is handled separately by the tile's existing
 * scrim — it is never returned here.
 *
 * "Reserved" is claimed from the hold provenance, never from the status: `checkout_reservation` is
 * the only reason the database states an end for, which is what makes the word safe to put in
 * front of someone who is waiting for that item. A pause whose provenance is missing, unknown, or
 * belongs to a seller / an auction / a co-own asset stays the generic "Paused" — the app may say
 * the item is not on sale, but it may not invent why.
 */
export function resolveSavedSignalKind(
  item: EndsAtCarrier & StatusCarrier,
  nowMs: number,
): SavedSignalKind | null {
  if (item.isSold === true || item.status === 'sold') return null;
  if (liveAuctionMsRemaining(item, nowMs) !== null) return 'endingSoon';
  if (isCheckoutHeldListing(item)) return 'reserved';
  if (item.status === 'paused') return 'paused';
  return null;
}
