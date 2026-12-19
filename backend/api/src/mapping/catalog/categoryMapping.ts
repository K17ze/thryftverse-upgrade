/**
 * Category Mapping
 *
 * Versioned mapping from source-specific leaf categories to Thryftverse
 * canonical categories. Mapping is deterministic and reviewed: a source
 * category either resolves to a known canonical category with a confidence
 * label, or it returns null with low confidence so the seller can pick one.
 *
 * Wave 80 — CANONICAL TARGETS ARE TAXONOMY NODE IDS (v2.0.0):
 *   The 1.x table targeted eBay-side leaf names ('Jackets & Coats') that
 *   never existed in taxonomy_nodes — an orphaned vocabulary whose items
 *   could not converge with the listing write path. Every target is now a
 *   `taxonomy_nodes` category id (migrations 171 + 413), the same canonical
 *   form the composers write and the attribute registry keys on, so an
 *   imported item and a natively-created listing land in one vocabulary.
 *   The parity lock in catalogMapping.test.ts proves every target exists.
 *
 *   seller_package (the CSV source) has no fixed leaf-id table — its
 *   category column is seller free text. It resolves through the same
 *   taxonomy vocabulary (lib/taxonomyValidation.resolveCategoryNodeId):
 *   any storable spelling of a seeded node converges; anything else stays
 *   unmapped. Without a vocabulary the honest answer is null.
 *
 * Principles (per blueprint §10):
 * - Never map to a prohibited category.
 * - Unknown categories are surfaced honestly, never guessed. A leaf whose
 *   intent is ambiguous (e.g. ungendered 'Trainers' with no shoe root in
 *   the taxonomy) is deliberately NOT in the table — it lands needs_input
 *   rather than a coin-flip target.
 * - Every mapping table is versioned so reprocessing is reproducible.
 */

import type {
  CanonicalListingField,
  CatalogSource,
  FieldConfidence,
} from '../../domain/catalogImports/catalogImportTypes.js';
import {
  resolveCategoryNodeId,
  type TaxonomyVocabularyNode,
} from '../../lib/taxonomyValidation.js';
import { fromDeterministicMap } from './canonicalListingSchema.js';

// ---------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------

export const CATEGORY_MAPPING_VERSION = '2.0.0';

// ---------------------------------------------------------------------------
// Prohibited categories — never mapped to, even if a source table suggests it
// ---------------------------------------------------------------------------

export const PROHIBITED_CATEGORIES: Set<string> = new Set<string>([
  'Weapons',
  'Alcohol',
  'Tobacco',
]);

// ---------------------------------------------------------------------------
// Mapping table type
// ---------------------------------------------------------------------------

export type CategoryMappingTable = Record<
  string,
  { canonical: string; confidence: FieldConfidence; reasonCode?: string }
>;

// ---------------------------------------------------------------------------
// eBay leaf category ID -> Thryftverse taxonomy node id
// IDs are real eBay fashion resale leaf categories.
//
// Gendered source leaves map to the gendered taxonomy nodes at high
// confidence. The taxonomy's single jewellery home ('designer-jewellery',
// 'Jewellery & Watches') receives the jewellery/watch leaves at medium
// confidence — a reviewed lossy merge, flagged for review. Leaves whose
// intent the taxonomy cannot host without guessing are deliberately absent
// (they land 'unmapped_category' → needs_input):
//   - ungendered 'Trainers' (no shoe root node; men/women would be a coin
//     flip),
//   - ungendered 'Accessories' (women-accessories vs men-accessories),
//   - 'Activewear' / 'Swimwear' (no taxonomy nodes; gender-ambiguous).
// ---------------------------------------------------------------------------

export const EBAY_CATEGORY_MAP: CategoryMappingTable = {
  // Women's clothing
  '57988': { canonical: 'women-clothing', confidence: 'high' },
  '57990': { canonical: 'women-clothing', confidence: 'high' },
  '57989': { canonical: 'women-clothing', confidence: 'high' },
  '57992': { canonical: 'women-clothing', confidence: 'high' },
  '57993': { canonical: 'women-clothing', confidence: 'high' },
  '57991': { canonical: 'women-clothing', confidence: 'high' },
  // Men's clothing
  '57994': { canonical: 'men-clothing', confidence: 'high' },
  '57995': { canonical: 'men-clothing', confidence: 'high' },
  '57996': { canonical: 'men-clothing', confidence: 'high' },
  // Footwear
  '57997': { canonical: 'women-shoes', confidence: 'high' },
  '57998': { canonical: 'men-shoes', confidence: 'high' },
  // Bags — the source leaf's 'Purses' copy carries the gender cue
  '57999': {
    canonical: 'women-bags',
    confidence: 'medium',
    reasonCode: 'source_leaf_gender_cue',
  },
  // Jewellery & watches merge into the taxonomy's single jewellery node
  '58001': {
    canonical: 'designer-jewellery',
    confidence: 'medium',
    reasonCode: 'taxonomy_single_jewellery_node',
  },
  '58002': {
    canonical: 'designer-jewellery',
    confidence: 'medium',
    reasonCode: 'taxonomy_single_jewellery_node',
  },
};

// ---------------------------------------------------------------------------
// Source -> table registry
// ---------------------------------------------------------------------------

const CATEGORY_TABLES: Partial<Record<CatalogSource, CategoryMappingTable>> = {
  ebay: EBAY_CATEGORY_MAP,
};

// ---------------------------------------------------------------------------
// Mapping function
// ---------------------------------------------------------------------------

const unmapped = (sourceCategory: string | null): CanonicalListingField<string | null> =>
  fromDeterministicMap<string | null>(
    null,
    sourceCategory,
    CATEGORY_MAPPING_VERSION,
    'low',
    'unmapped_category',
  );

/**
 * Resolve a source-specific leaf category to a Thryftverse taxonomy node id.
 *
 * - Known eBay mappings return a deterministic_map field with the table
 *   version and the target node id.
 * - seller_package resolves the CSV's free-text category through the
 *   taxonomy vocabulary (pass `vocabulary`); a spelling that means a seeded
 *   node converges to its id, anything else is unmapped. Without a
 *   vocabulary the result is the honest null — never a guess.
 * - Unknown categories return null with low confidence and reasonCode
 *   'unmapped_category' so the seller can choose one during review.
 * - A mapping that would resolve to a prohibited category is refused: the
 *   field returns null with low confidence and reasonCode 'prohibited_category'.
 */
export function mapCategory(
  source: CatalogSource,
  sourceCategory: string | null,
  vocabulary?: readonly TaxonomyVocabularyNode[],
): CanonicalListingField<string | null> {
  if (!sourceCategory) {
    return unmapped(sourceCategory);
  }

  // seller_package: vocabulary resolution over the seller's free text.
  if (source === 'seller_package') {
    if (!vocabulary || vocabulary.length === 0) {
      return unmapped(sourceCategory);
    }
    const nodeId = resolveCategoryNodeId(sourceCategory, vocabulary);
    if (!nodeId) {
      return unmapped(sourceCategory);
    }
    return fromDeterministicMap<string | null>(
      nodeId,
      sourceCategory,
      CATEGORY_MAPPING_VERSION,
      'high',
    );
  }

  const table = CATEGORY_TABLES[source];
  if (!table) {
    return unmapped(sourceCategory);
  }

  const entry = table[sourceCategory];
  if (!entry) {
    return unmapped(sourceCategory);
  }

  if (PROHIBITED_CATEGORIES.has(entry.canonical)) {
    return fromDeterministicMap<string | null>(
      null,
      sourceCategory,
      CATEGORY_MAPPING_VERSION,
      'low',
      'prohibited_category',
    );
  }

  return fromDeterministicMap<string | null>(
    entry.canonical,
    sourceCategory,
    CATEGORY_MAPPING_VERSION,
    entry.confidence,
    entry.reasonCode,
  );
}
