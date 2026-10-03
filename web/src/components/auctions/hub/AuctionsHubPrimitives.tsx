import type { AuctionLifecycle } from '@/lib/contracts/auction';
import type { AttentionKind } from '@/components/auctions';

export type AuctionScope = AuctionLifecycle | 'watching';

export const AUCTION_SCOPES: { value: AuctionScope; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'ended', label: 'Results' },
  { value: 'watching', label: 'Watching' },
];

export const AUCTION_EMPTY_COPY: Record<AuctionScope, { title: string; subtitle: string }> = {
  live: {
    title: 'Nothing on the block',
    subtitle: 'Live auctions land here the moment they open.',
  },
  upcoming: {
    title: 'Nothing scheduled',
    subtitle: 'Auctions surface here ahead of their opening bid.',
  },
  ended: {
    title: 'No closed auctions',
    subtitle: 'Closed hammers and their results settle here.',
  },
  watching: {
    title: 'Not watching anything',
    subtitle: 'Watch an auction from its page and it stays pinned here.',
  },
};

/** Scope-empty recovery — one honest CTA that moves the viewer to the
 *  scope most likely to have stock. An empty live board points at the
 *  programme (what's coming up); everything else routes back to live.
 *  Selling stays on the header's Create action — an empty browse board
 *  is a browsing problem, not a listing prompt. */
export const AUCTION_EMPTY_ACTION: Record<
  AuctionScope,
  { label: string; scope: AuctionScope }
> = {
  live: { label: 'See upcoming auctions', scope: 'upcoming' },
  upcoming: { label: 'Browse live auctions', scope: 'live' },
  ended: { label: 'Browse live auctions', scope: 'live' },
  watching: { label: 'Browse live auctions', scope: 'live' },
};

/** Server attention reasons that carry personal state — a null reason is
 *  a market highlight, which the personal strip must not impersonate, so
 *  it falls through to the local derivation. */
export const ATTENTION_REASON_KIND: Record<string, AttentionKind> = {
  won_action: 'won',
  outbid: 'outbid',
  leading_ending: 'leading',
  leading: 'leading',
  watching_ending: 'watching',
};

/** A preset price band for the board's price filter — bounds map onto
 *  the wire's inclusive priceMin/priceMax (GBP). */
export interface AuctionPriceBand {
  key: string;
  label: string;
  priceMin?: number;
  priceMax?: number;
}

/** Preset ranges offered over the facet's live price spectrum. */
export const AUCTION_PRICE_BANDS: AuctionPriceBand[] = [
  { key: 'under-25', label: 'Under £25', priceMax: 25 },
  { key: '25-100', label: '£25–100', priceMin: 25, priceMax: 100 },
  { key: '100-250', label: '£100–250', priceMin: 100, priceMax: 250 },
  { key: '250-plus', label: '£250+', priceMin: 250 },
];

/** A band only renders while it intersects the facet's real [min, max]
 *  spectrum — a chip that can match nothing is a dead filter, so it's
 *  never offered. */
export function priceBandVisible(
  band: AuctionPriceBand,
  min: number,
  max: number,
): boolean {
  return (
    min <= (band.priceMax ?? Number.POSITIVE_INFINITY) &&
    max >= (band.priceMin ?? 0)
  );
}
