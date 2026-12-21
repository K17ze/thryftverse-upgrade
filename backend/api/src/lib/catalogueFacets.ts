import type { Pool } from 'pg';
import {
  buildListingPredicate,
  listingFacetValuePredicate,
  listingQueryMode,
  type ListingFacetDimension,
  type ListingFilterInput,
  type ListingMatchLeg,
} from './listingPredicates.js';
import { categoryFacetVocabulary } from './taxonomyValidation.js';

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
  groups: {
    /** Department options with self-relaxed counts — the alias-merged
     *  category group (see computeCategoryGroup). Values are canonical
     *  node ids; labels are the taxonomy display names. */
    category: CatalogueFacetGroup;
    brands: CatalogueFacetGroup;
    sizes: CatalogueFacetGroup;
    conditions: CatalogueFacetGroup;
    /** Declared-colour options with self-relaxed counts (migration 418).
     *  Exact-match grammar — the counts describe the same set the result
     *  route filters, so a selected colour never shrinks its own options. */
    colours: CatalogueFacetGroup;
    /** Declared-material options with self-relaxed counts (migration 413's
     *  vocabulary landing in listings.material). */
    materials: CatalogueFacetGroup;
  };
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
         SELECT l.${dimension}, COUNT(DISTINCT l.id)::int AS weight
         FROM listings l
         LEFT JOIN users u ON u.id = l.seller_id
         WHERE ${conditions.join(' AND ')}
         GROUP BY l.${dimension}
       ), candidates AS MATERIALIZED (
         SELECT ${dimension} AS value FROM filtered
         WHERE ${dimension} IS NOT NULL AND BTRIM(${dimension}) <> ''
         ORDER BY weight DESC, ${dimension} COLLATE "C" ASC
         LIMIT $${args.length + 1}
       )
       SELECT candidates.value,
         (SELECT COALESCE(SUM(l.weight), 0)::int FROM filtered l
          WHERE ${listingFacetValuePredicate(mode, dimension, 'candidates.value')}) AS count
       FROM candidates
       ORDER BY count DESC, candidates.value COLLATE "C" ASC`;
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

/**
 * The category group is not a plain column facet. l.category is a
 * mixed-vocabulary column — node ids from the web composer, display names
 * from native, legacy free-text — and the result route resolves a
 * selection through the alias map (categoryAliasTerms). This group
 * aggregates the RAW stored spellings under the self-relaxed predicate
 * (the category clause is omitted — a selected category never counts
 * itself out), then merges the spellings into one option per canonical
 * node via categoryFacetVocabulary — the facet-side inverse of the alias
 * map, with the same root-first tiers as the write-path resolver. An
 * id-stored row and a display-name-stored row therefore land on ONE
 * count, exactly as the web's directory-aware client facet always did —
 * now over the whole catalogue instead of the loaded page.
 *
 * Unmapped raw values (legacy free-text resolving to no node) are
 * excluded: they are not browsable departments, and the rail has always
 * shown only directory-known options. The raw-value aggregate is capped
 * well above the realistic spelling population (nodes × their storable
 * spellings) so the merge never sees a truncated input in practice.
 */
async function computeCategoryGroup(
  db: Pool,
  filters: ListingFilterInput,
): Promise<CatalogueFacetGroup> {
  const mode = listingQueryMode(filters.q);
  const legs: ListingMatchLeg[] = mode === 'search' ? ['primary', 'fallback'] : ['browse'];
  for (const leg of legs) {
    const { conditions, args } = await buildListingPredicate(db, mode, leg, filters, 'category');
    const total = await db.query<{ total: number }>(
      `SELECT COUNT(DISTINCT l.id)::int AS total
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}`,
      args,
    );
    const matched = total.rows[0]?.total;
    if (matched === undefined) throw new Error('Catalogue facet aggregate returned no total');
    // Same leg-escalation discipline as the plain groups: a zero primary
    // set escalates to the fallback leg; a zero final set discloses its leg.
    if (matched === 0 && leg !== legs[legs.length - 1]) continue;
    if (matched === 0) return { options: [], matchLeg: leg, truncated: false };

    const result = await db.query<{ value: string | null; count: number }>(
      `SELECT l.category AS value, COUNT(DISTINCT l.id)::int AS count
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}
         AND l.category IS NOT NULL AND BTRIM(l.category) <> ''
       GROUP BY l.category
       ORDER BY count DESC, l.category COLLATE "C" ASC
       LIMIT $${args.length + 1}`,
      [...args, MAX_FACET_OPTIONS * 4],
    );

    const vocabulary = await categoryFacetVocabulary(db);
    const merged = new Map<string, { label: string; count: number }>();
    for (const row of result.rows) {
      const raw = row.value?.trim();
      if (!raw) continue;
      const entry = vocabulary.get(raw.toLowerCase());
      if (!entry) continue; // unmapped legacy spelling — not a department
      const existing = merged.get(entry.value);
      if (existing) existing.count += row.count;
      else merged.set(entry.value, { label: entry.label, count: row.count });
    }
    const options = [...merged.entries()]
      .map(([value, { label, count }]) => ({ value, label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, MAX_FACET_OPTIONS);
    return {
      options,
      matchLeg: leg,
      truncated: merged.size > MAX_FACET_OPTIONS,
    };
  }
  throw new Error('Catalogue facet retrieval has no match leg');
}

/** Counts are contributions under each self-relaxed group's disclosed leg,
 * not prospective OR-selection totals. Browse candidates use the result
 * route's substring grammar (Nike includes Nike Golf, S includes XS — and
 * the condition facet inherits the same rule: browse's condition filter is
 * `ILIKE %value%`, so "Good" counts "Very good" rows exactly as the result
 * set does). Search matches conditions exactly, like its result contract.
 * Browse evaluates at most 201 most-frequent raw values (stable raw-value
 * tie-break), then sorts those by full-catalogue substring contributions.
 * It does not promise the globally highest substring-count options. Null
 * and blank raw groups still contribute to inherited wildcard matching. */
export async function computeCatalogueFacets(
  db: Pool,
  filters: ListingFilterInput,
): Promise<CatalogueFacets> {
  const normalized = { ...filters, q: filters.q?.trim() || undefined };
  const [category, brands, sizes, conditions, colours, materials] = await Promise.all([
    computeCategoryGroup(db, normalized),
    computeGroup(db, normalized, 'brand'),
    computeGroup(db, normalized, 'size'),
    computeGroup(db, normalized, 'condition'),
    computeGroup(db, normalized, 'colour'),
    computeGroup(db, normalized, 'material'),
  ]);
  return {
    ok: true,
    scope: 'filtered_catalogue',
    countMeaning: 'all_other_supported_filters',
    groups: { category, brands, sizes, conditions, colours, materials },
  };
}
