/**
 * structuredData.ts — schema.org projections of rows the server already holds.
 *
 * The charter rule, applied to crawlers instead of customers: no claim
 * without a field. An offer with no price, a rating with no review
 * aggregate, a return window no seller set, a brand a listing never carried
 * — each stays out of the JSON, and nothing here backfills a value the
 * `/listings/:id` contract omitted. The nodes are built from the same
 * domain types the UI renders, so a crawler and a customer read the same
 * row and cannot be told two different things about it.
 *
 * Three omissions are decisions, not gaps:
 *  - Auction listings carry no `offers`. A live bid is not a price, and
 *    schema.org has no honest Offer shape for "currently £X, decided at
 *    <time>"; a Product carrying a wrong price is worse for the crawler
 *    than a Product carrying none. The auction window itself stays visible
 *    on the page, where the app can state it properly.
 *  - Result surfaces carry no `ItemList`. `/search` and `/category` rows
 *    are client-owned — a server-rendered ItemList would describe a page
 *    state the server never resolved. Those pages get `CollectionPage` +
 *    breadcrumb, which the server can prove.
 *  - No `WebSite`/`SearchAction` node. Google retired the sitelinks search
 *    box, so the node would describe an affordance no surface renders.
 *
 * Prices are GBP because that is the only currency the catalogue stores
 * (`formatPrice` has one locale family); a `priceCurrency` that disagreed
 * with the price on the page would be the exact mismatch this file exists
 * to prevent.
 */

import type { Listing } from '@/lib/contracts/domain';
import {
  isSoldListing,
  resolveListingCapabilityReason,
} from '../../../../packages/domain/listingCapabilities';
import { getMediaRecordForUri, isLocalMediaUri, isUsableUri, isVideoUri } from '@/lib/utils/media';
import { listingIdentity } from '@/lib/utils/listingAlt';
import { absoluteSitePath } from './siteOrigin';

export const JSON_LD_CONTEXT = 'https://schema.org';
export const PRICE_CURRENCY = 'GBP';

/** Node shape is deliberately loose: every value below is either a literal
 *  this module controls or a field lifted from a typed contract, and JSON
 *  serialisation is the only consumer. */
export type JsonLdNode = Record<string, unknown>;

const AVAILABILITY = {
  inStock: 'https://schema.org/InStock',
  soldOut: 'https://schema.org/SoldOut',
} as const;

const ITEM_CONDITION = {
  new: 'https://schema.org/NewCondition',
  used: 'https://schema.org/UsedCondition',
} as const;

export const HELP_RETURNS_PATH = '/help/returns';

/* ------------------------------------------------------------------ paths */

export function listingPath(id: string): string {
  return `/item/${encodeURIComponent(id)}`;
}

export function listingUrl(id: string): string {
  return absoluteSitePath(listingPath(id));
}

export function categoryPath(slug: string): string {
  return `/category/${encodeURIComponent(slug)}`;
}

/** The PLP's description — the same sentence `generateMetadata` writes into
 *  `<meta name="description">`, exported so the structured node and the
 *  meta tag cannot drift into two different descriptions of one page. */
export function categoryDescription(name: string): string {
  return `Shop second-hand ${name.toLowerCase()} from independent sellers on Thryftverse.`;
}

export function homeCrumb() {
  return { name: 'Home', url: absoluteSitePath('/') };
}

/* -------------------------------------------------------------- traversal */

export interface Crumb {
  name: string;
  url: string;
}

/** A one-item trail says nothing a canonical URL doesn't already say, so a
 *  breadcrumb is emitted only when there is a hierarchy to describe. */
export function breadcrumbNode(crumbs: Crumb[]): JsonLdNode | null {
  const trail = crumbs.filter((c) => c.name.trim() && c.url);
  if (trail.length < 2) return null;
  return {
    '@context': JSON_LD_CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name.trim(),
      item: crumb.url,
    })),
  };
}

/** A department the server resolved is a real page with a real name — that
 *  is enough to describe it. Its result rows are not, so `mainEntity` is
 *  absent by design (see the header). */
export function collectionPageNode(category: {
  slug: string;
  name: string;
  image?: string | null;
}): JsonLdNode | null {
  const name = category.name.trim();
  if (!name) return null;
  const url = absoluteSitePath(categoryPath(category.slug));
  const node: JsonLdNode = {
    '@context': JSON_LD_CONTEXT,
    '@type': 'CollectionPage',
    '@id': url,
    name,
    url,
    description: categoryDescription(name),
  };
  const image = mediaUrl(category.image);
  if (image) node.image = image;
  return node;
}

/* ----------------------------------------------------------------- media */

/** A crawler can only fetch an absolute http(s) URL. Root-relative media
 *  URIs are same-origin assets and are absolute-ised; `blob:`/`data:`
 *  (local file picks that never reached storage) and video files are
 *  skipped rather than asserted as images. */
function mediaUrl(uri: string | null | undefined): string | null {
  if (!isUsableUri(uri)) return null;
  const value = uri.trim();
  if (isVideoUri(value) || isLocalMediaUri(value)) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith('/')) return absoluteSitePath(value);
  return null;
}

/** `ImageObject` where the pipeline measured the asset, a bare URL where it
 *  didn't — the dimensions are a claim about the file, not a nicety. */
type ImageNode = string | { '@type': string; url: string; width: number; height: number };

function imageNodes(listing: Listing): ImageNode[] {
  const nodes: ImageNode[] = [];
  for (const uri of listing.images ?? []) {
    const url = mediaUrl(uri);
    if (!url) continue;
    const record = getMediaRecordForUri(listing.media, uri);
    const width = record?.width ?? listing.mediaWidth ?? null;
    const height = record?.height ?? listing.mediaHeight ?? null;
    if (
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      width <= 0 ||
      height <= 0
    ) {
      nodes.push(url);
      continue;
    }
    nodes.push({ '@type': 'ImageObject', url, width, height });
  }
  return nodes;
}

/* ----------------------------------------------------------------- offer */

/**
 * Availability the row can actually support.
 *
 * A completed sale — including a row the API still spells `reserved`, which resolves to a sale — is
 * SoldOut. A listing the platform will not take an order for has no offer to describe, so the Offer is
 * omitted: paused, held by another buyer's checkout, held by an auction or a co-owned unit, queued for
 * a future date, held by a review, withdrawn, unpriced, seller-less.
 *
 * A claim this vocabulary cannot read is omitted rather than assumed purchasable. This module used to
 * treat an absent `status` as purchasable "because that is what the PDP does"; the PDP no longer does
 * — an unreadable claim answers `status_unknown` and shows no buy control. Mirroring the UI is still
 * the point, so the mirroring follows the UI to the stricter answer.
 */
function availabilityOf(listing: Listing): string | null {
  // One question, one answer: this is the same decision the buy dock renders
  // (lib/commerce/capabilities), resolved in packages/domain/listingCapabilities. A page that promises
  // Google an offer for a listing its own buy panel refuses to sell is a page whose markup and UI
  // disagree — which is the failure this module exists to avoid.
  //
  // A sold listing is SoldOut, including a row the API still spells `reserved`: that spelling resolves
  // to a completed sale, and `LimitedAvailability` was describing it as still on offer.
  if (isSoldListing(listing)) return AVAILABILITY.soldOut;
  // Everything else the platform will not take an order for — paused, held by someone else's
  // checkout, queued for a future date, held by a review, withdrawn, unpriced — has no offer to
  // describe, so the Offer is omitted rather than qualified.
  return resolveListingCapabilityReason(listing) === null ? AVAILABILITY.inStock : null;
}

/** schema.org's two-state vocabulary is coarser than the catalogue's. The
 *  fine-grained condition stays in `additionalProperty` below; this maps
 *  only the claim schema.org actually asks — new or second-hand. */
function itemConditionOf(condition: Listing['condition']): string {
  return condition === 'New with tags' || condition === 'New without tags'
    ? ITEM_CONDITION.new
    : ITEM_CONDITION.used;
}

/** The seller, and only the seller's published aggregate. `rating` and
 *  `reviewCount` travel together on the seller row; one without the other
 *  is a number with no denominator, so nothing is emitted. */
function sellerNode(listing: Listing): JsonLdNode | null {
  const username = listing.seller?.username?.trim();
  if (!username) return null;
  const node: JsonLdNode = {
    '@type': 'Person',
    name: username,
    url: absoluteSitePath(`/u/${encodeURIComponent(username)}`),
  };
  const rating = listing.seller?.rating;
  const reviewCount = listing.seller?.reviewCount;
  if (
    typeof rating === 'number' &&
    Number.isFinite(rating) &&
    typeof reviewCount === 'number' &&
    Number.isFinite(reviewCount) &&
    reviewCount > 0
  ) {
    node.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: rating,
      reviewCount,
    };
  }
  return node;
}

function offerNode(listing: Listing, url: string): JsonLdNode | null {
  if (listing.auctionEndsAt != null) return null;
  const availability = availabilityOf(listing);
  if (!availability) return null;
  if (typeof listing.price !== 'number' || !Number.isFinite(listing.price) || listing.price < 0) {
    return null;
  }
  const offer: JsonLdNode = {
    '@type': 'Offer',
    url,
    price: listing.price,
    priceCurrency: PRICE_CURRENCY,
    availability,
    itemCondition: itemConditionOf(listing.condition),
  };
  const seller = sellerNode(listing);
  if (seller) offer.seller = seller;
  return offer;
}

/* -------------------------------------------------- shipping and returns */

/** Landed-cost facts the row states. `shippingPayer === 'seller'` bills the
 *  buyer £0 (the same reading the tile's "Free delivery" line and the order
 *  write use), so the structured claim is 0, not "free" as prose. */
function shippingNode(listing: Listing): JsonLdNode | null {
  const covered = listing.shippingPayer === 'seller';
  const declared =
    typeof listing.shippingPrice === 'number' &&
    Number.isFinite(listing.shippingPrice) &&
    listing.shippingPrice >= 0
      ? listing.shippingPrice
      : null;
  const minimumShippingPrice = covered ? 0 : declared;
  if (minimumShippingPrice === null) return null;
  return {
    '@type': 'ShippingDetails',
    shippingTerms: { '@type': 'ShippingPriceInfo', minimumShippingPrice },
  };
}

/** Returns are the anxiety Baymard's 2026 benchmark ties to a fifth of
 *  cart abandonment, and a machine-readable policy is the one form of it a
 *  comparison surface can actually read. Only a stated window is emitted:
 *  `accepted === null` means the server did not say, and no enum is honest
 *  about a policy nobody set. */
function returnPolicyNode(listing: Listing): JsonLdNode | null {
  const policy = listing.returnPolicy;
  if (!policy || policy.accepted !== true) return null;
  const windowDays = policy.windowDays;
  if (typeof windowDays !== 'number' || !Number.isFinite(windowDays) || windowDays <= 0) {
    return null;
  }
  return {
    '@type': 'MerchantReturnPolicy',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    numericalReturnTime: windowDays,
    returnLink: absoluteSitePath(HELP_RETURNS_PATH),
  };
}

/* --------------------------------------------------- spec as data, not chrome */

/** The specification fields the row carries. They live here rather than in
 *  another meta tag because the 2026 product-page finding is a completeness
 *  finding: the answer has to be machine-readable at the decision point,
 *  not only visible to a shopper who scrolls far enough to find it. */
function additionalProperties(listing: Listing): JsonLdNode[] {
  const entries: JsonLdNode[] = [];
  const size = listing.size?.trim();
  if (size) entries.push({ '@type': 'PropertyValue', name: 'Size', value: size });
  const condition = listing.condition?.trim();
  if (condition) {
    entries.push({ '@type': 'PropertyValue', name: 'Condition', value: condition });
  }
  const material = listing.materialComposition?.trim();
  if (material) {
    entries.push({ '@type': 'PropertyValue', name: 'Material composition', value: material });
  }
  return entries;
}

/* ---------------------------------------------------------------- product */

export interface ProductNodeOptions {
  /** Canonical URL override. Defaults to this deployment's `/item/<id>`. */
  url?: string;
}

/** `name` uses `listingIdentity` — the same brand-then-title grammar the
 *  tile's accessible name, the image alt and the stretched-link label use,
 *  so the crawler's product name and the one a screen reader announces are
 *  the same string. */
export function productNode(
  listing: Listing,
  options: ProductNodeOptions = {},
): JsonLdNode | null {
  const name = listingIdentity(listing.title, listing.brand ?? null);
  if (!name) return null;
  const url = options.url ?? listingUrl(listing.id);

  const node: JsonLdNode = {
    '@context': JSON_LD_CONTEXT,
    '@type': 'Product',
    '@id': url,
    name,
    url,
  };

  const description = listing.description?.trim();
  if (description) node.description = description;

  const images = imageNodes(listing);
  if (images.length === 1) node.image = images[0];
  else if (images.length > 1) node.image = images;

  const brand = listing.brand?.trim();
  if (brand) node.brand = { '@type': 'Brand', name: brand };

  const properties = additionalProperties(listing);
  if (properties.length) node.additionalProperty = properties;

  const offer = offerNode(listing, url);
  if (offer) node.offers = offer;

  const shipping = shippingNode(listing);
  if (shipping) node.shippingDetails = shipping;

  const returns = returnPolicyNode(listing);
  if (returns) node.hasMerchantReturnPolicy = returns;

  return node;
}

/* ------------------------------------------------------------- rendering */

/** JSON for the inside of a `<script type="application/ld+json">`.
 *
 *  `JSON.stringify` escapes quotes and control characters but leaves `<`,
 *  `>` and `&` raw — and a listing title containing `</script>` would end
 *  the element and print the remainder of the document as text. Line
 *  separators U+2028/U+2029 are legal in JSON strings but were legal in
 *  JavaScript string literals until ES2018, so they are escaped for the
 *  same reason. All five are escaped as `\uXXXX` so the payload parses back
 *  to the identical value. */
const SCRIPT_ESCAPES: Record<string, string> = {
  '&': '\\u0026',
  '<': '\\u003c',
  '>': '\\u003e',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

export function jsonLdScriptBody(nodes: JsonLdNode[]): string {
  const payload = nodes.length === 1 ? nodes[0] : nodes;
  return JSON.stringify(payload).replace(
    /[&<>\u2028\u2029]/g,
    (character) => SCRIPT_ESCAPES[character],
  );
}
