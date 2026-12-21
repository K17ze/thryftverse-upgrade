/**
 * listingTileAlt — the product tile's accessible name, generated from the
 * listing row rather than hand-written (audit §1.8: Vinted's measured
 * card alt is "Old Navy Leggings, brand: H&M, condition: New without
 * tags, size: 24M | 2T/2, 5.00 $ …" — a data-complete label assembled
 * from fields, and StockX's "Product Tile Link" is the failure mode this
 * replaces). Every field self-omits when absent — no "brand: undefined".
 *
 * One generator for the whole tile surface: ProductTile feeds it to the
 * cover AppImage alt, the TileVideo aria-label, and the stretched-link
 * aria-label, so every consumer (masonry feed, rails, recommendation
 * breaks) announces the identical string.
 */

import type { DiscoveryListingSummary } from '@/lib/contracts/domain';
import { formatPrice } from './format';

type TileAltFields = Pick<
  DiscoveryListingSummary,
  | 'title'
  | 'brand'
  | 'condition'
  | 'size'
  | 'price'
  | 'originalPrice'
  | 'priceWithProtection'
  | 'isSold'
  | 'status'
>;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One identity, brand-first only when the brand adds information: if
 *  it already occurs as a complete brand anywhere in the title — at a
 *  whitespace or Unicode-punctuation boundary (space, hyphen, en/em
 *  dash, slash, parens, colon) — the title's own wording stands ("Polo
 *  Ralph Lauren Harrington Jacket" stays itself, brand stays "Ralph
 *  Lauren"). Otherwise the identity is "Brand Title". */
export function listingIdentity(title: string, brand: string | null): string {
  const trimmedTitle = title.trim();
  const trimmedBrand = brand?.trim() ?? '';
  if (!trimmedBrand) return trimmedTitle;
  const occurs = new RegExp(
    `(^|[\\s\\p{P}])${escapeRegExp(trimmedBrand)}(?=$|[\\s\\p{P}])`,
    'iu',
  ).test(trimmedTitle);
  return occurs ? trimmedTitle : `${trimmedBrand} ${trimmedTitle}`;
}

export function listingTileAlt(item: TileAltFields): string {
  const parts: string[] = [item.title?.trim() || 'Listing'];
  if (item.brand) parts.push(`brand: ${item.brand}`);
  if (item.condition) parts.push(`condition: ${item.condition}`);
  if (item.size) parts.push(`size: ${item.size}`);
  const price = formatPrice(item.price);
  if (price) parts.push(price);
  // Vinted's measured card name carries the fee-inclusive total beside the
  // base price ("£3.00, £3.85") — price honesty at compare-time, so the
  // PDP never feels like a price ambush. Server-computed figure only.
  if (
    typeof item.priceWithProtection === 'number' &&
    item.price != null &&
    item.priceWithProtection > item.price &&
    !item.isSold &&
    item.status !== 'sold'
  ) {
    parts.push(`${formatPrice(item.priceWithProtection)} incl. protection`);
  }
  // Markdown rows keep the struck reference price in the name — the same
  // "was" grammar the tile's metadata and the old hand-built label used.
  if (
    typeof item.originalPrice === 'number' &&
    item.price != null &&
    item.originalPrice > item.price
  ) {
    parts.push(`was ${formatPrice(item.originalPrice)}`);
  }
  if (item.isSold || item.status === 'sold') parts.push('Sold');
  return parts.join(', ');
}
