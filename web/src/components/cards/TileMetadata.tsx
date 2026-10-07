'use client';

import type {
  DiscoveryListingSummary,
  DiscoverySellerSummary,
} from '@/lib/contracts/domain';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import { isUsableUri } from '@/lib/utils/media';
import { DATA_MODE } from '@/lib/api/client';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';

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
 * TileMetadata — Vestiaire structure with eBay's "Was" price:
 * disclosure → brand → title → (authenticity) size · condition →
 * price + struck original + free delivery → seller/likes footer.
 * Seller attribution is a text-meta line under the media, never an
 * on-media chip (bare-media grammar); absent `seller` it lives on PDP.
 */
export function TileMetadata({ item, seller }: TileMetadataProps) {
  // W30-A: the order write honours listings.shipping_payer — a 'seller'
  // line bills the buyer £0, so the covered claim is true in live mode.
  // A bare "0 shipping" price still isn't a payer flag — fixture only.
  const isFreePostage =
    item.shippingPayer === 'seller' ||
    (DATA_MODE !== 'live' &&
      typeof item.shippingPrice === 'number' &&
      item.shippingPrice === 0);
  const isVerifiedAuthentic = item.authenticity?.status === 'verified';
  const hasPriceDrop =
    !item.isSold &&
    item.status !== 'sold' &&
    typeof item.originalPrice === 'number' &&
    item.price != null &&
    item.originalPrice > item.price;
  const facts = [item.size, item.condition].filter(Boolean).join(' · ');
  const sellerHandle = seller?.username?.trim() || null;
  const hasLikes = item.likes != null && item.likes > 0;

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
      {/* Footer meta — one muted line carrying seller attribution (when
          the wall opted in) and the engagement count (Depop's heart
          texture). Honest gating: only a real handle and a real positive
          count render — live rows may carry neither, and a seller with
          no username is no identity. Decorative like the facts row: the
          tile's aria-label already announces "by @handle". */}
      {sellerHandle || hasLikes ? (
        <p className="mt-0.5 flex items-center gap-1.5 text-meta text-text-muted">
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
          {sellerHandle && hasLikes ? <span aria-hidden>·</span> : null}
          {hasLikes ? (
            <span className="flex shrink-0 items-center gap-1">
              <Icon name="heart" size={12} className="shrink-0" />
              <span className="tnum">{item.likes}</span>
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
