// ─────────────────────────────────────────────────────────────────────────────
// Retrieval metadata — honest capability disclosure for search responses.
//
// Every search endpoint returns a `retrievalMeta` object describing which
// retrieval method actually produced the results, whether a higher-capability
// method was attempted but fell back, and whether a vector embedder is
// configured. This lets clients (and operators) distinguish a true hybrid
// search from a silent lexical fallback, and prevents the API from implying
// semantic/AI capabilities that were not used.
//
// Guiding rule: never claim a method that was not used. If semantic search
// was attempted but the embedder was unconfigured, the response says
// `method: 'lexical'` with a `fallbackReason` — it does not say 'semantic'.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The retrieval method that actually produced the results.
 *
 * - `lexical`                  — keyword / full-text matching (no vectors).
 * - `hybrid`                   — combined keyword + vector search (Meilisearch
 *                                hybrid with a configured embedder).
 * - `semantic`                 — pure vector / embedding similarity.
 * - `heuristic_color_features` — deterministic colour-and-layout image
 *                                heuristic (visual search). NOT AI/ML.
 * - `media_embedding`          — stored media-embedding cosine similarity
 *                                (visual search, W26-G). The query vector
 *                                is reused from a byte-identical embedded
 *                                asset (no request-time encoder exists);
 *                                uncovered candidates keep their colour-
 *                                heuristic rank. Only reported when the
 *                                embedding leg actually scored ≥1 item.
 *                                O27: this is a pool-level claim — the
 *                                response may mix embedding-scored,
 *                                heuristic-scored and unscored items;
 *                                each item's `matchMethod` carries the
 *                                per-candidate truth and
 *                                `embeddingRanking.scoredCandidates` /
 *                                `candidateCount` expose the coverage.
 * - `filter_only`              — structured SQL filters only, no text or
 *                                vector relevance (visual search fallback).
 * - `keyword_parser`           — natural-language query parsed into
 *                                structured filters via keyword rules
 *                                (conversational search). NOT AI/ML.
 */
export type RetrievalMethod =
  | 'lexical'
  | 'hybrid'
  | 'semantic'
  | 'heuristic_color_features'
  | 'media_embedding'
  | 'filter_only'
  | 'keyword_parser';

/**
 * Reasons a higher-capability retrieval method was attempted but could not
 * be used, so a lower-capability method produced the results instead.
 */
export type RetrievalFallbackReason =
  | 'embedder_unconfigured'
  | 'hybrid_search_failed'
  | 'no_image_supplied'
  | 'image_decode_failed'
  | 'fts_no_matches_ilike_fallback'
  /**
   * FTS produced zero rows and the fallback query included pg_trgm
   * trigram-similarity matching on title/brand (migration 298) alongside
   * the literal substring clauses. Only set for queries long enough for
   * trigrams to be meaningful (>= 3 chars); shorter queries still report
   * 'fts_no_matches_ilike_fallback'.
   */
  | 'fts_no_matches_trgm';

/**
 * Capability metadata attached to every search response. Present on all
 * search endpoints so the retrieval contract is honest end-to-end.
 */
export interface RetrievalMeta {
  /** The retrieval method that actually produced the results. */
  method: RetrievalMethod;
  /**
   * Present only when a higher-capability method was attempted but failed,
   * and a lower-capability method was used instead. Absent when the
   * intended method succeeded with no fallback.
   */
  fallbackReason?: RetrievalFallbackReason;
  /**
   * Whether a vector embedder is configured for the search backend. False
   * for the in-memory adapter, the Elasticsearch placeholder, and any
   * Meilisearch instance with no code-level evidence of a configured
   * embedder. True only when a hybrid/semantic search actually succeeded.
   */
  embedderConfigured: boolean;
  /**
   * Search backend identifier + version, when known. Lets operators
   * correlate capability with a deployed engine version.
   */
  searchEngineVersion?: string;
  /**
   * Which backend actually served the request ('in_memory' |
   * 'meilisearch' | 'elasticsearch_placeholder'). Lets clients and ops
   * distinguish shared-index results from process-local fallback results.
   */
  backend?: string;
  /**
   * Present only when a shared backend was configured but unavailable and
   * the process-local index served the request instead. Presence means the
   * response may diverge across replicas.
   */
  degraded?: boolean;
  /**
   * Visual search only (R24): 'region' when a supplied ROI rect was
   * actually applied to the query image before feature extraction,
   * 'whole_image' otherwise. Never reports 'region' for a degenerate crop
   * that fell back to whole-image scoring.
   */
  queryScope?: 'whole_image' | 'region';
}
