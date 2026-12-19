/**
 * Brand Mapping
 *
 * Versioned mapping from source brand strings to the Thryftverse canonical
 * brand vocabulary, built on lib/brandResolver.ts — the single brand grammar
 * (exact → NFKD-normalized → synonym) shared with GET /taxonomy/brand/search
 * and the listing write-path normaliser.
 *
 * Before wave 80 the import handler passed the brand through verbatim, so
 * 'NIKE', 'hermes' and "Levi's" forked facets against the seeded 'Nike',
 * 'Hermès' and "Levi's" rows. Now every spelling that MEANS a seeded brand
 * collapses to its canonical display name (migration 413's recorded
 * decision: taxonomy_nodes.name is the canonical form everywhere).
 *
 * The marketplace is open: an unrecognised brand is seller truth, not a
 * mapping failure — it lands verbatim with marketplace provenance, never
 * rewritten and never rejected.
 */

import type {
  CanonicalListingField,
} from '../../domain/catalogImports/catalogImportTypes.js';
import {
  createBrandResolver,
  type TaxonomyBrandNode,
} from '../../lib/brandResolver.js';
import { fromDeterministicMap, fromMarketplace } from './canonicalListingSchema.js';

// ---------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------

export const BRAND_MAPPING_VERSION = '1.0.0';

// ---------------------------------------------------------------------------
// Mapping function
// ---------------------------------------------------------------------------

/**
 * Resolve a source brand string to its canonical taxonomy display name.
 *
 * - Resolved brands return a deterministic_map field: canonical name,
 *   high confidence (the resolver's grammar is deterministic and reviewed).
 * - Unknown brands pass through verbatim with marketplace provenance and
 *   high confidence — presence, not resolution, is what the confidence
 *   reflects (an absent brand is the only low-confidence case, matching
 *   the handler's previous verbatim pass-through shape).
 * - A missing/empty brand lands as null with low confidence.
 */
export function mapBrand(
  sourceBrand: string | null,
  brands: readonly TaxonomyBrandNode[],
): CanonicalListingField<string | null> {
  const trimmed = sourceBrand?.trim() ?? '';
  if (!trimmed) {
    return fromMarketplace<string | null>(null, sourceBrand, 'low', 'missing_brand');
  }

  const resolution = createBrandResolver(brands).resolve(trimmed);
  if (resolution.resolved && resolution.canonicalName) {
    return fromDeterministicMap<string | null>(
      resolution.canonicalName,
      sourceBrand,
      BRAND_MAPPING_VERSION,
      'high',
    );
  }

  // Unknown brand — verbatim, marketplace provenance.
  return fromMarketplace<string | null>(trimmed, sourceBrand, 'high');
}

/** Derive the resolver's brand-row shape from a loaded taxonomy vocabulary. */
export function brandRowsFromVocabulary(
  nodes: readonly { id: string; name: string; type: string; synonyms?: readonly string[] }[],
): TaxonomyBrandNode[] {
  return nodes
    .filter((n) => n.type === 'brand')
    .map((n) => ({ id: n.id, name: n.name, synonyms: n.synonyms ?? [] }));
}
