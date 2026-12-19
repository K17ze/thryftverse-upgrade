// ── Brand resolution over taxonomy_nodes brands ────────────────────────────
//
// The marketplace is open: sellers list unbranded and off-taxonomy goods, and
// import passes brand strings through verbatim. So resolution is LENIENT by
// contract — an unmatched brand is reported as "not in taxonomy" (resolved:
// false) and callers keep the original value, optionally recording that the
// brand has no taxonomy row. What the resolver guarantees is the opposite
// direction: every spelling that MEANS a taxonomy brand collapses to it, so
// 'HERMÈS' / 'hermes' / 'Hermes', "Levi's" / 'levis' / 'levi strauss' and
// 'calvin-klein' / 'Calvin Klein' all land on the same canonical row instead
// of forking facets and search filters.
//
// Matching grammar, in order (first hit wins):
//   1. exact      — byte-equal to a canonical brand name
//   2. normalized — equal after normalizeBrandToken: NFKD + diacritic strip
//                   + lowercase + drop every non-alphanumeric. This single
//                   pass covers case ('NIKE'), accent ('Stüssy' → 'stussy',
//                   'Hermès' → 'hermes') and punctuation/spacing
//                   ("Levi's" → 'levis', 'H&M' → 'hm', 'Dr. Martens' →
//                   'drmartens' == 'dr martens').
//   3. synonym    — the input normalizes to one of the row's synonyms
//                   (kept tiny and only for genuinely different words:
//                   'lv', 'ysl', 'tnf', 'north face', 'docs', 'levi strauss').
//
// Pure functions over plain rows — no database here. Callers load the brand
// set (type='brand', is_active=true) and pass it in; the same functions feed
// the /taxonomy/brand/search endpoint and (in a later wave) the write-path
// normaliser and the client vocabularies, so the grammar lives in exactly
// one place.
//
// NOTE on ranking: taxonomy_nodes has no frequency/popularity column, so
// search results order by match strength (exact > prefix > contains) then
// the taxonomy's own sort_order — an honest ordering, not an invented
// popularity signal.

export interface TaxonomyBrandNode {
  id: string;
  name: string;
  synonyms?: readonly string[];
}

/** How an input resolved to a taxonomy brand. */
export type BrandMatchKind = 'exact' | 'normalized' | 'synonym';

export interface BrandResolution {
  /** The input as given (empty string when input was null/undefined). */
  input: string;
  /** Whether a taxonomy brand matched. False = lenient pass-through. */
  resolved: boolean;
  /** How it matched; null when unresolved. */
  match: BrandMatchKind | null;
  /** Matched brand node id; null when unresolved. */
  nodeId: string | null;
  /** Canonical display name of the matched brand; null when unresolved. */
  canonicalName: string | null;
}

export type BrandSearchMatch = 'exact' | 'prefix' | 'contains';

export interface BrandSearchHit {
  id: string;
  name: string;
  match: BrandSearchMatch;
}

/**
 * The one normalisation every match tier shares: accents folded, case
 * folded, all punctuation and whitespace dropped. 'H&M', 'h&m' and 'HM'
 * are one token; 'Dr. Martens' and 'dr martens' are one token.
 */
export function normalizeBrandToken(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const UNRESOLVED = (input: string): BrandResolution => ({
  input,
  resolved: false,
  match: null,
  nodeId: null,
  canonicalName: null,
});

/** Precomputed match index over one brand set. */
export interface BrandResolver {
  resolve(input: string | null | undefined): BrandResolution;
}

export function createBrandResolver(
  brands: readonly TaxonomyBrandNode[],
): BrandResolver {
  const byExactName = new Map<string, TaxonomyBrandNode>();
  const byNormalized = new Map<string, TaxonomyBrandNode>();
  const byNormalizedSynonym = new Map<string, TaxonomyBrandNode>();

  for (const brand of brands) {
    if (!byExactName.has(brand.name)) byExactName.set(brand.name, brand);
    const normalized = normalizeBrandToken(brand.name);
    if (normalized && !byNormalized.has(normalized)) byNormalized.set(normalized, brand);
    for (const synonym of brand.synonyms ?? []) {
      const key = normalizeBrandToken(synonym);
      // A synonym never shadows the brand's own name tier.
      if (key && !byNormalized.has(key) && !byNormalizedSynonym.has(key)) {
        byNormalizedSynonym.set(key, brand);
      }
    }
  }

  return {
    resolve(input: string | null | undefined): BrandResolution {
      const raw = input ?? '';
      if (!raw.trim()) return UNRESOLVED(raw);

      const exact = byExactName.get(raw);
      if (exact) {
        return {
          input: raw,
          resolved: true,
          match: 'exact',
          nodeId: exact.id,
          canonicalName: exact.name,
        };
      }

      const token = normalizeBrandToken(raw);
      if (!token) return UNRESOLVED(raw);

      const normalized = byNormalized.get(token);
      if (normalized) {
        return {
          input: raw,
          resolved: true,
          match: 'normalized',
          nodeId: normalized.id,
          canonicalName: normalized.name,
        };
      }

      const synonym = byNormalizedSynonym.get(token);
      if (synonym) {
        return {
          input: raw,
          resolved: true,
          match: 'synonym',
          nodeId: synonym.id,
          canonicalName: synonym.name,
        };
      }

      // Unknown brands pass through leniently — the marketplace is open.
      return UNRESOLVED(raw);
    },
  };
}

/** One-shot convenience wrapper for callers without a hot loop. */
export function resolveBrand(
  input: string | null | undefined,
  brands: readonly TaxonomyBrandNode[],
): BrandResolution {
  return createBrandResolver(brands).resolve(input);
}

const SEARCH_RANK: Record<BrandSearchMatch, number> = {
  exact: 0,
  prefix: 1,
  contains: 2,
};

/**
 * Typeahead ranking for the brand picker. Match strength orders results
 * (exact > prefix > contains), then the taxonomy's own sort_order via the
 * caller-supplied brand order — there is no frequency column to rank by,
 * and none is invented. Synonyms participate at their own relationship to
 * the query; the hit always reports the canonical brand row.
 *
 * An empty/whitespace query returns no results — the endpoint decides
 * whether that is a 400 or an empty list; the function never guesses.
 */
export function searchBrands(
  query: string,
  brands: readonly TaxonomyBrandNode[],
  limit = 10,
): BrandSearchHit[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const exact = trimmed.toLowerCase();
  const token = normalizeBrandToken(trimmed);

  const hits: BrandSearchHit[] = [];
  const seen = new Set<string>();

  const consider = (
    brand: TaxonomyBrandNode,
    label: string,
    relationship: (candidate: string) => BrandSearchMatch | null,
  ) => {
    if (seen.has(brand.id)) return;
    const match = relationship(label);
    if (!match) return;
    seen.add(brand.id);
    hits.push({ id: brand.id, name: brand.name, match });
  };

  for (const brand of brands) {
    consider(brand, brand.name, (label) => {
      if (label.toLowerCase() === exact) return 'exact';
      return null;
    });
  }
  for (const brand of brands) {
    consider(brand, brand.name, (label) => {
      const normalized = normalizeBrandToken(label);
      if (!token || !normalized) return null;
      if (normalized.startsWith(token)) return 'prefix';
      return null;
    });
  }
  for (const brand of brands) {
    if (seen.has(brand.id)) continue;
    consider(brand, brand.name, (label) => {
      const normalized = normalizeBrandToken(label);
      if (!token || !normalized) return null;
      if (normalized.includes(token)) return 'contains';
      return null;
    });
  }
  // Synonym hits are considered after every name-based hit, so a synonym
  // match ranks below a name match of equal relationship — the brand's own
  // spelling is stronger evidence than an alias. (Ties within a tier keep
  // brand order: Array#sort is stable, and callers load brands ordered by
  // sort_order.)
  for (const tier of ['prefix', 'contains'] as const) {
    for (const brand of brands) {
      for (const synonym of brand.synonyms ?? []) {
        consider(brand, synonym, (label) => {
          const normalized = normalizeBrandToken(label);
          if (!token || !normalized) return null;
          if (tier === 'prefix' && normalized.startsWith(token)) return 'prefix';
          if (tier === 'contains' && normalized.includes(token)) return 'contains';
          return null;
        });
        if (seen.has(brand.id)) break;
      }
    }
  }

  // Stable sort: equal match ranks keep the caller's brand order
  // (loaded ORDER BY sort_order).
  return hits
    .sort((a, b) => SEARCH_RANK[a.match] - SEARCH_RANK[b.match])
    .slice(0, Math.max(0, limit));
}
