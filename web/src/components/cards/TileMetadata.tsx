'use client';

import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';

interface TileMetadataProps {
  item: DiscoveryListingSummary;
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
 * price + struck original + free delivery. Seller lives on PDP.
 */
export function TileMetadata({ item }: TileMetadataProps) {
  const isFreePostage =
    item.shippingPayer === 'seller' ||
    (typeof item.shippingPrice === 'number' && item.shippingPrice === 0);
  const isVerifiedAuthentic = item.authenticity?.status === 'verified';
  const hasPriceDrop =
    !item.isSold &&
    item.status !== 'sold' &&
    typeof item.originalPrice === 'number' &&
    item.price != null &&
    item.originalPrice > item.price;
  const facts = [item.size, item.condition].filter(Boolean).join(' · ');

  return (
    <div className="flex flex-col px-0.5 pt-2">
      {item.disclosure ? (
        <span className="text-meta font-medium text-text-muted">{item.disclosure}</span>
      ) : null}
      <h3 className="flex flex-col">
        <span className="clamp-1 text-body font-semibold text-text-primary">
          {item.brand ?? item.title}
        </span>
        {item.brand ? (
          <span className="clamp-1 text-body text-text-secondary">
            {stripBrandPrefix(item.title, item.brand)}
          </span>
        ) : null}
      </h3>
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
          <span className="tnum text-body-large font-bold text-text-primary">
            {formatPrice(item.price)}
          </span>
          {hasPriceDrop ? (
            <s className="tnum text-meta text-text-muted">
              <span className="sr-only">Was </span>
              {formatPrice(item.originalPrice!)}
            </s>
          ) : null}
          {isFreePostage ? (
            <span className="text-meta font-medium text-commerce-trust">Free delivery</span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
