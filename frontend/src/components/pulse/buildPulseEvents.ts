/**
 * Pulse feed event builder — the pure model behind PulseFeedScreen.
 *
 * The feed only carries what actually happens: live auctions, new listings
 * and real markdowns. The old 'sold' activity type was declared but never
 * produced (no data source emits it) — removed rather than kept as dead
 * grammar that a filter or a11y label could still name.
 *
 * Everything time-relative takes `now` as an argument so the caller can pin
 * a ticking clock and the module stays deterministic under test.
 */
import type { ListingMediaDerivative } from '../../contracts/listingMedia';

export type PulseEventType = 'auction_live' | 'fresh_drop' | 'price_drop';

export interface PulseEvent {
  id: string;
  type: PulseEventType;
  title: string;
  /** The listing's brand when it carries one; null otherwise. The card renders
   *  no subtitle row in that case rather than restating a fabricated platform
   *  name over the brand slot (a label that merely names the obvious object). */
  subtitle: string | null;
  image: string;
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: { x: number; y: number } | null;
  derivatives?: ListingMediaDerivative[];
  meta: string;
  metaAccent?: boolean;
  routeId?: string;
  timestamp: number;
}

// Minimal input shapes — what the builder actually reads, not the full
// domain records. Screen-side types (Listing, customAuction) satisfy them.
export interface PulseListingInput {
  id: string;
  title?: string;
  brand?: string | null;
  price: number;
  originalPrice?: number;
  createdAt?: string;
  images?: string[];
  // Minimal media element — what the card pipeline reads. The real
  // ListingMediaRecord is assignable to this (all its extra fields are
  // ignored here), which keeps the input shape honest without forcing
  // callers to fabricate full records in tests.
  media?: Array<{
    uri: string;
    blurhash?: string | null;
    lqip?: string | null;
    focalPoint?: { x: number; y: number } | null;
    derivatives?: ListingMediaDerivative[];
  }>;
}

export interface PulseAuctionInput {
  id: string;
  listingId: string;
  title: string;
  image: string;
  currentBid: number;
  startsAt: string;
  endsAt: string;
}

export interface PulseCopy {
  auctionSubtitle: (currentBid: number) => string;
  auctionMeta: (endsAtMs: number) => string;
  freshDropTitle: (listing: PulseListingInput) => string;
  freshDropMeta: (listing: PulseListingInput) => string;
  priceDropTitle: (listing: PulseListingInput) => string;
  priceDropMeta: (listing: PulseListingInput, dropPct: number) => string;
}

const FRESH_DROP_LIMIT = 10;
const PRICE_DROP_LIMIT = 6;
// Price-drop rows carry no real markdown timestamp; anchoring them at now-1h
// keeps them mid-feed (below live auctions, above the oldest fresh drops)
// instead of pretending a freshness the data doesn't have.
const PRICE_DROP_AGE_MS = 3_600_000;

export function buildPulseEvents(
  listings: PulseListingInput[],
  auctions: PulseAuctionInput[],
  now: number,
  copy: PulseCopy,
): PulseEvent[] {
  const items: PulseEvent[] = [];

  for (const a of auctions) {
    const startsAtMs = new Date(a.startsAt).getTime();
    const endsAtMs = new Date(a.endsAt).getTime();
    if (now >= startsAtMs && now < endsAtMs) {
      items.push({
        id: `auction_${a.id}`,
        type: 'auction_live',
        title: a.title,
        subtitle: copy.auctionSubtitle(a.currentBid),
        image: a.image,
        meta: copy.auctionMeta(endsAtMs),
        metaAccent: true,
        routeId: a.listingId,
        timestamp: endsAtMs });
    }
  }

  const recent = [...listings]
    .sort((a, b) => (b.createdAt ? Date.parse(b.createdAt) : 0) - (a.createdAt ? Date.parse(a.createdAt) : 0))
    .slice(0, FRESH_DROP_LIMIT);
  for (const l of recent) {
    const primaryMedia = l.media?.[0];
    items.push({
      id: `drop_${l.id}`,
      type: 'fresh_drop',
      title: l.title ?? copy.freshDropTitle(l),
      subtitle: l.brand ?? null,
      image: primaryMedia?.uri ?? l.images?.[0] ?? '',
      blurhash: primaryMedia?.blurhash ?? null,
      lqip: primaryMedia?.lqip ?? null,
      focalPoint: primaryMedia?.focalPoint ?? null,
      derivatives: primaryMedia?.derivatives,
      meta: copy.freshDropMeta(l),
      routeId: l.id,
      timestamp: l.createdAt ? Date.parse(l.createdAt) : now });
  }

  listings
    .filter((l) => l.originalPrice !== undefined && l.originalPrice > l.price)
    .slice(0, PRICE_DROP_LIMIT)
    .forEach((l) => {
      const dropPct = Math.round(((l.originalPrice! - l.price) / l.originalPrice!) * 100);
      const primaryMedia = l.media?.[0];
      items.push({
        id: `drop_${l.id}_price`,
        type: 'price_drop',
        title: l.title ?? copy.priceDropTitle(l),
        subtitle: l.brand ?? null,
        image: primaryMedia?.uri ?? l.images?.[0] ?? '',
        blurhash: primaryMedia?.blurhash ?? null,
        lqip: primaryMedia?.lqip ?? null,
        focalPoint: primaryMedia?.focalPoint ?? null,
        derivatives: primaryMedia?.derivatives,
        meta: copy.priceDropMeta(l, dropPct),
        metaAccent: true,
        routeId: l.id,
        timestamp: now - PRICE_DROP_AGE_MS });
    });

  return items.sort((a, b) => b.timestamp - a.timestamp);
}
