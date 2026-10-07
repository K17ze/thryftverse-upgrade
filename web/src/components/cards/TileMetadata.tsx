'use client';

import type {
  DiscoveryListingSummary,
  DiscoverySellerSummary,
} from '@/lib/contracts/domain';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import { isUsableUri } from '@/lib/utils/media';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';
import { hasFreeDelivery } from '@/components/filters/filterTypes';
import { URGENT_MS } from '@/components/auctions/AuctionCountdown';
import { formatClock, formatDuration } from '@/lib/data/fixtures-auctions';

/** Final-five-minutes threshold — the same escalation boundary the
 *  auctions board's countdownUrgency uses. */
const AUCTION_FINAL_MS = 5 * 60_000;

/**
 * Quiet auction attribute row for a tile carrying live-auction state
 * (F5 — eBay's `£X · N bids · Ends in h:mm` grammar). Each leg renders
 * only when the wire carried it: browse rows emit `auctionEndsAt` alone
 * today, so "Ends in …" shows without a fabricated bid count. Under the
 * final hour the time flips to the ticking clock shape the auctions hub
 * uses; the tile is a snapshot, not a live clock — hydration is
 * suppressed on the time text rather than faking a stable render.
 */
function auctionMeta(item: DiscoveryListingSummary): {
  text: string;
  tone: string;
} | null {
  if (item.isSold || item.status === 'sold' || !item.auctionEndsAt) return null;
  const endsAt = Date.parse(item.auctionEndsAt);
  if (!Number.isFinite(endsAt)) return null;
  const msToEnd = endsAt - Date.now();
  const parts: string[] = [];
  if (typeof item.currentBid === 'number') parts.push(formatPrice(item.currentBid));
  if (typeof item.bidCount === 'number') {
    parts.push(`${item.bidCount} ${item.bidCount === 1 ? 'bid' : 'bids'}`);
  }
  if (msToEnd <= 0) {
    parts.push('Ended');
    return { text: parts.join(' · '), tone: 'text-text-muted' };
  }
  parts.push(`Ends in ${msToEnd < URGENT_MS ? formatClock(msToEnd) : formatDuration(msToEnd)}`);
  return {
    text: parts.join(' · '),
    tone:
      msToEnd < AUCTION_FINAL_MS
        ? 'font-semibold text-danger-text'
        : msToEnd < URGENT_MS
          ? 'text-warning-text'
          : 'text-text-muted',
  };
}

interface TileMetadataProps {
  item: DiscoveryListingSummary;
  /** Opt-in seller identity (discovery walls only) — rendered as the
   *  quiet footer attribution line, so the media stays bare. Pre-gated
   *  by the tile on a real handle; null keeps the footer likes-only. */
  seller?: DiscoverySellerSummary | null;
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Titles often lead with the brand ("Adidas Samba OG" under brand
 *  "Adidas") — drop a redundant brand prefix (brand + space, hyphen,
 *  dash or colon) for display only; empty remainders keep the title. */
function stripBrandPrefix(title: string, brand: string): string {
  const stripped = title
    .replace(new RegExp(`^${escapeRegExp(brand)}[\\s\\-–—:]+`, 'i'), '')
    .trim();
  return stripped.length > 0 ? stripped : title;
}

/**
 * TileMetadata — Vestiaire structure with eBay's "Was" price and
 * attribute rows:
 * disclosure → brand → title → (authenticity) size · condition →
 * price + struck original + free delivery → auction state | or Best
 * Offer → seller/demand footer.
 * Seller attribution is a text-meta line under the media, never an
 * on-media chip (bare-media grammar); absent `seller` it lives on PDP.
 */
export function TileMetadata({ item, seller }: TileMetadataProps) {
  // W30-A: the order write honours listings.shipping_payer — a 'seller'
  // line bills the buyer £0, so the covered claim is true in live mode.
  // The shared predicate (filterTypes.hasFreeDelivery) keeps the tile's
  // claim identical to the "Free delivery" facet's counting rule: a bare
  // declared £0 counts only where a payer flag can't arrive (fixtures).
  const isFreePostage = hasFreeDelivery(item);
  const isVerifiedAuthentic = item.authenticity?.status === 'verified';
  const hasPriceDrop =
    !item.isSold &&
    item.status !== 'sold' &&
    typeof item.originalPrice === 'number' &&
    item.price != null &&
    item.originalPrice > item.price;
  const facts = [item.size, item.condition].filter(Boolean).join(' · ');
  const sellerHandle = seller?.username?.trim() || null;
  const auction = auctionMeta(item);

  // Demand row (F6) — one competitive signal per tile, strongest first:
  // offers on the table > board saves > likes, thresholded at 2 so a
  // lone like or a fabricated "0 offers" never renders. Counts come from
  // the wire's engagement rollup; absent fields pick the next signal.
  const demand: { icon: 'heart' } | { icon?: never; label: string } | null =
    typeof item.activeOfferCount === 'number' && item.activeOfferCount >= 2
      ? { label: `${item.activeOfferCount} offers on the table` }
      : typeof item.collectionSaveCount === 'number' &&
          item.collectionSaveCount >= 2
        ? { label: `saved to ${item.collectionSaveCount} boards` }
        : item.likes != null && item.likes >= 2
          ? { icon: 'heart' }
          : null;

  // "or Best Offer" (F2) — quiet meta line under the price. The platform
  // has no per-listing opt-out, so `openToOffers` is the resolved truth
  // (domain.listingOpenToOffers); suppressed on auction tiles where the
  // market-state row owns the slot and offer-on-live-auction isn't a
  // proven flow to advertise.
  const showBestOffer = item.openToOffers === true && auction === null;

  return (
    <div className="flex flex-col px-0.5 pt-2">
      {item.disclosure ? (
        <span className="text-meta text-text-muted">{item.disclosure}</span>
      ) : null}
      <p className="flex flex-col">
        {/* C2 (audit §8.11): the tile is media + brand + price, so the
            brand is the dominant text object — item-title (18/600,
            designTokens.itemTitle parity with the app) — the title sits
            one step below as supporting copy, and price rises to the
            price-list role. The old 14-semibold/16-bold pair put every
            line inside a 2px band, which is the flat-middle tell
            measured at 91%.
            MANDATORY, at every column count — no width tier here, and
            the reason is a ratio, not a breakpoint. The metadata block's
            width is a fixed fraction of its slot at every rung, so the
            text block scales with the media above it: 2-up mobile
            (170px block, 212px media) is 48/212 = 0.23 text-to-media,
            5-up desktop (296/370) is 0.13. Denser grids get
            proportionally QUIETER, not louder — the "shouted chrome"
            worry only bites where a grid over-packs against its own
            cap (see GalleriaFeaturedAssets, 0.29 at 6-up). A tier here
            would also contradict the app's own tokens: the mobile tile
            is 18px at 2 columns. */}
        <span className="clamp-1 text-item-title text-text-primary">
          {item.brand ?? item.title}
        </span>
        {item.brand ? (
          <span className="clamp-1 text-body text-text-secondary">
            {stripBrandPrefix(item.title, item.brand)}
          </span>
        ) : null}
      </p>
      {facts || isVerifiedAuthentic ? (
        <p className="mt-0.5 flex items-center gap-1 text-meta text-text-muted">
          {isVerifiedAuthentic ? (
            <>
              <Icon name="verified" size={12} className="shrink-0 text-commerce-trust" />
              <span className="sr-only">Authenticity verified</span>
            </>
          ) : null}
          <span className="clamp-1">{facts}</span>
        </p>
      ) : null}
      {item.price != null ? (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          <span className="tnum text-price-list text-text-primary">
            {formatPrice(item.price)}
          </span>
          {hasPriceDrop ? (
            <s className="tnum text-meta text-text-muted">
              <span className="sr-only">Was </span>
              {formatPrice(item.originalPrice!)}
            </s>
          ) : null}
          {isFreePostage ? (
            <span className="text-meta text-commerce-trust">{SELLER_COVERED_POSTAGE_LABEL}</span>
          ) : null}
        </p>
      ) : null}
      {/* Auction market state (F5) — eBay's attribute-row grammar; each
          leg renders only when the wire carried it. Winning the slot
          suppresses the offer line below: on a live auction the
          countdown is the market truth, and offer-on-auction isn't a
          proven flow to advertise. */}
      {auction ? (
        <p className={`mt-0.5 text-meta ${auction.tone}`}>
          <span className="tnum" suppressHydrationWarning>
            {auction.text}
          </span>
        </p>
      ) : showBestOffer ? (
        // "or Best Offer" (F2) — the quiet attribute row eBay appends
        // to offerable cards; resolved offerability, never a guess.
        <p className="mt-0.5 text-meta text-text-muted">or Best Offer</p>
      ) : null}
      {/* Footer meta — one muted line carrying seller attribution (when
          the wall opted in) and the strongest demand signal (F6: offers
          on the table > board saves > likes, each real and ≥2 — a lone
          like is noise, not proof). Honest gating: only a real handle
          and a real count render — live rows may carry neither, and a
          seller with no username is no identity. Decorative like the
          facts row: the tile's aria-label already announces "by @handle". */}
      {sellerHandle || demand ? (
        // <div>, not <p> — Avatar's root is a div, and a block inside a
        // paragraph is invalid HTML that React flags as a hydration risk.
        <div className="mt-0.5 flex items-center gap-1.5 text-meta text-text-muted">
          {sellerHandle ? (
            <>
              {seller != null && isUsableUri(seller.avatar) ? (
                <Avatar src={seller.avatar} name={seller.username} size={16} />
              ) : null}
              <span className="min-w-0 truncate">@{sellerHandle}</span>
              {seller?.verified === true ? (
                <Icon
                  name="verified"
                  size={11}
                  filled
                  className="shrink-0 text-commerce-trust"
                />
              ) : null}
            </>
          ) : null}
          {sellerHandle && demand ? <span aria-hidden>·</span> : null}
          {demand ? (
            demand.icon === 'heart' ? (
              <span className="flex shrink-0 items-center gap-1">
                <Icon name="heart" size={12} className="shrink-0" />
                <span className="tnum">{item.likes}</span>
              </span>
            ) : (
              <span className="tnum min-w-0 truncate">{demand.label}</span>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
