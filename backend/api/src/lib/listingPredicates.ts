import type { Pool } from 'pg';
import { z } from 'zod';
import { categoryAliasTerms, categoryAliasTermsMany } from './taxonomyValidation.js';
import { reachExcludedSql } from './sellerReach.js';
import { publishedReviewAvgScalarSql } from './listingChatCardFacts.js';
import { LIVE_LISTING_STATUS, PUBLIC_LISTING_STATUSES } from '../../../../packages/domain/listingStatus.js';

export type ListingMatchLeg = 'primary' | 'fallback' | 'browse';
export type ListingQueryMode = 'search' | 'browse';
/** The dimensions a facet group can self-relax — the group's own dimension is
 *  omitted from the predicate so its counts never count itself out. */
export type ListingFacetDimension = 'brand' | 'size' | 'condition' | 'colour' | 'material' | 'category' | 'shipping';

/** Dimensions whose stored values are a normalised single-word-or-phrase
 *  vocabulary (colour/material: lowercased trimmed projections of
 *  listings.attributes, migration 418). They match EXACTLY in both query
 *  modes — a substring match would let "black" claim "blackout denim" rows
 *  the buyer never asked for. Brand/size/condition keep their historical
 *  per-mode grammar (search exact, browse ILIKE substring). */
const EXACT_MATCH_DIMENSIONS: ReadonlySet<ListingFacetDimension> = new Set(['colour', 'material']);

/** Normalise a caller-supplied facet value set: trim, drop blanks,
 *  lowercase (the generated columns store lowercased values). */
const normaliseFacetValues = (values: string[] | undefined): string[] =>
  (values ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

export interface ListingFilterInput {
  q?: string;
  category?: string;
  categories?: string[];
  subcategory?: string;
  brand?: string;
  brands?: string[];
  size?: string;
  sizes?: string[];
  condition?: string;
  conditions?: string[];
  /** Declared colour (listings.attributes 'colour', projected to
   *  listings.colour by migration 418). Exact match, multi-select OR. */
  colour?: string;
  colours?: string[];
  /** Declared material (same projection, listings.material). Exact match,
   *  multi-select OR. */
  material?: string;
  materials?: string[];
  priceMin?: number;
  priceMax?: number;
  includeSold?: boolean;
  sustainableOnly?: boolean;
  /** eBay "Accepts offers" — keep only listings whose seller has not
   *  opted out (listings.accepts_offers, migration 378). */
  acceptsOffers?: boolean;
  /** eBay's "seller rating" refinement: keep only listings whose seller's
   *  published-review average is at or above this floor (0-5). Unrated sellers are
   *  excluded even at 0 — no rating is not a good rating. */
  minSellerRating?: number;
  /** eBay/Vinted "Free delivery" refinement — seller-covered postage only.
   *  Server-side predicate (the client-only facet this replaces counted the
   *  loaded page alone): `shipping_payer = 'seller'`, the SAME fact the tile's
   *  postage claim reads. Fail-closed: an unknown payer is not a free claim —
   *  a declared-£0 row only qualified client-side via a projected price the
   *  live wire never carried, so the server predicate states exactly the rows
   *  whose tile says "seller covers postage" and nothing more. */
  freeDelivery?: boolean;
  /** Viewer hard-exclusion set (listing ids the viewer hid with
   *  `not_interested` / `report_content`, or ledger-excluded items). The
   *  caller resolves it through lib/viewerExclusions.ts — the ONE resolver
   *  the personalised feed serve shares — so this builder binds the set,
   *  it never reads the feedback tables itself: one resolution then feeds
   *  the SQL, the search cache identity hash and the promoted-candidate
   *  filter, and a cache hit can never be read by a viewer whose current
   *  set differs. Absent/empty = no clause, so the common-case predicate
   *  is byte-identical to the pre-exclusion one. `show_fewer` is NOT in
   *  this set — dampening lives in ranking, not the predicate. */
  excludeListingIds?: string[];
}

// URL query values are strings: Boolean('false') would widen visibility.
export const listingWireBoolean = z.preprocess((value) => {
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}, z.boolean()).optional().default(false);

export const listingCsvValues = (raw?: string, encoding?: 'uri'): string[] | undefined =>
  raw ? raw.split(',').map((value) => {
    const trimmed = value.trim();
    if (encoding !== 'uri') return trimmed;
    // Split before decoding: encoded commas and edge whitespace belong to
    // a raw stored value. Legacy CSV never decodes literal percent sequences.
    try { return decodeURIComponent(trimmed); } catch { return trimmed; }
  }).filter(Boolean) : undefined;

export const listingQueryMode = (q?: string): ListingQueryMode =>
  q && q.trim().length >= 2 ? 'search' : 'browse';

export const TRGM_MIN_QUERY_LENGTH = 3;
const TRGM_TITLE_THRESHOLD = 0.2;
const TRGM_BRAND_THRESHOLD = 0.25;

// Categorical queries use escaped word boundaries; long text permits infixes.
const categoricalWordMatch = (columnSql: string, queryParam: string): string =>
  `f_unaccent(lower(COALESCE(${columnSql}, ''))) ~* ('\\m' || ` +
  `regexp_replace(f_unaccent(lower(${queryParam})), ` +
  `'([.\\\\^$*+?()\\[\\]{}|])', '\\\\\\1', 'g')` +
  ` || '(e?s)?\\M')`;

/** The existing result contracts intentionally differ: search is exact,
 * browse uses ILIKE with unescaped substring patterns. Keep those semantics
 * here so aggregates and results cannot silently acquire different scopes. */
/** The value-side grammar for one dimension. Exact-match dimensions ignore
 *  the mode (see EXACT_MATCH_DIMENSIONS): colour/material facet counts must
 *  describe the same set the result route filters, or the count and the page
 *  would disagree. Brand/size/condition keep the historical search-exact /
 *  browse-substring split. */
export const listingFacetValuePredicate = (
  mode: ListingQueryMode,
  dimension: ListingFacetDimension,
  valueSql: string,
): string => EXACT_MATCH_DIMENSIONS.has(dimension) || mode === 'search'
  ? `l.${dimension} = ${valueSql}`
  : `l.${dimension} ILIKE ('%' || ${valueSql} || '%')`;

/**
 * The status leg every buyer-facing listing query needs. `includeSold` widens from the live rows to
 * the completed sales as well, because a sold listing stays viewable and is simply not buyable —
 * that distinction is the shared vocabulary's, not this file's.
 *
 * The literals come from packages/domain/listingStatus.js rather than being written here, so a
 * status moved to the private side of that decision cannot survive as a fourth private spelling in
 * a query. They are vocabulary constants, not user input, so they are inlined rather than bound.
 */
export const buyerVisibleStatusSql = (column: string, includeSold = false): string =>
  includeSold
    ? `${column}.status IN (${PUBLIC_LISTING_STATUSES.map((status) => `'${status}'`).join(', ')})`
    : `${column}.status = '${LIVE_LISTING_STATUS}'`;

/** Shared owner for result rows, totals and aggregates. Ordering, ranking
 * and pagination belong to callers and never enter this filter set. */
export async function buildListingPredicate(
  db: Pool,
  mode: ListingQueryMode,
  leg: ListingMatchLeg,
  filters: ListingFilterInput,
  omitDimension?: ListingFacetDimension,
): Promise<{ conditions: string[]; args: unknown[] }> {
  const conditions: string[] = [buyerVisibleStatusSql('l', filters.includeSold)];
  const args: unknown[] = [];
  const bind = (value: unknown): string => {
    args.push(value);
    return `$${args.length}`;
  };
  const q = filters.q;
  if (q) {
    const queryParam = bind(mode === 'browse' ? `%${q}%` : q);
    if (mode === 'browse') {
      conditions.push(`(
          l.title ILIKE ${queryParam}
          OR COALESCE(l.description, '') ILIKE ${queryParam}
          OR COALESCE(l.brand, '') ILIKE ${queryParam}
          OR COALESCE(l.category, '') ILIKE ${queryParam}
        )`);
    } else {
      const categorical = ['brand', 'category', 'size', 'condition']
        .map((column) => categoricalWordMatch(`l.${column}`, queryParam))
        .join('\n          OR ');
      if (leg === 'primary') {
        conditions.push(`(
          l.search_vector @@ websearch_to_tsquery('simple', f_unaccent(${queryParam}))
          OR ${categorical}
        )`);
      } else {
        const trigram = q.trim().length >= TRGM_MIN_QUERY_LENGTH ? `
          OR f_unaccent(l.title) % f_unaccent(${queryParam})
          OR similarity(f_unaccent(l.title), f_unaccent(${queryParam})) > ${TRGM_TITLE_THRESHOLD}
          OR f_unaccent(COALESCE(l.brand, '')) % f_unaccent(${queryParam})
          OR similarity(f_unaccent(COALESCE(l.brand, '')), f_unaccent(${queryParam})) > ${TRGM_BRAND_THRESHOLD}` : '';
        conditions.push(`(
          POSITION(f_unaccent(lower(${queryParam})) IN f_unaccent(lower(l.title))) > 0
          OR POSITION(f_unaccent(lower(${queryParam})) IN f_unaccent(lower(l.description))) > 0
          OR ${categorical}${trigram}
        )`);
      }
    }
  }

  // The category clause carries the same self-relaxation gate as every
  // other facet dimension: the category GROUP omits it so its counts never
  // count itself out. The alias resolution is unchanged — the gate only
  // decides whether the clause rides at all.
  if (omitDimension !== 'category') {
    if (filters.categories?.length) {
      conditions.push(`LOWER(l.category) = ANY(${bind(await categoryAliasTermsMany(db, filters.categories))})`);
    } else if (filters.category) {
      conditions.push(`LOWER(l.category) = ANY(${bind(await categoryAliasTerms(db, filters.category))})`);
    }
  }
  if (mode === 'search') {
    // Self-relaxation gate: the conditions facet group omits its own
    // dimension exactly like brand/size do, so a selected condition never
    // zeroes the condition counts.
    if (omitDimension !== 'condition') {
      if (filters.conditions?.length) {
        conditions.push(`l.condition = ANY(${bind(filters.conditions)})`);
      } else if (filters.condition) {
        conditions.push(`l.condition = ${bind(filters.condition)}`);
      }
    }
    // Search has always applied scalar size AND plural sizes, unlike browse.
    if (omitDimension !== 'size' && filters.size) {
      conditions.push(`l.size = ${bind(filters.size)}`);
    }
    if (omitDimension !== 'brand' && filters.brands?.length) {
      conditions.push(`l.brand = ANY(${bind(filters.brands)})`);
    }
    if (omitDimension !== 'size' && filters.sizes?.length) {
      conditions.push(`l.size = ANY(${bind(filters.sizes)})`);
    }
    // Scalar brand and subcategory are not supported by /search/listings.
  } else {
    if (filters.subcategory) {
      const aliases = await categoryAliasTerms(db, filters.subcategory);
      conditions.push(`l.subcategory ILIKE ANY(${bind(aliases.map((value) => `%${value}%`))})`);
    }
    for (const dimension of ['brand', 'size'] as const) {
      if (omitDimension === dimension) continue;
      const values = dimension === 'brand' ? filters.brands : filters.sizes;
      if (values?.length) {
        conditions.push(`l.${dimension} ILIKE ANY(${bind(values.map((value) => `%${value}%`))})`);
      } else if (filters[dimension]) {
        conditions.push(`l.${dimension} ILIKE ${bind(`%${filters[dimension]}%`)}`);
      }
    }
    // Same self-relaxation gate as the search branch — the conditions
    // facet group's counts describe the catalogue under every OTHER
    // supported filter, condition included.
    if (omitDimension !== 'condition') {
      if (filters.conditions?.length) {
        conditions.push(`l.condition = ANY(${bind(filters.conditions)})`);
      } else if (filters.condition) {
        conditions.push(`l.condition ILIKE ${bind(`%${filters.condition}%`)}`);
      }
    }
  }
  // Colour/material (migration 418's generated columns) — EXACT match in
  // both modes, so this block sits outside the mode branch. The same
  // self-relaxation gates brand/size/condition use: a selected colour never
  // counts itself out of the colour facet's counts. Values bind
  // lowercased because the columns store lowercased projections.
  if (omitDimension !== 'colour') {
    const colours = normaliseFacetValues(filters.colours);
    if (colours.length > 0) {
      conditions.push(`l.colour = ANY(${bind(colours)})`);
    } else if (filters.colour) {
      conditions.push(`l.colour = ${bind(filters.colour.trim().toLowerCase())}`);
    }
  }
  if (omitDimension !== 'material') {
    const materials = normaliseFacetValues(filters.materials);
    if (materials.length > 0) {
      conditions.push(`l.material = ANY(${bind(materials)})`);
    } else if (filters.material) {
      conditions.push(`l.material = ${bind(filters.material.trim().toLowerCase())}`);
    }
  }
  if (filters.priceMin !== undefined) conditions.push(`l.price_gbp >= ${bind(filters.priceMin)}`);
  if (filters.priceMax !== undefined) conditions.push(`l.price_gbp <= ${bind(filters.priceMax)}`);
  if (filters.sustainableOnly) conditions.push(`l.sustainability_grade IN ('A', 'B')`);
  // Offer opt-out is a seller-editable flag, mode-independent: browse and
  // search apply the same "seller still takes offers" truth.
  if (filters.acceptsOffers) conditions.push(`l.accepts_offers = true`);
  // Free delivery — seller-covered postage. Mode-independent column truth,
  // the same self-relaxation gate every facet dimension uses: the shipping
  // facet group omits its own clause so a selected "free delivery" never
  // counts itself out of the shipping counts.
  if (omitDimension !== 'shipping' && filters.freeDelivery) {
    conditions.push(`l.shipping_payer = 'seller'`);
  }
  // Seller-rating floor. It lives in the SHARED predicate builder so the page, its
  // match count, the facet groups and the price histogram all describe the same
  // seller set; the expression comes from the same published-review pieces the
  // search cards project (listingChatCardFacts), never a second copy of the rule.
  // NULL means unrated and `NULL >= 0` is unknown, so the explicit IS NOT NULL is
  // what keeps an unrated seller out even at a zero floor.
  if (filters.minSellerRating !== undefined) {
    const avgRating = publishedReviewAvgScalarSql('l.seller_id');
    conditions.push(`${avgRating} IS NOT NULL AND ${avgRating} >= ${bind(filters.minSellerRating)}`);
  }
  // Viewer hard exclusion (search-department closure): the listing ids the
  // viewer hid bind here as ONE bound id set — not a per-row NOT EXISTS
  // against interactions. The reversal semantics (S21-03: a later ledger
  // 'usual'/'add' supersedes a hide; report_content never lifts) live in
  // lib/viewerExclusions.ts, the resolver the personalised feed serve
  // shares, so search and feed cannot drift into two exclusion dialects.
  // It rides the SAME conditions array as every other leg, so the page,
  // the match count and the trgm fallback all describe the excluded set —
  // the served total and every page stay truthful.
  if (filters.excludeListingIds?.length) {
    conditions.push(`NOT (l.id = ANY(${bind(filters.excludeListingIds)}))`);
  }
  conditions.push(reachExcludedSql('u').trim().replace(/^AND\s+/, ''));
  return { conditions, args };
}
