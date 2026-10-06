/**
 * Web visual-search service — POST /visual-search, mirroring the mobile
 * visualSearchApi. Accepts an image URL or base64 payload plus optional
 * facet/region scoping; returns ranked listing rows mapped through the
 * canonical listing mapper.
 */

import { fetchJson } from '../http';
import {
  mapBackendListings,
  type BackendListingRow,
} from '../mappers';
import type { Listing } from '@/lib/contracts/domain';

export interface VisualSearchRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisualSearchFacets {
  color?: string;
  /**
   * W26-G repair (M1): union of per-object colour facets — pooled OR-wise
   * with `color` server-side so each framed object's detected colour can
   * surface its own matches.
   */
  colors?: string[];
  style?: string;
}

export interface VisualSearchRequest {
  imageUrl?: string;
  imageBase64?: string;
  query?: string;
  category?: string;
  /** W26-G repair (M1): per-object category union — OR'd with `category`. */
  categories?: string[];
  brand?: string;
  /** W26-G repair (M1): per-object brand union — OR'd with `brand`. */
  brands?: string[];
  size?: string;
  condition?: string;
  minPrice?: number;
  maxPrice?: number;
  facets?: VisualSearchFacets;
  region?: VisualSearchRegion;
  /**
   * W26-G multi-object: one rect per framed object (max 4, matching the
   * backend cap). The backend scores each region independently and
   * annotates items with `objectScores`/`objectIndex`. `regions` wins
   * over `region` when both are sent; the singular field remains the
   * single-region contract for older callers.
   */
  regions?: VisualSearchRegion[];
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'similarity';
  limit?: number;
}

/**
 * Structured capability metadata the backend attaches to every
 * POST /visual-search response (lib/retrievalMeta.ts). `method` names
 * what actually produced the results — 'heuristic_color_features' is the
 * deterministic colour-and-layout heuristic, 'filter_only' the no-usable-
 * image fallback; `fallbackReason` says why image scoring did not run.
 * O27: 'media_embedding' is a pool-level claim — it means the embedding
 * leg scored ≥1 candidate, not that every row was embedding-ranked. The
 * per-item `matchMethod` field and `embeddingRanking.candidateCount`
 * carry the exact coverage.
 */
export interface VisualSearchRetrievalMeta {
  method: string;
  fallbackReason?: string;
  embedderConfigured: boolean;
  searchEngineVersion?: string;
  /** 'region' only when a supplied ROI rect actually cropped feature
   *  extraction; 'whole_image' otherwise. */
  queryScope?: 'whole_image' | 'region';
}

/** Per-facet-value candidate counts within the retrieval scope (F08). */
export interface VisualSearchFacetCounts {
  colors: { value: string; count: number }[];
  styles: { value: string; count: number }[];
}

/**
 * W26-G: server-derived refinement guides — the dominant facets of the
 * match pool itself (category/brand counts over the candidate set, plus
 * colour-vocabulary hits in the pool's own text). The refinement bar can
 * render these as chips grounded in what actually matched; absent when
 * the pool was empty.
 */
export interface VisualSearchRefinementGuides {
  categories: { value: string; count: number }[];
  brands: { value: string; count: number }[];
  colors: { value: string; count: number }[];
}

/**
 * W26-G: disclosure of the media-embedding ranking leg. `status` names
 * exactly why embedding scores did or did not contribute:
 *   'scored'               — ≥1 candidate ranked on stored embeddings
 *   'no_serving_lineage'   — no 'ready' embeddings on this deploy
 *   'no_query_embedding'   — upload bytes match no embedded asset (there
 *                            is no request-time image encoder)
 *   'no_bound_media'       — candidates carry no bound media assets
 *   'skipped_region_scope' — a region-scoped query can't reuse whole-
 *                            image asset embeddings
 *   'unavailable'          — the lookup failed open to histogram ranking
 */
export interface VisualSearchEmbeddingRanking {
  status:
    | 'scored'
    | 'no_serving_lineage'
    | 'no_query_embedding'
    | 'no_bound_media'
    | 'skipped_region_scope'
    | 'unavailable';
  scoredCandidates: number;
  /**
   * O27: the candidate-pool size the score count is measured against —
   * scoredCandidates/candidateCount is the embedding leg's coverage.
   * Still the honest denominator on a skipped leg (0 of N scored).
   */
  candidateCount?: number;
  method?: string;
  degraded?: boolean;
  degradedReason?: string;
}

/** Full POST /visual-search result — the ranked listings plus the
 *  serve's own disclosures. Native surfaces all of this; dropping it
 *  would let the UI imply visual matching that never ran. */
export interface VisualSearchResult {
  items: Listing[];
  /** True only when real visual feature scoring ran server-side. */
  visualMatching: boolean;
  similarityMethod?: string;
  retrievalMeta?: VisualSearchRetrievalMeta;
  /** Per-facet-value match counts (`facets` on the wire). */
  facetCounts?: VisualSearchFacetCounts;
  /** Total listings matching the full filter scope, before the
   *  candidate cap / limit trim. */
  matchCount?: number;
  /** W26-G: dominant facets of the matched pool — refinement chips the
   *  server can honestly ground in "what matched". */
  refinementGuides?: VisualSearchRefinementGuides;
  /** W26-G: the embedding leg's honest outcome, when a query image was
   *  decoded. */
  embeddingRanking?: VisualSearchEmbeddingRanking;
  /** W26-G multi-object: listing id → index of the request `regions`
   *  entry that produced its best score. Only present when the request
   *  framed more than one object. */
  objectIndexById?: Record<string, number>;
  /** The backend's own disclosure line — preferred over composed copy. */
  note?: string;
}

interface VisualSearchResponse {
  ok: boolean;
  items?: (BackendListingRow & {
    objectIndex?: number;
    objectScores?: (number | null)[];
    /**
     * O27: per-candidate retrieval provenance — which leg produced this
     * item's score ('media_embedding' | 'heuristic_color_features' |
     * 'filter_only'). The response-level similarityMethod is pool-level;
     * this field is the authoritative per-item truth for labelling.
     */
    matchMethod?: string;
  })[];
  results?: (BackendListingRow & {
    objectIndex?: number;
    objectScores?: (number | null)[];
    matchMethod?: string;
  })[];
  visualMatching?: boolean;
  similarityMethod?: string;
  retrievalMeta?: VisualSearchRetrievalMeta;
  facets?: VisualSearchFacetCounts;
  matchCount?: number;
  refinementGuides?: VisualSearchRefinementGuides;
  embeddingRanking?: VisualSearchEmbeddingRanking;
  note?: string;
  error?: string;
}

export async function runVisualSearch(
  input: VisualSearchRequest,
  signal?: AbortSignal,
): Promise<VisualSearchResult> {
  const res = await fetchJson<VisualSearchResponse>('/visual-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    // Visual search is a heavy remote operation — allow a longer timeout and
    // skip the GET-dedup path (it's a POST, but explicit for clarity).
    signal,
  }, { timeoutMs: 30_000, skipDedup: true });
  if (!res.ok) throw new Error(res.error ?? 'Visual search failed');
  const rawItems = res.items ?? res.results ?? [];
  // Per-object annotations arrive on the raw rows, not through the
  // listing mapper — collect them before mapping so the results grid can
  // badge which framed object surfaced each item.
  const objectIndexById: Record<string, number> = {};
  let hasObjectIndex = false;
  for (const row of rawItems) {
    if (typeof row.objectIndex === 'number') {
      objectIndexById[row.id] = row.objectIndex;
      hasObjectIndex = true;
    }
  }
  return {
    items: mapBackendListings(rawItems),
    visualMatching: res.visualMatching === true,
    similarityMethod: res.similarityMethod,
    retrievalMeta: res.retrievalMeta,
    facetCounts: res.facets,
    matchCount: res.matchCount,
    refinementGuides: res.refinementGuides,
    embeddingRanking: res.embeddingRanking,
    objectIndexById: hasObjectIndex ? objectIndexById : undefined,
    note: res.note,
  };
}
