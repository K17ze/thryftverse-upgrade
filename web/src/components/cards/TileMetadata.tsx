'use client';

import type {
  DiscoveryListingSummary,
  DiscoverySellerSummary,
} from '@/lib/contracts/domain';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { formatPrice, type DisplayPriceTarget } from '@/lib/utils/format';
import { useDisplayCurrency } from '@/lib/currency';
import { isUsableUri } from '@/lib/utils/media';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';
import { hasFreeDelivery } from '@/components/filters/filterTypes';
import { formatClock, formatDuration } from '@/lib/data/fixtures-auctions';
import { listingIdentity } from '@/lib/utils/listingAlt';
import { resolveAuctionUrgencyBand } from '../../../../packages/domain/auctionStatus';

/**
 * Quiet auction attribute row for a tile carrying live-auction state
 * (F5 — eBay's `£X · N bids · Ends in h:mm` grammar). Each leg renders
 * only when the wire carried it: browse rows emit `auctionEndsAt` alone
 * today, so "Ends in …" shows without a fabricated bid count. Under the
 * final hour the time flips to the ticking clock shape the auctions hub
 * uses; the tile is a snapshot, not a live clock — hydration is
 * suppressed on the time text rather than faking a stable render.
 */
function auctionMeta(
  item: DiscoveryListingSummary,
  display?: DisplayPriceTarget,
): {
  text: string;
  tone: string;
} | null {
  if (item.isSold || item.status === 'sold' || !item.auctionEndsAt) return null;
  const endsAt = Date.parse(item.auctionEndsAt);
  if (!Number.isFinite(endsAt)) return null;
  const msToEnd = endsAt - Date.now();
  const parts: string[] = [];
  if (typeof item.currentBid === 'number') {
    parts.push(formatPrice(item.currentBid, 'GBP', display));
  }
  if (typeof item.bidCount === 'number') {
    parts.push(`${item.bidCount} ${item.bidCount === 1 ? 'bid' : 'bids'}`);
  }
  if (msToEnd <= 0) {
    parts.push('Ended');
    return { text: parts.join(' · '), tone: 'text-text-muted' };
  }
  /* Which band this close falls in comes from the shared clock authority, the same one the auction
   * cards and the app's rails read. This file had its own 5-minute constant and imported another
   * file's hour. */
  const band = resolveAuctionUrgencyBand(msToEnd);
  parts.push(`Ends in ${band !== 'none' ? formatClock(msToEnd) : formatDuration(msToEnd)}`);
  return {
    text: parts.join(' · '),
    tone:
      band === 'finalMinutes'
        ? 'font-semibold text-danger-text'
        : band === 'endingSoon'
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

/**
 * TileMetadata — coherent-identity grammar (eBay item-tile v2.2):
 * disclosure → brand+title as one identity line (brand merged only where it
 * adds information, on the authored commerce rung `item-title` 16/600) →
 * price + struck original + the demand signal as ONE wrapping baseline row
 * (`price-list` 16/700 — "£86  £110 · ♥ 120", the native HomeDiscoveryCard
 * grammar) → (authenticity) size · condition → auction market state →
 * seller-attribution footer.
 * The two objects a tile carries are "what it is" then "what it costs",
 * weight-differentiated 600/700 at one size — the pairing the type scale
 * in app/globals.css authorises for the commerce rung and the tile is the
 * surface it exists for. Seller attribution is a text-caption line under
 * the media, never an on-media chip (bare-media grammar); absent `seller`
 * it lives on PDP.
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
  // Vinted's price anatomy at compare-time: the base price stays dominant,
  // the fee-inclusive total rides beside it as a quiet caption ("£3.00
  // £3.85 incl. protection"). The figure is the server's (commerce block
  // sum or the list wire's buyerProtectionFeeGbp derivation) — never a
  // client-guessed rate — and a zero/absent fee renders nothing.
  const inclusiveTotal =
    !item.isSold &&
    item.status !== 'sold' &&
    item.price != null &&
    typeof item.priceWithProtection === 'number' &&
    item.priceWithProtection > item.price
      ? item.priceWithProtection
      : null;
  // Display-currency pref — converts the price row + struck original +
  // auction bid post-hydration; GBP renders until a real rate exists.
  const { formatPrice: formatDisplayPrice, target: displayTarget } =
    useDisplayCurrency();
  const facts = [item.size, item.condition].filter(Boolean).join(' · ');
  const sellerHandle = seller?.username?.trim() || null;
  const auction = auctionMeta(item, displayTarget);

  const identity = listingIdentity(item.title, item.brand ?? null);

  // Demand signal (F6) — one competitive proof per tile, strongest first:
  // offers on the table > board saves > likes, thresholded at 2 so a
  // lone like or a fabricated "0 offers" never renders. Counts come from
  // the wire's engagement rollup; absent fields pick the next signal.
  // It rides the price row (the native shared price/social-proof row) —
  // not its own footer line.
  const demand: { icon: 'heart' } | { icon?: never; label: string } | null =
    typeof item.activeOfferCount === 'number' && item.activeOfferCount >= 2
      ? { label: `${item.activeOfferCount} active offers` }
      : typeof item.collectionSaveCount === 'number' &&
          item.collectionSaveCount >= 2
        ? { label: `${item.collectionSaveCount} board saves` }
        : item.likes != null && item.likes >= 2
          ? { icon: 'heart' }
          : null;

  // "or Best Offer" (F2) — a qualification of the offer, rendered on the
  // facts line so the price line carries only the price. The platform
  // has no per-listing opt-out, so `openToOffers` is the resolved truth
  // (domain.listingOpenToOffers); suppressed on auction tiles where the
  // market-state row owns the slot and offer-on-live-auction isn't a
  // proven flow to advertise.
  const showBestOffer = item.openToOffers === true && auction === null;

  /* The qualification line is ONE line, composed in order of decision value:
     size · condition · who pays postage · whether it can be negotiated. It is
     composed here rather than rendered as wrapping flex because a row of tiles
     is read as a field, and a row whose secondary line is one line on three
     tiles and two on the fourth reads as broken furniture — measured: the same
     instrument that showed the price baseline drift (97-root-cause-diagnosis
     §RC3) showed this line adding 40px of caption variance on /browse at 390px
     once postage joined it. One line with an ellipsis cuts the LEAST
     decision-bearing phrase first, and the full text stays in the DOM (the
     ellipsis is visual only) and in the title, so nothing is lost to a
     reader who asks. */
  // Postage slot (migration 424) — the eBay/Vinted compare-time figure. A
  // seller-DECLARED cost renders as "£X postage" (0 renders "Free delivery");
  // an undeclared row keeps the posture-only claim. The declared figure is
  // seller-stated — the checkout quote stays the authority, and the tooltip
  // says so rather than letting the tile imply a platform guarantee.
  const declaredPostage =
    typeof item.shippingCostMinor === 'number' && item.shippingCostMinor >= 0
      ? item.shippingCostMinor
      : null;
  const postageLabel =
    declaredPostage !== null
      ? declaredPostage === 0
        ? 'Free delivery'
        : `${formatDisplayPrice(declaredPostage / 100)} postage`
      : isFreePostage
        ? 'Free delivery'
        : null;
  const factsLine = [
    facts,
    postageLabel,
    showBestOffer ? 'Offers welcome' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const factsTooltip =
    declaredPostage !== null && declaredPostage > 0
      ? `${factsLine} — seller-stated postage; the checkout quote is authoritative`
      : isFreePostage
        ? `${factsLine} — ${SELLER_COVERED_POSTAGE_LABEL}`
        : factsLine || undefined;

  return (
    <div className="flex flex-col px-0.5 pt-2">
      {/* C2 (audit §8.11): the tile is media + identity + price, so the
          identity is the dominant text object — brand merged only where it
          adds information, on `item-title` (16px/600), the role the type
          scale in app/globals.css authors for exactly this pairing, carrying
          the full wording in a two-line budget.
          BUDGET, not a limit: `.identity-budget` reserves two lines whether
          the copy fills one or both. The reason is measured
          (docs/research/uiux-parity-2026-10/97-root-cause-diagnosis-2026-10-12.md
          §RC3): a 1-line title reserved 21px and a 2-line title reserved 42px,
          so the price — the one value a shopper compares across a row — sat
          36px apart inside one row of /browse, while the same instrument on
          eBay measured 0px and on Depop 2px. The benchmarks get their baseline
          from a fixed content budget, not from measurement; this makes ours
          fixed the same way. The paid-placement disclosure left this block for
          the same reason: its 15px line pushed every promoted tile's price
          down against its neighbours (the other half of that 36px), and it
          qualifies the placement rather than the item — it now sits on the
          media as a MediaBadge.
          Price holds the price-list role (16px/700) — same size, higher
          weight, which is how Depop (16/16 bold) and Vinted (15/15 bold)
          render the same two objects — with its struck original, and the
          size · condition facts under it.
          MANDATORY, at every column count — no width tier here, and
          the reason is a ratio, not a breakpoint. The metadata block's
          width is a fixed fraction of its slot at every rung, so the
          text block scales with the media above it: denser grids get
          proportionally QUIETER, not louder. A tier here would also
          contradict the app's own tokens, which hold the tile identity
          at one size across column counts. */}
      <p className="identity-budget text-item-title text-text-primary" title={identity}>
        {identity}
      </p>
      {/* Price + social proof share ONE wrapping baseline row (native
          HomeDiscoveryCard grammar — "£86  £110 · ♥ 120"): the payable
          price and its struck original on the price rung, then the demand
          signal as a muted cluster, all baseline-aligned with ~8px column /
          ~2px row gaps so a wrapped cluster drops cleanly to its own line.
          Wrapping is now deliberate — what the baseline diagnosis banned was
          postage joining the cost line mid-flow, not a cluster taking a
          second line of its own. The demand cluster is decorative like the
          facts row: the tile's aria-label already announces the likes. */}
      {item.price != null || demand ? (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {item.price != null ? (
            <span className="flex items-baseline gap-x-1.5">
              <span className="tnum text-price-list text-text-primary">
                {formatDisplayPrice(item.price)}
              </span>
              {hasPriceDrop ? (
                <s className="tnum text-caption text-text-muted">
                  <span className="sr-only">Was </span>
                  {formatDisplayPrice(item.originalPrice!)}
                </s>
              ) : null}
              {inclusiveTotal != null ? (
                <span
                  className="tnum text-caption text-text-muted"
                  title="Item price plus the platform buyer-protection fee"
                >
                  {formatDisplayPrice(inclusiveTotal)} incl. protection
                </span>
              ) : null}
            </span>
          ) : null}
          {demand ? (
            demand.icon === 'heart' ? (
              <span className="flex items-center gap-1 text-caption text-text-muted">
                <Icon name="heart" filled size={11} className="shrink-0" />
                <span className="tnum">{item.likes}</span>
              </span>
            ) : (
              <span className="tnum min-w-0 truncate text-caption text-text-muted">
                {demand.label}
              </span>
            )
          ) : null}
        </p>
      ) : null}
      {factsLine || isVerifiedAuthentic ? (
        <p
          className="mt-0.5 flex items-center gap-x-1 overflow-hidden text-caption text-text-secondary"
          title={factsTooltip}
        >
          {isVerifiedAuthentic ? (
            <>
              <Icon name="verified" size={12} className="shrink-0 text-commerce-trust" />
              <span className="sr-only">Authenticity verified</span>
            </>
          ) : null}
          {factsLine ? <span className="min-w-0 truncate">{factsLine}</span> : null}
        </p>
      ) : null}
      {/* Auction market state (F5) — eBay's attribute-row grammar; each
          leg renders only when the wire carried it. Winning the slot
          suppresses the offer line below: on a live auction the
          countdown is the market truth, and offer-on-auction isn't a
          proven flow to advertise. */}
      {auction ? (
        <p className={`mt-0.5 text-caption ${auction.tone}`}>
          <span className="tnum" suppressHydrationWarning>
            {auction.text}
          </span>
        </p>
      ) : null}
      {/* Footer meta — the demand signal moved up onto the price row, so
          this line now carries only the quiet seller attribution (when the
          wall opted in). Honest gating: only a real handle renders — a
          seller with no username is no identity. Decorative like the
          facts row: the tile's aria-label already announces "by @handle". */}
      {sellerHandle ? (
        // <div>, not <p> — Avatar's root is a div, and a block inside a
        // paragraph is invalid HTML that React flags as a hydration risk.
        <div className="mt-0.5 flex items-center gap-1.5 text-caption text-text-muted">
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
        </div>
      ) : null}
    </div>
  );
}
