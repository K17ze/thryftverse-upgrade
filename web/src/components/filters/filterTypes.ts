/**
 * Filter-domain types + option constants — single source of truth for the
 * search, category and browse surfaces. Mirrors mobile filterTypes.ts:
 * brands/sizes are multi-select arrays (union semantics within a facet,
 * same as Vinted/eBay), sorts include the mobile 'Most liked' option.
 *
 * The module also owns the URL contract for facets — every active
 * refinement serialises into search params (filtersFromParams /
 * writeFilterParams) so a filtered view is shareable and replays exactly
 * on back/forward. The same codec feeds savedSearch.searchHref and the
 * conv-search hand-off, so all three writers agree on the wire shape:
 *
 *   ?category=women,men&condition=Good|Very good&brand=Levi's&size=M,UK%209
 *   &colour=Black,Navy&min=10&max=80&sold=1&sale=1
 *
 * Multi-value params are comma-joined with each value individually
 * URI-encoded, so a value containing a literal comma still round-trips.
 */

import type { Listing, ListingCondition } from '@/lib/contracts/domain';
import { listingOpenToOffers } from '@/lib/contracts/domain';
import { COLOR_VOCAB } from '@/components/visualsearch/visualSearchTypes';

export type SortKey =
  | 'relevance'
  | 'newest'
  | 'most-liked'
  | 'price-asc'
  | 'price-desc'
  | 'delivered-asc'
  | 'discount-desc'
  | 'ending-soon';

// Labels use native casing (frontend filterTypes.ts: 'Newest',
// 'Price: Low to High', 'Most liked'). The rendered label lives in
// SortDropdown — 'relevance' displays as "Best match" only while a query
// supplies real match scores, otherwise "Most liked" (the honest name
// for the engagement fallback the sort actually runs).
export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'newest', label: 'Newest' },
  { value: 'most-liked', label: 'Most liked' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
  // eBay "Price + Shipping: lowest first" — the landed-cost sort. Client-
  // only like 'discount-desc' (no backend enum): the wire maps it to the
  // nearest sticker-price order and RefinedResults re-sorts the loaded set.
  { value: 'delivered-asc', label: 'Price + delivery: Low to High' },
  { value: 'discount-desc', label: 'Biggest discount' },
];

/** "Ending soon" only applies to auction listings — meaningless for
 *  fixed-price browse/search, so it is excluded unless the context is
 *  auction-scoped (mirrors native filterTypes.getContextualSortOptions). */
export const AUCTION_SORT_OPTION: { value: SortKey; label: string } = {
  value: 'ending-soon',
  label: 'Ending soon',
};

export function isAuctionSortContext(
  categoryId: string,
  searchQuery?: string,
): boolean {
  return (
    categoryId.toLowerCase().includes('auction') ||
    (searchQuery?.toLowerCase().includes('auction') ?? false)
  );
}

export function getContextualSortOptions(
  categoryId: string,
  searchQuery?: string,
): { value: SortKey; label: string }[] {
  return isAuctionSortContext(categoryId, searchQuery)
    ? [...SORT_OPTIONS, AUCTION_SORT_OPTION]
    : SORT_OPTIONS;
}

/** Every parseable `?sort=` value — includes the contextual auction key so
 *  a shared/bookmarked auction sort survives reload (useSortParam). */
export const ALL_SORT_VALUES: readonly string[] = [
  ...SORT_OPTIONS.map((o) => o.value),
  AUCTION_SORT_OPTION.value,
];

export const CONDITION_OPTIONS: ListingCondition[] = [
  'New with tags',
  'New without tags',
  'Very good',
  'Good',
  'Satisfactory',
];

/** eBay "Seller rating" refinement floors — one-decimal rungs shared by the
 *  rail and the sheet. The server compares the UNROUNDED published-review
 *  average, and an unrated seller never passes any floor (no rating is not
 *  a good rating), so the options state floors, not stars. No counts ride
 *  these rows: the facet engine tallies option values, not floors. */
export const SELLER_RATING_FLOORS = [4.5, 4, 3, 2, 1] as const;

export interface ListingFilters {
  conditions: ListingCondition[];
  priceMin: number | null;
  priceMax: number | null;
  /** Category slugs — empty means any category (multi-select, OR'd). */
  categories: string[];
  /** Size fragments — multi-select, OR'd substring match. */
  sizes: string[];
  /** Brand names — multi-select, OR'd substring match. */
  brands: string[];
  /** Selected colours — multi-select, OR'd. Vocabulary names when the value
   *  matches COLOR_VOCAB; otherwise the seller-declared value verbatim
   *  (migration 418 made the server's declared-colour vocabulary the
   *  authority — the URL must carry what the rail offered). */
  colours: string[];
  /** Selected declared materials — multi-select, OR'd. The server owns the
   *  vocabulary (listings.material, migration 418); values ride verbatim. */
  materials: string[];
  /** Sold listings are excluded unless this is on — eBay "Sold items". */
  includeSold: boolean;
  /** Depop "On sale" — keep only marked-down listings (originalPrice
   *  above the current price). Client-only like `colours`: no backend
   *  facet exists, so it narrows the loaded set, never the wire. */
  onSale: boolean;
  /** eBay "Buying format → Accepts offers" — keep only listings the
   *  platform can actually take an offer on (domain.listingOpenToOffers).
   *  Client-only: no offers param exists on the wire. */
  openToOffers: boolean;
  /** eBay "Free shipping" — keep only seller-covered delivery rows
   *  (hasFreeDelivery). Client-only: /listings and /search/listings don't
   *  emit a postage filter param today. */
  freeDelivery: boolean;
  /** eBay "Seller rating" floor — keep only listings whose seller's
   *  published-review average is at or above this (0–5). Server-backed on
   *  all three result routes (unrated sellers never pass, even at 0). */
  minSellerRating: number | null;
}

export const EMPTY_FILTERS: ListingFilters = {
  conditions: [],
  priceMin: null,
  priceMax: null,
  categories: [],
  sizes: [],
  brands: [],
  colours: [],
  materials: [],
  includeSold: false,
  onSale: false,
  openToOffers: false,
  freeDelivery: false,
  minSellerRating: null,
};

/** Badge count on the filter entry point — one per selected value. */
export function countActiveFilters(f: ListingFilters): number {
  return (
    f.conditions.length +
    (f.priceMin != null || f.priceMax != null ? 1 : 0) +
    f.categories.length +
    f.sizes.length +
    f.brands.length +
    f.colours.length +
    f.materials.length +
    (f.includeSold ? 1 : 0) +
    (f.onSale ? 1 : 0) +
    (f.openToOffers ? 1 : 0) +
    (f.freeDelivery ? 1 : 0) +
    (f.minSellerRating != null ? 1 : 0)
  );
}

// ---------------------------------------------------------------------------
// Listing colour extraction — which canonical colour names a listing's own
// text mentions (title + description + subcategory). Strict semantics: the
// colour facet only keeps listings that provably name the colour — the same
// vocabulary the conv-search parser and the visual-search engine use.
// ---------------------------------------------------------------------------

/** Lowercase, fold diacritics, unify apostrophes, collapse whitespace. */
function normalizeForColour(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Substring match requiring non-alphanumeric boundaries on both ends —
 *  so "tan" doesn't match inside "sustainability". */
function mentionsWord(text: string, phrase: string): boolean {
  let from = 0;
  for (;;) {
    const i = text.indexOf(phrase, from);
    if (i === -1) return false;
    const before = i === 0 ? ' ' : text[i - 1];
    const after = i + phrase.length >= text.length ? ' ' : text[i + phrase.length];
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    from = i + 1;
  }
}

/** Canonical colour names a listing's own text mentions — may be empty. */
export function listingColourNames(l: Listing): string[] {
  const text = normalizeForColour(
    `${l.title} ${l.description} ${l.subcategory ?? ''}`,
  );
  return COLOR_VOCAB.filter((c) =>
    c.aliases.some((a) => mentionsWord(text, a)),
  ).map((c) => c.name);
}

/** The colour names a listing PROVES — the declared attribute first (the
 *  seller's own statement, migration 418's projection), the text heuristic
 *  only as the fallback for rows that declare nothing. Facet counting,
 *  client-side narrowing and the tile's colour chrome all read this one
 *  resolver, so no surface can claim a colour the row doesn't state. */
export function listingProvenColourNames(l: Listing): string[] {
  const declared = typeof l.colour === 'string' ? l.colour.trim() : '';
  if (declared) return [declared];
  return listingColourNames(l);
}

/** The material a listing declares — the column projection first, the
 *  attributes map as the detail payload's spelling of the same fact.
 *  Null when the row declares nothing (never guessed from text). */
export function listingDeclaredMaterial(l: Listing): string | null {
  if (typeof l.material === 'string' && l.material.trim()) {
    return l.material.trim().toLowerCase();
  }
  const fromAttributes = l.attributes?.material;
  if (typeof fromAttributes === 'string' && fromAttributes.trim()) {
    return fromAttributes.trim().toLowerCase();
  }
  return null;
}

/** Display formatting for server facet values — the generated columns store
 *  lowercased values; a rail option reads better title-cased. Pure display:
 *  the selected VALUE stays the stored lowercase string the server binds. */
export function titleCaseFacetLabel(value: string): string {
  return value.replace(/(^|\s|\/|-)\S/g, (match) => match.toUpperCase());
}

/** On-sale predicate — a real compare-at baseline above the current
 *  price (the same evidence the "was £X" strike-through and the
 *  discount-desc sort read). */
export function isOnSale(l: Listing): boolean {
  return l.originalPrice != null && l.originalPrice > l.price;
}

/**
 * Free-delivery predicate — the same honesty rule the tile's postage
 * claim uses (TileMetadata). `shippingPayer === 'seller'` is free on the
 * wire (the order write bills the buyer £0 — W30-A). A bare declared
 * £0 with no payer flag is fixture data stating free delivery — live
 * rows can't reach it (the backend emits no shipping_price column), so
 * it stays honest without a DATA_MODE fork. A buyer-paid row is never
 * free, even with a £0 price declared alongside it.
 */
export function hasFreeDelivery(l: {
  shippingPayer?: string | null;
  shippingPrice?: number | null;
}): boolean {
  return (
    l.shippingPayer === 'seller' ||
    (l.shippingPayer == null && l.shippingPrice === 0)
  );
}

export function applyListingFilters(
  listings: Listing[],
  f: ListingFilters,
): Listing[] {
  const brands = f.brands.map((b) => b.trim().toLowerCase()).filter(Boolean);
  const sizes = f.sizes.map((s) => s.trim().toLowerCase()).filter(Boolean);
  const categories = f.categories.map((c) => c.toLowerCase());
  return listings.filter((l) => {
    if (!f.includeSold && (l.isSold || l.status === 'sold')) return false;
    if (f.conditions.length > 0 && !f.conditions.includes(l.condition)) {
      return false;
    }
    if (f.priceMin != null && l.price < f.priceMin) return false;
    if (f.priceMax != null && l.price > f.priceMax) return false;
    if (
      categories.length > 0 &&
      !categories.includes(l.category.toLowerCase())
    ) {
      return false;
    }
    // Union semantics within a dimension — any selected value suffices.
    if (
      brands.length > 0 &&
      !brands.some((b) => (l.brand ?? '').toLowerCase().includes(b))
    ) {
      return false;
    }
    if (
      sizes.length > 0 &&
      !sizes.some((s) => (l.size ?? '').toLowerCase().includes(s))
    ) {
      return false;
    }
  if (f.colours.length > 0) {
    // Declared-first proof (listingProvenColourNames) — a row that states
    // its colour is matched on the statement; the text heuristic only
    // qualifies rows that declare nothing.
    const named = listingProvenColourNames(l).map((n) => n.toLowerCase());
    if (!f.colours.some((c) => named.includes(c.trim().toLowerCase()))) return false;
  }
  if (f.materials.length > 0) {
    // Declared material only — a row that declares no material never
    // qualifies for a material selection (exact match, like the server).
    const declared = listingDeclaredMaterial(l);
    if (!declared || !f.materials.some((m) => m.trim().toLowerCase() === declared)) {
      return false;
    }
  }
    // On sale = a real markdown — the listing carries a was-price that
    // exceeds its current price. No baseline, no discount claim.
    if (f.onSale && !isOnSale(l)) return false;
    // Open to offers — the platform rule, not a wire facet: an offerable
    // listing is a buyable one (domain.listingOpenToOffers).
    if (f.openToOffers && !listingOpenToOffers(l)) return false;
    // Free delivery — seller-covered postage or a declared £0 fixture
    // (hasFreeDelivery); buyer-paid and undeclared postage don't qualify.
    if (f.freeDelivery && !hasFreeDelivery(l)) return false;
    // Seller-rating floor — the same "no rating is not a good rating"
    // rule the server applies (unrated sellers never pass, even at 0).
    // The card's rating is the one-decimal display value; comparing it
    // here can only be as strict as the server's unrounded comparison
    // (round-half-up of an average at or above a one-decimal floor is
    // never below that floor), so this narrowing never drops a row the
    // server kept — it makes fixture mode honest about the same rule.
    if (f.minSellerRating != null) {
      const rating = l.seller?.rating;
      if (rating == null || rating < f.minSellerRating) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Sorting — 'relevance' is a real ranking: when the caller supplies query
// match scores (searchMatch) they lead; otherwise popularity is the honest
// default order (Vinted/Depop relevance ≈ engagement). Deterministic — the
// listing id breaks exact ties.
// ---------------------------------------------------------------------------

function engagementScore(l: Listing): number {
  return (
    Math.log1p(l.likes) * 2 +
    Math.log1p(l.views ?? 0) +
    (l.isBumped ? 1 : 0)
  );
}

/** Fractional markdown vs the was-price; listings with no baseline return
 *  -1 so they sort to the tail instead of posing as undiscounted. */
function discountScore(l: Listing): number {
  return l.originalPrice && l.originalPrice > l.price
    ? (l.originalPrice - l.price) / l.originalPrice
    : -1;
}

/** The buyer-visible landed cost — sticker + the postage the BUYER pays.
 *  Seller-covered postage is genuinely £0 to the buyer (W30-A). A
 *  buyer-paid or undeclared payer contributes the declared shippingPrice
 *  when the wire carries one — the backend has no shipping_price column
 *  today, so the common live case is "postage cost unknown". */
function deliveredPrice(l: Listing): number {
  const postage =
    l.shippingPayer === 'seller'
      ? 0
      : typeof l.shippingPrice === 'number'
        ? l.shippingPrice
        : 0;
  return l.price + postage;
}

/** Tiebreak rank for equal delivered totals — rows whose postage is
 *  KNOWN rank ahead of rows where delivery cost is undeclared, so an
 *  unknown-postage listing can't quietly pose as the cheapest delivery.
 *  seller-covered (0) → declared price (1) → unknown (2). */
function postageCertainty(l: Listing): number {
  if (l.shippingPayer === 'seller') return 0;
  if (typeof l.shippingPrice === 'number') return 1;
  return 2;
}

export function sortListings(
  listings: Listing[],
  sort: SortKey,
  relevanceScores?: ReadonlyMap<string, number>,
): Listing[] {
  const out = [...listings];
  switch (sort) {
    case 'relevance':
      out.sort(
        (a, b) =>
          (relevanceScores?.get(b.id) ?? 0) - (relevanceScores?.get(a.id) ?? 0) ||
          engagementScore(b) - engagementScore(a) ||
          a.id.localeCompare(b.id),
      );
      break;
    case 'newest':
      out.sort(
        (a, b) =>
          new Date(b.createdAt ?? 0).getTime() -
          new Date(a.createdAt ?? 0).getTime(),
      );
      break;
    case 'most-liked':
      out.sort(
        (a, b) =>
          b.likes - a.likes ||
          new Date(b.createdAt ?? 0).getTime() -
            new Date(a.createdAt ?? 0).getTime() ||
          a.id.localeCompare(b.id),
      );
      break;
    case 'price-asc':
      out.sort((a, b) => a.price - b.price || a.id.localeCompare(b.id));
      break;
    case 'price-desc':
      out.sort((a, b) => b.price - a.price || a.id.localeCompare(b.id));
      break;
    // Landed cost, lowest first — sticker + buyer postage (F3). Rows with
    // undeclared postage compare on sticker and lose equal-total ties to
    // rows whose postage is known (postageCertainty) — documented
    // tiebreak, never silently treated as £0.
    case 'delivered-asc':
      out.sort(
        (a, b) =>
          deliveredPrice(a) - deliveredPrice(b) ||
          postageCertainty(a) - postageCertainty(b) ||
          a.id.localeCompare(b.id),
      );
      break;
    case 'discount-desc':
      out.sort(
        (a, b) =>
          discountScore(b) - discountScore(a) ||
          engagementScore(b) - engagementScore(a) ||
          a.id.localeCompare(b.id),
      );
      break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// URL codec — facet params round-trip exactly through these two functions.
// Multi-value params join values with ',' after per-value encoding; the
// legacy shape (scalar brand/size/category, no colour/sold keys) parses to
// the same filter set it described before.
// ---------------------------------------------------------------------------

export const FILTER_PARAM_KEYS = [
  'category',
  'condition',
  'brand',
  'size',
  'colour',
  'material',
  'min',
  'max',
  'sold',
  'sale',
  'offers',
  'freeship',
  'rating',
] as const;

/** ','-joined list where each item was encodeURIComponent'd — a literal
 *  comma inside a value survives the split (it arrives as %2C). */
function splitList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((piece) => {
      try {
        return decodeURIComponent(piece.trim());
      } catch {
        return piece.trim();
      }
    })
    .filter(Boolean);
}

function joinList(values: string[]): string {
  return values.map((v) => encodeURIComponent(v)).join(',');
}

/**
 * Parse facet params into a full filter set. Unknown values are dropped
 * rather than guessed — a misspelled condition or colour names nothing,
 * so it seeds nothing.
 */
export function filtersFromParams(
  params: Pick<URLSearchParams, 'get'>,
): ListingFilters {
  const rawConditions = params.get('condition');
  const conditions = (rawConditions?.split('|') ?? []).filter(
    (c): c is ListingCondition => (CONDITION_OPTIONS as string[]).includes(c),
  );
  const min = params.get('min');
  const max = params.get('max');
  // Colour values: vocabulary names canonicalise to the vocab spelling;
  // anything else passes through verbatim — since migration 418 the
  // SERVER's declared-colour vocabulary is the authority, and dropping a
  // declared value the rail offered would make the URL unshareable.
  const rawColours = splitList(params.get('colour')).map((c) => {
    const vocab = COLOR_VOCAB.find(
      (v) => v.name.toLowerCase() === c.trim().toLowerCase(),
    );
    return vocab ? vocab.name : c.trim();
  }).filter(Boolean);
  const materials = splitList(params.get('material')).map((m) => m.trim()).filter(Boolean);
  const rawRating = params.get('rating');
  const ratingNum = rawRating != null && rawRating.trim() !== '' ? Number(rawRating) : NaN;
  const minSellerRating =
    Number.isFinite(ratingNum) && ratingNum >= 0 && ratingNum <= 5 ? ratingNum : null;
  return {
    conditions,
    categories: splitList(params.get('category')),
    brands: splitList(params.get('brand')),
    sizes: splitList(params.get('size')),
    colours: rawColours,
    materials,
    priceMin: min != null && !Number.isNaN(Number(min)) ? Number(min) : null,
    priceMax: max != null && !Number.isNaN(Number(max)) ? Number(max) : null,
    includeSold: params.get('sold') === '1' || params.get('sold') === 'true',
    onSale: params.get('sale') === '1' || params.get('sale') === 'true',
    openToOffers:
      params.get('offers') === '1' || params.get('offers') === 'true',
    freeDelivery:
      params.get('freeship') === '1' || params.get('freeship') === 'true',
    minSellerRating,
  };
}

/**
 * Write the facet params of `f` onto `sp` — existing facet keys are cleared
 * first so the result is exactly the current filter set (non-facet params
 * like q/sort/sub are untouched).
 */
export function writeFilterParams(
  sp: URLSearchParams,
  f: ListingFilters,
): void {
  for (const key of FILTER_PARAM_KEYS) sp.delete(key);
  if (f.categories.length > 0) {
    sp.set('category', joinList(f.categories.map((c) => c.toLowerCase())));
  }
  if (f.conditions.length > 0) sp.set('condition', f.conditions.join('|'));
  if (f.brands.length > 0) sp.set('brand', joinList(f.brands));
  if (f.sizes.length > 0) sp.set('size', joinList(f.sizes));
  if (f.colours.length > 0) sp.set('colour', joinList(f.colours));
  if (f.materials.length > 0) sp.set('material', joinList(f.materials));
  if (f.priceMin != null) sp.set('min', String(f.priceMin));
  if (f.priceMax != null) sp.set('max', String(f.priceMax));
  if (f.includeSold) sp.set('sold', '1');
  if (f.onSale) sp.set('sale', '1');
  if (f.openToOffers) sp.set('offers', '1');
  if (f.freeDelivery) sp.set('freeship', '1');
  if (f.minSellerRating != null) sp.set('rating', String(f.minSellerRating));
}

/**
 * Tolerant coercion — legacy persisted shapes (scalar `brand`/`size`/
 * `category`, missing `colours`/`includeSold`, e.g. a saved search stored
 * before multi-select) normalise into the current filter type instead of
 * breaking the reader.
 */
export function coerceFilters(raw: unknown): ListingFilters {
  const r =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : {};
  const strArr = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
      : typeof v === 'string' && v.trim() !== ''
        ? [v]
        : [];
  const num = (v: unknown): number | null =>
    typeof v === 'number' && !Number.isNaN(v) ? v : null;
  return {
    // Singular aliases absorb the native-saved wire shape — a row saved
    // on mobile (condition, minPrice/maxPrice) must describe and replay
    // identically on web.
    conditions: strArr(r.conditions ?? r.condition).filter(
      (c): c is ListingCondition => (CONDITION_OPTIONS as string[]).includes(c),
    ),
    priceMin: num(r.priceMin ?? r.minPrice),
    priceMax: num(r.priceMax ?? r.maxPrice),
    categories: strArr(r.categories ?? r.category),
    sizes: strArr(r.sizes ?? r.size),
    brands: strArr(r.brands ?? r.brand),
    colours: strArr(r.colours),
    materials: strArr(r.materials ?? r.material),
    includeSold: r.includeSold === true,
    onSale: r.onSale === true,
    // Wire spellings a saved search could carry — offers/freeDelivery on
    // web saves, plus the native-style snake_case if one lands.
    openToOffers: r.openToOffers === true || r.acceptsOffers === true,
    freeDelivery: r.freeDelivery === true || r.freeShipping === true,
    minSellerRating:
      typeof r.minSellerRating === 'number' &&
      Number.isFinite(r.minSellerRating) &&
      r.minSellerRating >= 0 &&
      r.minSellerRating <= 5
        ? r.minSellerRating
        : null,
  };
}
