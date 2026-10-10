import type { Pool } from 'pg';
import {
  buildListingPredicate,
  listingFacetValuePredicate,
  listingQueryMode,
  type ListingFacetDimension,
  type ListingFilterInput,
  type ListingMatchLeg,
} from './listingPredicates.js';

const MAX_FACET_OPTIONS = 200;

export interface CatalogueFacetGroup {
  options: Array<{ value: string; label: string; count: number }>;
  matchLeg: ListingMatchLeg;
  truncated: boolean;
}

export interface CatalogueFacets {
  ok: true;
  scope: 'filtered_catalogue';
  countMeaning: 'all_other_supported_filters';
  groups: { brands: CatalogueFacetGroup; sizes: CatalogueFacetGroup };
}

async function computeGroup(
  db: Pool,
  filters: ListingFilterInput,
  dimension: ListingFacetDimension,
): Promise<CatalogueFacetGroup> {
  const mode = listingQueryMode(filters.q);
  const legs: ListingMatchLeg[] = mode === 'search' ? ['primary', 'fallback'] : ['browse'];
  for (const leg of legs) {
    const { conditions, args } = await buildListingPredicate(db, mode, leg, filters, dimension);
    const total = await db.query<{ total: number }>(
      `SELECT COUNT(DISTINCT l.id)::int AS total
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}`,
      args,
    );
    const matched = total.rows[0]?.total;
    if (matched === undefined) throw new Error('Catalogue facet aggregate returned no total');
    // Decide using the complete relaxed set, before discarding null/blank
    // values or imposing the option cap. Each dimension can choose a leg.
    if (matched === 0 && leg !== legs[legs.length - 1]) continue;
    if (matched === 0) return { options: [], matchLeg: leg, truncated: false };

    const aggregateSql = mode === 'search'
      ? `SELECT l.${dimension} AS value, COUNT(DISTINCT l.id)::int AS count
         FROM listings l
         LEFT JOIN users u ON u.id = l.seller_id
         WHERE ${conditions.join(' AND ')}
           AND l.${dimension} IS NOT NULL AND BTRIM(l.${dimension}) <> ''
         GROUP BY l.${dimension}
         ORDER BY count DESC, l.${dimension} COLLATE "C" ASC
         LIMIT $${args.length + 1}`
      : `WITH filtered AS MATERIALIZED (
         SELECT DISTINCT l.id, l.${dimension}
         FROM listings l
         LEFT JOIN users u ON u.id = l.seller_id
         WHERE ${conditions.join(' AND ')}
       ), candidates AS (
         SELECT DISTINCT ${dimension} AS value FROM filtered
         WHERE ${dimension} IS NOT NULL AND BTRIM(${dimension}) <> ''
       )
       SELECT candidates.value,
         (SELECT COUNT(DISTINCT l.id)::int FROM filtered l
          WHERE ${listingFacetValuePredicate(mode, dimension, 'candidates.value')}) AS count
       FROM candidates
       ORDER BY count DESC, candidates.value COLLATE "C" ASC
       LIMIT $${args.length + 1}`;
    const result = await db.query<{ value: string; count: number }>(
      aggregateSql,
      [...args, MAX_FACET_OPTIONS + 1],
    );
    return {
      options: result.rows.slice(0, MAX_FACET_OPTIONS).map(({ value, count }) => ({
        value,
        label: value.trim(),
        count,
      })),
      matchLeg: leg,
      truncated: result.rows.length > MAX_FACET_OPTIONS,
    };
  }
  throw new Error('Catalogue facet retrieval has no match leg');
}

/** Counts are contributions under each self-relaxed group's disclosed leg,
 * not prospective OR-selection totals. Browse candidates use the result
 * route's substring grammar (Nike includes Nike Golf, S includes XS). */
export async function computeCatalogueFacets(
  db: Pool,
  filters: ListingFilterInput,
): Promise<CatalogueFacets> {
  const normalized = { ...filters, q: filters.q?.trim() || undefined };
  const [brands, sizes] = await Promise.all([
    computeGroup(db, normalized, 'brand'),
    computeGroup(db, normalized, 'size'),
  ]);
  return {
    ok: true,
    scope: 'filtered_catalogue',
    countMeaning: 'all_other_supported_filters',
    groups: { brands, sizes },
  };
}
