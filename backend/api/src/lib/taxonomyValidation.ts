import type { Pool, PoolClient } from 'pg';
import {
  createBrandResolver,
  normalizeBrandToken,
  type TaxonomyBrandNode,
} from './brandResolver.js';

// ── Taxonomy write-path normalisation (wave 80 — WIRED) ───────────────────
//
// The listings write path accepts free-text category/subcategory/brand/size/
// condition (z.string().min(1).optional() on POST /listings and the shared
// listingPatchSchema). Casing and synonym drift ('One Size' vs 'One size',
// 'sportswear' vs 'Sports', 'hm' vs 'H&M', '2xl' vs 'XXL') split facets and
// break filter joins. This module converges those values against the
// canonical `taxonomy_nodes` vocabulary BEFORE the row is written.
//
// WIRED CONTRACT — every listing write path that accepts these fields calls
// `normaliseListingWriteFields` before the INSERT/UPDATE:
//   POST /listings (create/upsert, index.ts)
//   PATCH /listings/:id + POST /listings/:id/revisions (applyListingPatch)
//   applyListingFieldPatch (seller-hub batch edit + price adjust, lib)
//   catalog import publication (createDraftListing)
//   device sync push (routes/sync.ts)
//   clone/relist (cloneListingRow)
// The listingQuantityPatch-style source-guard lock in
// __tests__/listingTaxonomyWriteWiring.test.ts keeps the call sites honest.
//
// CANONICAL FORM DECISIONS (recorded; evidence in each rationale):
//   category    → taxonomy node id ('women-clothing', 'hobbies').
//                 Both composers write node ids today — native resolves the
//                 picker's display name through resolveTaxonomyNodeId
//                 (frontend hooks/sell/useSellScreenActions.ts) and the web
//                 composer's TaxonomyOption documents "node id — what the
//                 draft and the write payload carry" (web components/sell/
//                 taxonomy.ts) — and the backend policy layer keys its
//                 attribute schemas on node ids (lib/categoryAttributes.ts).
//                 Legacy display-name rows keep working through the read
//                 path's categoryAliasTerms (below), which accepts every
//                 storable spelling.
//   subcategory → taxonomy node id, resolved parent-aware when the write
//                 carries a category, else only when the spelling is
//                 globally unique; ambiguous names ('Clothing' exists under
//                 women/men/designer/kids) pass through untouched — a
//                 normaliser that guesses a parent corrupts the row.
//   brand       → canonical display name via lib/brandResolver.ts (the one
//                 brand grammar: exact → NFKD-normalized → synonym).
//                 Unknown brands pass through verbatim — the marketplace is
//                 open (migration 413's recorded spelling decision).
//   size        → seeded size node name ('2XL', 'UK 7', '28', 'One size'),
//                 matched case-insensitively and through the seeded synonyms
//                 ('2xl', '28w', …) and a folded token (spaces/punctuation
//                 dropped: 'uk 7' == 'UK7'). Unmatched values stay verbatim.
//   condition   → one of the four canonical condition names, matched through
//                 name + seeded synonyms (migration 414) case-insensitively.
//
// LENIENT BY CONTRACT: a value that matches nothing is stored as given —
// the marketplace is open and rejection is a product decision, not a
// normaliser's. What the normaliser guarantees is the other direction: every
// spelling that MEANS a canonical value collapses to it.
//
// The pure resolution functions below are shared with the catalogue-import
// mapping layer (mapping/catalog/*), which applies the same vocabulary with
// importer semantics (unresolved required field → null + needs_input, never
// a guess).

export type TaxonomyExecutor = Pick<Pool | PoolClient, 'query'>;

export interface TaxonomyVocabularyNode {
  id: string;
  name: string;
  displayKey: string;
  /** The registry types the normaliser converges. 'colour'/'material' join
   *  with migration 419's vocabulary wave — the attributes map's two
   *  vocabulary keys (normaliseListingAttributeValues) read the same rows
   *  the field normaliser does. */
  type: 'category' | 'condition' | 'size' | 'brand' | 'colour' | 'material';
  parentId: string | null;
  sortOrder: number;
  synonyms: readonly string[];
}

/** The five free-text listing taxonomy fields a write may carry. */
export interface ListingTaxonomyFieldValues {
  category?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  size?: string | null;
  condition?: string | null;
}

/** The attributes-map keys the read-path normaliser converges. Colour and
 *  material are the two the facet engine counts (migration 418's generated
 *  columns); converging them here keeps 'Navy' / 'navy' / 'navy blue' from
 *  splitting the listings.colour facet into near-duplicate options. */
const ATTRIBUTE_VOCABULARY_KEYS = ['colour', 'material'] as const;

/**
 * Converge the attributes map's vocabulary keys against the live taxonomy
 * (type='colour' / type='material' rows — migrations 419 / 413). PURE and
 * LENIENT by the same contract as the field normaliser: a value that
 * matches a node's name / display_key / synonym (case-insensitive, trimmed)
 * collapses to the canonical NAME; anything else passes through verbatim —
 * the marketplace is open, and rejection is a product decision, not a
 * normaliser's. Non-string values (fit-style enums, numbers) are untouched;
 * a missing key is not invented.
 *
 * Wiring: the read side of every attributes write that carries these keys
 * (the composer publish path today) — the generated columns re-project on
 * every write, so one convergence point covers all six mutation paths for
 * rows that carry the keys.
 */
export function normaliseListingAttributeValues(
  attributes: Record<string, string | number | boolean> | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): Record<string, string | number | boolean> | null | undefined {
  if (attributes == null) return attributes;
  const out: Record<string, string | number | boolean> = { ...attributes };
  for (const attrKey of ATTRIBUTE_VOCABULARY_KEYS) {
    const value = out[attrKey];
    if (typeof value !== 'string') continue;
    const raw = value.trim();
    if (!raw) continue;
    const lower = key(raw);
    const vocabulary = nodes.filter((n) => n.type === attrKey);
    // Name tier first: a canonical name always beats another row's synonym.
    let resolved: string | null = null;
    for (const node of vocabulary) {
      if (key(node.name) === lower) { resolved = node.name; break; }
    }
    if (!resolved) {
      for (const node of vocabulary) {
        if (
          key(node.displayKey) === lower ||
          node.synonyms.some((synonym) => key(synonym) === lower)
        ) { resolved = node.name; break; }
      }
    }
    if (resolved) out[attrKey] = resolved;
  }
  return out;
}

const key = (value: string): string => value.trim().toLowerCase();

// ── Category resolution ────────────────────────────────────────────────────

/**
 * Resolve any storable spelling of a category to its node id.
 *
 * Match order (first hit wins):
 *   1. exact node id (byte-equal) — the composer's native form,
 *   2. root-node spellings (id / display_key / name / synonyms,
 *      case-insensitive) — root-first so 'sports' lands on the root even
 *      though 'cars-sports' is also named 'Sports',
 *   3. non-root node id / display_key (globally unique) — converges legacy
 *      rows that stored a child id spelling.
 *
 * Non-root NAMES are deliberately not matched here: 'Clothing' under
 * four parents is ambiguous without a category context, and guessing a
 * parent would corrupt the row. Subcategory resolution owns that case.
 * Returns null when nothing matches (callers decide: write path keeps the
 * raw value; the importer reports needs_input).
 */
export function resolveCategoryNodeId(
  value: string | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): string | null {
  const raw = value?.trim();
  if (!raw) return null;

  const categories = nodes.filter((n) => n.type === 'category');

  for (const node of categories) {
    if (node.id === raw) return node.id;
  }

  const lower = key(raw);
  for (const node of categories) {
    if (node.parentId !== null) continue;
    if (matchesSpelling(node, lower)) return node.id;
  }
  for (const node of categories) {
    if (node.parentId === null) continue;
    if (key(node.id) === lower || key(node.displayKey) === lower) return node.id;
  }
  return null;
}

function matchesSpelling(
  node: TaxonomyVocabularyNode,
  lower: string,
): boolean {
  return (
    key(node.id) === lower ||
    key(node.displayKey) === lower ||
    key(node.name) === lower ||
    node.synonyms.some((synonym) => key(synonym) === lower)
  );
}

/**
 * Resolve a subcategory spelling to its node id.
 *
 * Match order:
 *   1. exact node id,
 *   2. children of `parentCategory` (resolved through
 *      resolveCategoryNodeId first) matched on id / display_key / name /
 *      synonyms — the parent-aware tier that makes 'Clothing' resolvable
 *      exactly when the write says which parent it means,
 *   3. a globally unique name/synonym across ALL category nodes —
 *      'Trading cards' owns one row, so it resolves without context.
 *
 * An ambiguous name with no usable parent hint returns null — the write
 * path keeps the raw value, the importer surfaces needs_input. It never
 * guesses a parent.
 */
export function resolveSubcategoryNodeId(
  value: string | null | undefined,
  parentCategory: string | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): string | null {
  const raw = value?.trim();
  if (!raw) return null;

  const categories = nodes.filter((n) => n.type === 'category');

  for (const node of categories) {
    if (node.id === raw) return node.id;
  }

  const lower = key(raw);

  const parentId = resolveCategoryNodeId(parentCategory, nodes);
  if (parentId) {
    for (const node of categories) {
      if (node.parentId !== parentId) continue;
      if (matchesSpelling(node, lower)) return node.id;
    }
  }

  const uniqueMatches = new Set<string>();
  for (const node of categories) {
    const hits =
      key(node.name) === lower ||
      node.synonyms.some((synonym) => key(synonym) === lower) ||
      key(node.id) === lower ||
      key(node.displayKey) === lower;
    if (hits) uniqueMatches.add(node.id);
    if (uniqueMatches.size > 1) return null; // ambiguous — never guess
  }
  const [only] = [...uniqueMatches];
  return only ?? null;
}

// ── Condition / size / brand resolution ───────────────────────────────────

/**
 * Resolve a condition spelling to one of the four canonical condition names
 * (name + seeded synonyms, case-insensitive). Null when unrecognised.
 */
export function resolveConditionName(
  value: string | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const lower = key(raw);

  const conditions = nodes.filter((n) => n.type === 'condition');
  // Name tier first: a canonical name always beats a synonym of another row.
  for (const node of conditions) {
    if (key(node.name) === lower) return node.name;
  }
  for (const node of conditions) {
    if (node.synonyms.some((synonym) => key(synonym) === lower)) return node.name;
  }
  return null;
}

/**
 * Resolve a size spelling to its seeded canonical name.
 *
 * Tiers: exact name → lowercase name/synonym → folded token (normalizeBrandToken:
 * NFKD, diacritics/case/punctuation/spacing dropped) over names, then
 * synonyms. The folded tier collapses 'uk 7' / 'UK7' / 'UK-7' onto 'UK 7'
 * and '28 W' / 'w28' onto '28'. Build order is sort_order-stable and a key
 * that would collide across different targets keeps the first winner —
 * seeded collisions are locked absent in taxonomyNormalisation.test.ts.
 */
export function resolveSizeName(
  value: string | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): string | null {
  const raw = value?.trim();
  if (!raw) return null;

  const sizes = [...nodes.filter((n) => n.type === 'size')].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );

  for (const node of sizes) {
    if (node.name === raw) return node.name;
  }

  const lower = key(raw);
  for (const node of sizes) {
    if (
      key(node.name) === lower ||
      node.synonyms.some((synonym) => key(synonym) === lower)
    ) {
      return node.name;
    }
  }

  const token = normalizeBrandToken(raw);
  if (token) {
    for (const node of sizes) {
      if (normalizeBrandToken(node.name) === token) return node.name;
    }
    for (const node of sizes) {
      if (node.synonyms.some((synonym) => normalizeBrandToken(synonym) === token)) {
        return node.name;
      }
    }
  }
  return null;
}

/**
 * Resolve a brand spelling to its canonical display name through
 * lib/brandResolver.ts — the single brand grammar shared with
 * GET /taxonomy/brand/search and the importer. Null when the brand is not
 * in the vocabulary (callers keep the raw value / land it verbatim).
 */
export function resolveBrandCanonical(
  value: string | null | undefined,
  nodes: readonly TaxonomyVocabularyNode[],
): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const brands: TaxonomyBrandNode[] = nodes
    .filter((n) => n.type === 'brand')
    .map((n) => ({ id: n.id, name: n.name, synonyms: n.synonyms }));
  return createBrandResolver(brands).resolve(raw).canonicalName;
}

// ── Pure field normaliser (write-path semantics) ──────────────────────────

/**
 * Normalise the five listing taxonomy fields against the vocabulary.
 * PURE: same input + vocabulary → same output; no database, no clock.
 *
 * Lenient contract: every key of `values` is present in the result; an
 * unmatched (or empty-vocabulary) value passes through unchanged, and
 * null/undefined survive as given. The subcategory tier uses the write's
 * own (already-normalised) category as its parent hint, so a create that
 * carries both converges both.
 */
export function normaliseListingTaxonomyValues(
  values: ListingTaxonomyFieldValues,
  nodes: readonly TaxonomyVocabularyNode[],
): {
  category: string | null | undefined;
  subcategory: string | null | undefined;
  brand: string | null | undefined;
  size: string | null | undefined;
  condition: string | null | undefined;
} {
  const category =
    values.category === undefined || values.category === null
      ? values.category
      : resolveCategoryNodeId(values.category, nodes) ?? values.category;

  const subcategory =
    values.subcategory === undefined || values.subcategory === null
      ? values.subcategory
      : resolveSubcategoryNodeId(values.subcategory, category, nodes) ?? values.subcategory;

  const brand =
    values.brand === undefined || values.brand === null
      ? values.brand
      : resolveBrandCanonical(values.brand, nodes) ?? values.brand;

  const size =
    values.size === undefined || values.size === null
      ? values.size
      : resolveSizeName(values.size, nodes) ?? values.size;

  const condition =
    values.condition === undefined || values.condition === null
      ? values.condition
      : resolveConditionName(values.condition, nodes) ?? values.condition;

  return { category, subcategory, brand, size, condition };
}

// ── DB-backed loader + wiring helper ──────────────────────────────────────

const VOCABULARY_TYPES = ['category', 'condition', 'size', 'brand', 'colour', 'material'] as const;

let vocabCache: {
  nodes: TaxonomyVocabularyNode[];
  expiresAt: number;
} | null = null;
const CACHE_TTL_MS = 60_000;

/**
 * Load the active taxonomy vocabulary (category/condition/size/brand rows)
 * through any executor — Pool for routes, PoolClient inside a transaction.
 * 60s TTL cache (same convention as the alias cache below); on any query
 * failure the vocabulary degrades to empty and the normaliser is a
 * pass-through — a taxonomy outage must never block a listing write.
 */
export async function loadListingTaxonomyVocabulary(
  executor: TaxonomyExecutor,
): Promise<TaxonomyVocabularyNode[]> {
  if (vocabCache && Date.now() < vocabCache.expiresAt) {
    return vocabCache.nodes;
  }
  try {
    const result = await executor.query<{
      id: string;
      name: string;
      display_key: string;
      type: TaxonomyVocabularyNode['type'];
      parent_id: string | null;
      sort_order: number;
      synonyms: string[] | null;
    }>(
    `SELECT id, name, display_key, type, parent_id, sort_order, synonyms
     FROM taxonomy_nodes
     WHERE is_active = true
       AND type IN ('category', 'condition', 'size', 'brand', 'colour', 'material')`,
    );

    const nodes: TaxonomyVocabularyNode[] = result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      displayKey: row.display_key,
      type: row.type,
      parentId: row.parent_id,
      sortOrder: Number(row.sort_order),
      synonyms: Array.isArray(row.synonyms) ? row.synonyms : [],
    }));
    vocabCache = { nodes, expiresAt: Date.now() + CACHE_TTL_MS };
    return nodes;
  } catch {
    // Taxonomy unavailable — lenient degradation, values pass through.
    return [];
  }
}

/**
 * The write-path wiring entry point: normalise the five free-text fields
 * against the live vocabulary. Async because the vocabulary is DB-backed;
 * lenient by contract (see the module header) — an unavailable taxonomy
 * returns the input unchanged.
 *
 * Generic over the caller's field shape: the pure normaliser only ever
 * outputs a resolution (a string) or the caller's own value, so the
 * caller's `string | undefined` (zod-parsed bodies) or `string | null`
 * (stored rows) field types survive the round trip.
 */
export async function normaliseListingWriteFields<
  T extends ListingTaxonomyFieldValues,
>(executor: TaxonomyExecutor, values: T): Promise<T> {
  const nodes = await loadListingTaxonomyVocabulary(executor);
  if (nodes.length === 0) return { ...values };
  return { ...values, ...normaliseListingTaxonomyValues(values, nodes) } as T;
}

// ── Browse/read-path category aliasing ────────────────────────────────────
//
// l.category / l.subcategory are mixed-vocabulary columns: native writes the
// canonical display name ('Hobbies & collectables'), the web composer writes
// the node id ('hobbies'), and legacy rows predate both. A browse filter that
// compares a route slug against only one form silently misses rows stored in
// the other.
//
// categoryAliasTerms resolves any inbound form (node id, display_key, name,
// or synonym — case-insensitive) to the full set of storable spellings for
// that node, so `LOWER(l.category) = ANY(terms)` matches every row regardless
// of which client wrote it. Unresolvable params pass through verbatim so
// legacy free-text categories keep working.

interface CategoryNodeAlias {
  /** Every lowercase spelling a stored column may carry for this node. */
  storables: string[];
}

let aliasCache: { map: Map<string, CategoryNodeAlias>; expiresAt: number } | null = null;

async function loadCategoryAliases(db: Pool): Promise<Map<string, CategoryNodeAlias>> {
  const result = await db.query<{
    id: string;
    display_key: string;
    name: string;
    synonyms: string[];
  }>(
    `SELECT id, display_key, name, synonyms
     FROM taxonomy_nodes
     WHERE is_active = true AND type = 'category'`,
  );

  const map = new Map<string, CategoryNodeAlias>();
  for (const row of result.rows) {
    const storables = [
      ...new Set(
        [row.id, row.display_key, row.name]
          .map((v) => v.toLowerCase())
          .filter(Boolean),
      ),
    ];
    const alias: CategoryNodeAlias = { storables };
    // Every inbound spelling resolves to the same storable set.
    for (const k of [row.id, row.display_key, row.name, ...row.synonyms]) {
      const lower = k.toLowerCase();
      if (lower && !map.has(lower)) map.set(lower, alias);
    }
  }
  return map;
}

async function getCategoryAliases(db: Pool): Promise<Map<string, CategoryNodeAlias>> {
  if (aliasCache && Date.now() < aliasCache.expiresAt) {
    return aliasCache.map;
  }
  try {
    const map = await loadCategoryAliases(db);
    aliasCache = { map, expiresAt: Date.now() + CACHE_TTL_MS };
    return map;
  } catch {
    return new Map();
  }
}

/**
 * Resolve one inbound category filter term to every lowercase spelling the
 * stored column may carry. Unknown terms return [term.toLowerCase()].
 */
export async function categoryAliasTerms(db: Pool, term: string): Promise<string[]> {
  const alias = (await getCategoryAliases(db)).get(term.toLowerCase());
  return alias?.storables ?? [term.toLowerCase()];
}

/**
 * Resolve a list of inbound terms — union of each term's storable set.
 */
export async function categoryAliasTermsMany(db: Pool, terms: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const t of terms) {
    for (const s of await categoryAliasTerms(db, t)) out.add(s);
  }
  return [...out];
}

// ── Facet-side category vocabulary ────────────────────────────────────────
//
// The category facet group (lib/catalogueFacets.ts) aggregates the raw
// spellings stored in l.category and merges them into one option per
// canonical node. That merge needs the INVERSE of categoryAliasTerms:
// every lowercase spelling a stored column may carry → the node it
// belongs to. Deliberately UN cached: the alias cache above serves
// per-clause resolution (many calls per request); the facet vocabulary is
// read once per facet request, and a cache here would make the facet
// engine's query shape depend on call order across tests and requests —
// one small taxonomy SELECT per request is the honest, order-independent
// cost. Degrades to an empty map on query failure: the group then returns
// zero options (honest "no counts"), never a fabricated merge.

export interface CategoryFacetOption {
  /** Canonical node id — the value the filter wire carries. */
  value: string;
  /** Display name for the refinement rail. */
  label: string;
}

/**
 * Every lowercase storable spelling of a TOP-LEVEL category → its node.
 *
 * Roots only, deliberately: the refinement rail's category group is the
 * department tree — top-level entries — and that is the grammar this
 * vocabulary serves (the web's directory-aware client facet always showed
 * directory slugs, which are root node ids). A child display name stored
 * in l.category ('Dresses' under four parents) is ambiguous without a
 * category context and is NOT mapped — attributing its count to whichever
 * parent sorted first would corrupt the facet; the row stays out of the
 * options exactly as the client facet left it out.
 *
 * Spellings per root: id / display_key / name / synonyms — the same
 * storable set categoryAliasTerms resolves, so a stored value merges onto
 * exactly the node its own filter selection would resolve to. First claim
 * wins per spelling (sort_order-stable via the query order).
 *
 * Rows without a usable id/name are skipped — a malformed vocabulary row
 * degrades to "not mapped", never a crash that fails the whole facet
 * response.
 */
export async function categoryFacetVocabulary(
  db: Pool,
): Promise<Map<string, CategoryFacetOption>> {
  const result = await db.query<{
    id: string;
    display_key: string;
    name: string;
    synonyms: string[] | null;
  }>(
    `SELECT id, display_key, name, synonyms
     FROM taxonomy_nodes
     WHERE is_active = true AND type = 'category' AND parent_id IS NULL
     ORDER BY sort_order, id`,
  );
  const map = new Map<string, CategoryFacetOption>();
  for (const row of result.rows) {
    if (!row.id || !row.name) continue;
    const option: CategoryFacetOption = { value: row.id, label: row.name };
    const spellings = [row.id, row.display_key, row.name, ...(Array.isArray(row.synonyms) ? row.synonyms : [])];
    for (const spelling of spellings) {
      const lower = spelling?.toLowerCase();
      if (lower && !map.has(lower)) map.set(lower, option);
    }
  }
  return map;
}
