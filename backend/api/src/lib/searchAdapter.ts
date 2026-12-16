// ─────────────────────────────────────────────────────────────────────────────
// Search Adapter — pluggable search backend abstraction.
//
// Allows the search backend to be swapped between:
//   1. In-memory (current, for development) — wraps searchIndex.ts
//   2. Meilisearch (for production) — uses meilisearch SDK if configured
//   3. Elasticsearch (future) — interface-ready, not yet implemented
//
// The adapter is backward-compatible: existing code that imports
// `searchIndex` directly continues to work unchanged. New code should
// prefer `createSearchAdapter()` so the backend can be swapped via env.
// ─────────────────────────────────────────────────────────────────────────────

import {
  searchIndex,
  type IndexedListing,
  type SearchResult as InMemorySearchResult,
  type AutocompleteEntry,
} from './searchIndex.js';
import { meilisearchApiKey } from './meilisearchConfig.js';
import { logger } from './logger.js';

// ── Public Types ─────────────────────────────────────────────────────────────

/**
 * Backend identity reported by `SearchAdapter.retrievalInfo()`. Lets search
 * routes disclose which engine actually served a request, including the
 * Elasticsearch placeholder that silently behaves as in-memory search.
 */
export type SearchBackend =
  | 'in_memory'
  | 'meilisearch'
  | 'elasticsearch_placeholder';

/**
 * Capability descriptor for a search backend. Used by routes to build the
 * honest `retrievalMeta` on every response.
 */
export interface RetrievalInfo {
  backend: SearchBackend;
  /**
   * Whether a vector embedder is provably configured. Defaults to false:
   * there is no code-level evidence of a production embedder, and the
   * in-memory / Elasticsearch-placeholder backends have no vector support.
   * Set to true only when a hybrid/semantic search actually succeeds.
   */
  embedderConfigured: boolean;
  /**
   * True when a shared backend was configured but is unreachable and the
   * adapter is serving from the process-local fallback. This is the
   * observability signal ops must alert on — results still render, but
   * they are per-replica and can diverge. Absent/false when the selected
   * backend is serving as configured.
   */
  degraded?: boolean;
  /** Engine version string when known. */
  searchEngineVersion?: string;
}

/**
 * Where a write actually landed (audit §4.7 — a resolved `index()` call is
 * not proof of visibility):
 *   'remote' — the shared backend accepted the write. For Meilisearch this is
 *     a TASK SUBMISSION (addDocuments resolves when the task is enqueued, not
 *     applied); `taskUid` identifies the pending task so callers can confirm
 *     application via the tasks endpoint.
 *   'local'  — the write went to the process-local index: either that IS the
 *     configured backend (in-memory / placeholder) or the remote write failed
 *     and the degraded fallback absorbed it. A 'local' write is not visible
 *     to other replicas or to the shared index.
 */
export interface SearchIndexWriteResult {
  outcome: 'remote' | 'local';
  /** Meilisearch taskUid for 'remote' writes, when the SDK returned one. */
  taskUid?: number;
}

export interface SearchAdapter {
  index(listing: ListingDocument): Promise<SearchIndexWriteResult>;
  remove(id: string): Promise<SearchIndexWriteResult>;
  search(query: SearchQuery): Promise<SearchResult[]>;
  autocomplete(prefix: string, limit?: number): Promise<AutocompleteEntry[]>;
  health(): Promise<boolean>;
  /**
   * Report this backend's identity and vector capability so search routes
   * can attach honest `retrievalMeta` to responses. Does not perform a
   * search and must not throw.
   */
  retrievalInfo(): RetrievalInfo;
}

export interface ListingDocument {
  id: string;
  title: string;
  brand?: string;
  description: string;
  category: string;
  condition: string;
  sizes?: string[];
  price: number;
  currency: string;
  status: string;
  createdAt: string;
  /** Seller offer opt-out (migration 378). Undefined on pre-migration docs
   *  reads as the platform default (offers allowed). */
  acceptsOffers?: boolean;
}

export interface SearchQuery {
  query: string;
  filters?: {
    category?: string;
    condition?: string;
    size?: string;
    minPrice?: number;
    maxPrice?: number;
    acceptsOffers?: boolean;
  };
  limit?: number;
  offset?: number;
}

export interface SearchResult {
  id: string;
  score: number;
  document: ListingDocument;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a ListingDocument (adapter contract) into the richer
 * IndexedListing shape expected by the in-memory SearchIndex. Missing
 * optional fields are filled with neutral defaults so scoring still
 * functions without seller/popularity metadata.
 */
function toIndexedListing(doc: ListingDocument): IndexedListing {
  return {
    id: doc.id,
    sellerId: '',
    title: doc.title,
    description: doc.description,
    category: doc.category ?? null,
    brand: doc.brand ?? null,
    size: doc.sizes?.[0] ?? null,
    condition: doc.condition ?? null,
    priceGbp: doc.price,
    imageUrl: null,
    createdAt: doc.createdAt,
    sellerRating: null,
    viewCount: 0,
    saleCount: 0,
    sellerUsername: null,
    acceptsOffers: doc.acceptsOffers,
  };
}

/**
 * Convert an in-memory SearchResult back into the adapter's SearchResult
 * shape. The score is derived from the rank field (1-based position in the
 * full ranked set — lower rank = better match — inverted into a monotone
 * (0, 1] score). This is only honest because the index now reports the
 * REAL rank; when rank was a constant 1 every result scored 1 and the
 * computed relevance ranking never reached the wire.
 */
function fromInMemoryResult(result: InMemorySearchResult): SearchResult {
  return {
    id: result.id,
    score: result.rank > 0 ? 1 / result.rank : 1,
    document: {
      id: result.id,
      title: result.title,
      description: result.description,
      category: '',
      condition: '',
      price: result.priceGbp,
      currency: 'GBP',
      status: 'active',
      createdAt: result.createdAt,
      acceptsOffers: result.acceptsOffers,
    },
  };
}

// ── In-Memory Adapter ────────────────────────────────────────────────────────

/**
 * Wraps the existing in-memory SearchIndex (searchIndex.ts) behind the
 * SearchAdapter interface. Used in development and as a fallback when
 * no external search backend is configured.
 */
/** Extract the taskUid from a Meilisearch write-task response, when present. */
function writeTaskUid(result: unknown): number | undefined {
  const uid = (result as { taskUid?: unknown } | null)?.taskUid;
  return typeof uid === 'number' ? uid : undefined;
}

/**
 * Strip the characters that could terminate or escape a Meilisearch filter
 * string literal (`"` closes the literal, `\` is the universal escape
 * candidate). Applied to every caller-supplied filter value interpolated
 * into a filter expression — see the MeilisearchSearchAdapter.search call
 * sites for the full rationale.
 */
export function sanitizeFilterLiteral(value: string): string {
  return value.replace(/["\\]/g, '');
}

export class InMemorySearchAdapter implements SearchAdapter {
  async index(listing: ListingDocument): Promise<SearchIndexWriteResult> {
    searchIndex.addListing(toIndexedListing(listing));
    return { outcome: 'local' };
  }

  async remove(id: string): Promise<SearchIndexWriteResult> {
    searchIndex.removeListing(id);
    return { outcome: 'local' };
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    const results = searchIndex.search(query.query, {
      filters: {
        category: query.filters?.category,
        condition: query.filters?.condition,
        size: query.filters?.size,
        priceMin: query.filters?.minPrice,
        priceMax: query.filters?.maxPrice,
        acceptsOffers: query.filters?.acceptsOffers,
      },
      limit: query.limit,
      offset: query.offset,
    });
    return results.map(fromInMemoryResult);
  }

  async autocomplete(prefix: string, limit: number = 8): Promise<AutocompleteEntry[]> {
    return searchIndex.autocomplete(prefix, limit);
  }

  async health(): Promise<boolean> {
    // The in-memory index is always healthy if the process is running.
    return true;
  }

  retrievalInfo(): RetrievalInfo {
    // The in-memory index is a lexical keyword index with no vector
    // embedder. Honest default: embedderConfigured is always false here.
    return {
      backend: 'in_memory',
      embedderConfigured: false,
      searchEngineVersion: 'in-memory-v1',
    };
  }
}

// ── Meilisearch Adapter ──────────────────────────────────────────────────────

/**
 * Highlight tag pair used by the term-derived autocomplete. Meilisearch's
 * defaults (`<em>`/`</em>`) are restated explicitly so the term extraction
 * below parses a contract this file controls, not an implicit default.
 */
const HIGHLIGHT_PRE_TAG = '<em>';
const HIGHLIGHT_POST_TAG = '</em>';
/** Matches one highlighted term inside a `_formatted` attribute value. */
const HIGHLIGHT_MATCH = /<em>(.*?)<\/em>/g;

/**
 * Meilisearch-backed search adapter for production. Uses the meilisearch
 * SDK when available and configured. If the SDK is not installed or the
 * MEILISEARCH_URL is unreachable at construction time, operations fall
 * back to the in-memory adapter so the service never hard-fails.
 *
 * Required environment variables:
 *   MEILISEARCH_URL   — e.g. http://meilisearch:7700
 *   MEILISEARCH_KEY   — master/search API key (optional for dev instances).
 *                       MEILISEARCH_API_KEY is accepted as a legacy alias
 *                       via meilisearchApiKey() (see meilisearchConfig.ts).
 */
export class MeilisearchSearchAdapter implements SearchAdapter {
  private readonly indexName: string;
  private client: unknown = null;
  private fallback = new InMemorySearchAdapter();
  private readonly url: string;
  private readonly key: string | undefined;
  /**
   * True only while the configured backend is actually serving. Flips false
   * on init failure or any request error so `health()` and `retrievalInfo()`
   * report the degraded state instead of claiming Meilisearch while the
   * process-local fallback does the work.
   */
  private backendReachable = false;

  /**
   * Insertion-ordered ids this adapter has mirrored into the process-local
   * fallback index. The mirror exists so a mid-session Meilisearch outage
   * serves a coherent corpus instead of an empty/stale index; the cap keeps
   * the shadow copy bounded on large catalogues (oldest mirrored ids are
   * evicted first — the fallback is a safety net, not the source of truth).
   */
  private static readonly FALLBACK_MIRROR_CAP = 10_000;
  private readonly fallbackMirroredIds: string[] = [];
  private readonly fallbackMirroredSet = new Set<string>();

  constructor(options?: { url?: string; key?: string; indexName?: string }) {
    this.url = options?.url ?? process.env.MEILISEARCH_URL ?? '';
    this.key = options?.key ?? meilisearchApiKey();
    this.indexName = options?.indexName ?? process.env.MEILISEARCH_INDEX ?? 'listings';
    void this.initClient();
  }

  private warnedDegraded = false;

  private warnDegradedOnce(reason: string, error?: unknown): void {
    if (this.warnedDegraded) {
      return;
    }
    this.warnedDegraded = true;
    logger.warn(
      { url: this.url, index: this.indexName, reason, error },
      'search.backend.degraded — Meilisearch unavailable, serving process-local index',
    );
  }

  private async initClient(): Promise<void> {
    if (!this.url) {
      return;
    }
    try {
      // Dynamic import so the dependency is optional at runtime.
      const mod = (await import('meilisearch' as string).catch(() => null)) as
        | {
            // <0.35 exported `MeiliSearch`; >=0.35 renamed it `Meilisearch`.
            MeiliSearch?: new (config: { host: string; apiKey?: string }) => unknown;
            Meilisearch?: new (config: { host: string; apiKey?: string }) => unknown;
          }
        | null;
      const Client = mod?.MeiliSearch ?? mod?.Meilisearch;
      if (!Client) {
        this.warnDegradedOnce('sdk_unavailable');
        return;
      }
      this.client = new Client({ host: this.url, apiKey: this.key });
      this.backendReachable = true;
    } catch (error) {
      this.client = null;
      this.backendReachable = false;
      this.warnDegradedOnce('client_init_failed', error);
    }
  }

  /**
   * Record a real-backend failure: mark the backend unreachable and drop the
   * client so subsequent calls take the fallback fast-path and
   * `retrievalInfo()` reports `in_memory` + `degraded` rather than
   * 'meilisearch'. The call then falls through to the in-memory index so
   * reads keep serving during an outage — the degraded state is surfaced via
   * `retrievalInfo()`, `serveMode` and `/search/health`, not hidden.
   */
  private markBackendDown(): void {
    this.client = null;
    this.backendReachable = false;
  }

  private async ensureClient(): Promise<{ index: { addDocuments: (docs: unknown[]) => Promise<unknown>; deleteDocument: (id: string) => Promise<unknown>; search: (q: string, opts?: unknown) => Promise<unknown> } } | null> {
    if (this.client === null) {
      await this.initClient();
    }
    if (!this.client) {
      return null;
    }
    const client = this.client as { index: (name: string) => unknown };
    return { index: client.index(this.indexName) as never };
  }

  /**
   * Mirror a write into the bounded process-local fallback. Runs on BOTH
   * the success and failure paths: on success it keeps the fallback corpus
   * coherent with the shared index (a later outage then serves real data);
   * on failure it is the original degrade write. Best-effort — a mirror
   * failure must never fail the caller's write path.
   */
  private async mirrorIndexToFallback(listing: ListingDocument): Promise<void> {
    try {
      await this.fallback.index(listing);
      if (!this.fallbackMirroredSet.has(listing.id)) {
        this.fallbackMirroredSet.add(listing.id);
        this.fallbackMirroredIds.push(listing.id);
      }
      while (
        this.fallbackMirroredIds.length > MeilisearchSearchAdapter.FALLBACK_MIRROR_CAP
      ) {
        const evictId = this.fallbackMirroredIds.shift()!;
        this.fallbackMirroredSet.delete(evictId);
        await this.fallback.remove(evictId);
      }
    } catch (error) {
      logger.warn(
        { err: error, listingId: listing.id },
        'search.fallback.mirror_failed — process-local fallback could not mirror an index write',
      );
    }
  }

  private async mirrorRemoveToFallback(id: string): Promise<void> {
    try {
      await this.fallback.remove(id);
      if (this.fallbackMirroredSet.delete(id)) {
        const position = this.fallbackMirroredIds.indexOf(id);
        if (position !== -1) {
          this.fallbackMirroredIds.splice(position, 1);
        }
      }
    } catch (error) {
      logger.warn(
        { err: error, listingId: id },
        'search.fallback.mirror_failed — process-local fallback could not mirror a delete',
      );
    }
  }

  async index(listing: ListingDocument): Promise<SearchIndexWriteResult> {
    const handle = await this.ensureClient();
    if (!handle) {
      await this.mirrorIndexToFallback(listing);
      return { outcome: 'local' };
    }
    try {
      const task = await handle.index.addDocuments([listing]);
      this.backendReachable = true;
      // Successful remote write: keep the fallback coherent so an outage
      // later in the process lifetime still serves this document.
      await this.mirrorIndexToFallback(listing);
      // addDocuments resolves at TASK SUBMISSION — the document is not yet
      // searchable. Propagate the taskUid so callers can confirm completion
      // and measure true visibility lag instead of submission lag.
      return { outcome: 'remote', taskUid: writeTaskUid(task) };
    } catch {
      this.markBackendDown();
      await this.mirrorIndexToFallback(listing);
      return { outcome: 'local' };
    }
  }

  async remove(id: string): Promise<SearchIndexWriteResult> {
    const handle = await this.ensureClient();
    if (!handle) {
      await this.mirrorRemoveToFallback(id);
      return { outcome: 'local' };
    }
    try {
      const task = await handle.index.deleteDocument(id);
      this.backendReachable = true;
      await this.mirrorRemoveToFallback(id);
      return { outcome: 'remote', taskUid: writeTaskUid(task) };
    } catch {
      this.markBackendDown();
      await this.mirrorRemoveToFallback(id);
      return { outcome: 'local' };
    }
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    const handle = await this.ensureClient();
    if (!handle) {
      return this.fallback.search(query);
    }

    const filterExpressions: string[] = [];
    const f = query.filters;
    // Filter values are caller-supplied free text (route params, and the
    // conversational-search keyword parser). Meilisearch filter syntax has
    // no verified in-literal escape, so a `"` or `\` in a value could
    // terminate the literal and inject arbitrary filter expressions — or
    // at best break the query, which markBackendDown() would read as a
    // backend outage and degrade EVERY search to the process-local index.
    // Stripping the syntax-breaking characters keeps the expression
    // well-formed for any input; a category that is entirely quotes then
    // matches nothing, which is the truthful outcome.
    if (f?.category) filterExpressions.push(`category = "${sanitizeFilterLiteral(f.category)}"`);
    if (f?.condition) filterExpressions.push(`condition = "${sanitizeFilterLiteral(f.condition)}"`);
    if (f?.size) filterExpressions.push(`sizes = "${sanitizeFilterLiteral(f.size)}"`);
    if (f?.minPrice !== undefined) filterExpressions.push(`price >= ${f.minPrice}`);
    if (f?.maxPrice !== undefined) filterExpressions.push(`price <= ${f.maxPrice}`);
    // Seller opt-out column (migration 378) — indexed as a filterable attr
    // by searchSync's configureSearchIndex.
    if (f?.acceptsOffers === true) filterExpressions.push('acceptsOffers = true');

    let response: { hits?: Array<Record<string, unknown> & { _rankingScore?: number }> };
    try {
      response = (await handle.index.search(query.query, {
        filter: filterExpressions.length > 0 ? filterExpressions.join(' AND ') : undefined,
        limit: query.limit ?? 24,
        offset: query.offset ?? 0,
      })) as typeof response;
      this.backendReachable = true;
    } catch (error) {
      this.markBackendDown();
      this.warnDegradedOnce('search_request_failed', error);
      return this.fallback.search(query);
    }

    return (response.hits ?? []).map((hit) => ({
      id: String(hit.id),
      score: typeof hit._rankingScore === 'number' ? hit._rankingScore : 1,
      document: hit as unknown as ListingDocument,
    }));
  }

  /**
   * Term-shaped autocomplete suggestions — Meilisearch has no native
   * term-suggest, so the adapter derives terms from the index the same way
   * the in-memory engine does (searchIndex.ts autocomplete): highlighted
   * keyword terms plus the brand/category attribute values of the hits that
   * matched on them.
   *
   * It never returns `hit.title`: a full listing title is not a suggestion
   * (eBay's search-landing evidence: keyword/entity subtypes only, never
   * listing titles), and titles are per-listing noise in a typeahead — the
   * same query must not suggest a different title every time the index
   * reorders. The route corroborates every term against active listings
   * before serving, so a term is only suggested while real inventory backs
   * it.
   */
  async autocomplete(prefix: string, limit: number = 8): Promise<AutocompleteEntry[]> {
    const handle = await this.ensureClient();
    if (!handle) {
      return this.fallback.autocomplete(prefix, limit);
    }
    let response: {
      hits?: Array<{
        brand?: string;
        category?: string;
        _formatted?: Record<string, unknown>;
      }>;
    };
    try {
      response = (await handle.index.search(prefix, {
        // Over-fetch: terms dedupe across hits, so a page of hits yields
        // fewer distinct suggestions than hits fetched.
        limit: Math.min(Math.max(limit * 3, 20), 60),
        attributesToRetrieve: ['brand', 'category'],
        attributesToHighlight: ['title', 'brand', 'description', 'category', 'condition'],
        highlightPreTag: HIGHLIGHT_PRE_TAG,
        highlightPostTag: HIGHLIGHT_POST_TAG,
      })) as typeof response;
      this.backendReachable = true;
    } catch {
      this.markBackendDown();
      return this.fallback.autocomplete(prefix, limit);
    }

    // Brand/category terms first — the attribute VALUE is the term when
    // that attribute matched ('Nike' for query 'nik'), carrying the same
    // fixed boosts the in-memory engine uses so both backends rank alike.
    const terms = new Map<string, AutocompleteEntry>();
    const addTerm = (text: string, type: AutocompleteEntry['type'], score: number): void => {
      const key = text.toLowerCase();
      const existing = terms.get(key);
      if (!existing || existing.score < score) {
        terms.set(key, { text, type, score });
      }
    };

    const highlightOf = (value: unknown): string =>
      typeof value === 'string' ? value : Array.isArray(value) ? value.join(' ') : '';

    for (const hit of response.hits ?? []) {
      const formatted = hit._formatted;
      if (!formatted) continue;
      if (hit.brand && highlightOf(formatted.brand).includes(HIGHLIGHT_PRE_TAG)) {
        addTerm(hit.brand.trim(), 'brand', 10);
      }
      if (hit.category && highlightOf(formatted.category).includes(HIGHLIGHT_PRE_TAG)) {
        addTerm(hit.category.trim(), 'category', 8);
      }
    }
    // Keyword terms: the words Meilisearch actually matched, extracted from
    // the highlight markup. Scored by how many fetched hits carry the term
    // — the document-frequency analogue of the in-memory engine's df score.
    const keywordHits = new Map<string, number>();
    for (const hit of response.hits ?? []) {
      const formatted = hit._formatted;
      if (!formatted) continue;
      const seenInHit = new Set<string>();
      for (const value of Object.values(formatted)) {
        for (const match of highlightOf(value).matchAll(HIGHLIGHT_MATCH)) {
          const term = (match[1] ?? '').trim().toLowerCase();
          if (term.length < 2 || seenInHit.has(term)) continue;
          seenInHit.add(term);
          keywordHits.set(term, (keywordHits.get(term) ?? 0) + 1);
        }
      }
    }
    for (const [term, hits] of keywordHits) {
      // A brand/category term already owns this text — its typed entry wins.
      if (terms.has(term)) continue;
      addTerm(term, 'query', hits);
    }

    // Sort by score descending, then alphabetically — the in-memory
    // engine's ordering, so a degraded fallback serves the same shape.
    return Array.from(terms.values())
      .sort((a, b) => b.score - a.score || a.text.localeCompare(b.text))
      .slice(0, limit);
  }

  async health(): Promise<boolean> {
    const handle = await this.ensureClient();
    if (!handle) {
      // The configured backend is down or the SDK is absent — report the
      // real state, not the fallback's. Serving continues via the in-memory
      // index, but health must say the shared backend is unavailable.
      return false;
    }
    try {
      // A lightweight search with zero results confirms connectivity.
      await handle.index.search('', { limit: 0 });
      this.backendReachable = true;
      return true;
    } catch {
      this.markBackendDown();
      return false;
    }
  }

  retrievalInfo(): RetrievalInfo {
    const actuallyMeili = this.client !== null && this.backendReachable;
    return {
      backend: actuallyMeili ? 'meilisearch' : 'in_memory',
      embedderConfigured: false,
      degraded: !actuallyMeili,
      searchEngineVersion: actuallyMeili ? 'meilisearch-0.60' : 'in-memory-v1',
    };
  }
}

// ── Elasticsearch Adapter (future) ───────────────────────────────────────────

/**
 * Placeholder Elasticsearch adapter. The interface is stable; the
 * implementation will be added when Elasticsearch is adopted. Until then
 * every operation silently delegates to the in-memory adapter.
 *
 * `retrievalInfo()` exposes `backend: 'elasticsearch_placeholder'` so search
 * routes can disclose that requests are NOT served by Elasticsearch — they
 * are served by the in-memory index. This prevents the API from implying an
 * Elasticsearch backend that is not actually in use.
 */
export class ElasticsearchSearchAdapter implements SearchAdapter {
  private fallback = new InMemorySearchAdapter();

  async index(listing: ListingDocument): Promise<SearchIndexWriteResult> {
    return this.fallback.index(listing);
  }

  async remove(id: string): Promise<SearchIndexWriteResult> {
    return this.fallback.remove(id);
  }

  async search(query: SearchQuery): Promise<SearchResult[]> {
    return this.fallback.search(query);
  }

  async autocomplete(prefix: string, limit?: number): Promise<AutocompleteEntry[]> {
    return this.fallback.autocomplete(prefix, limit);
  }

  async health(): Promise<boolean> {
    return this.fallback.health();
  }

  retrievalInfo(): RetrievalInfo {
    // Honest marker: this is a placeholder that behaves as in-memory search,
    // not a real Elasticsearch backend. No vector embedder is configured.
    return {
      backend: 'elasticsearch_placeholder',
      embedderConfigured: false,
      searchEngineVersion: 'in-memory-v1 (elasticsearch placeholder)',
    };
  }
}

// ── Process-local fallback priming ───────────────────────────────────────────

/**
 * Write a listing into the shared process-local index directly, bypassing
 * the configured backend. Used by the startup warm path to prime the
 * Meilisearch adapter's degraded-mode fallback while the shared backend is
 * healthy — an outage later in the process lifetime then serves a coherent
 * corpus instead of only post-boot writes. Never throws: this is a
 * best-effort safety net, not the serving path.
 */
export async function indexIntoLocalFallback(listing: ListingDocument): Promise<void> {
  try {
    searchIndex.addListing(toIndexedListing(listing));
  } catch (error) {
    logger.warn(
      { err: error, listingId: listing.id },
      'search.fallback.prime_failed — process-local fallback could not index a warmup row',
    );
  }
}

// ── Factory ──────────────────────────────────────────────────────────────────

/**
 * Create the appropriate SearchAdapter based on environment configuration.
 *
 *   MEILISEARCH_URL set  → MeilisearchSearchAdapter
 *   ELASTICSEARCH_URL set → ElasticsearchSearchAdapter (future)
 *   otherwise            → InMemorySearchAdapter
 *
 * The selected adapter is cached as a process-wide singleton so the
 * index state persists across requests.
 */
let cachedAdapter: SearchAdapter | null = null;

export function createSearchAdapter(): SearchAdapter {
  if (cachedAdapter) {
    return cachedAdapter;
  }

  const meiliUrl = process.env.MEILISEARCH_URL;
  const esUrl = process.env.ELASTICSEARCH_URL;
  const isProduction = process.env.NODE_ENV === 'production';
  const inMemoryAllowed = process.env.SEARCH_ALLOW_IN_MEMORY === 'true';

  if (meiliUrl) {
    cachedAdapter = new MeilisearchSearchAdapter({ url: meiliUrl });
    logger.info({ backend: 'meilisearch', url: meiliUrl }, 'Search backend selected');
  } else if (isProduction && !inMemoryAllowed) {
    // Production must not silently serve the process-local index: results
    // diverge across replicas and resets wipe the index. Fail loudly —
    // deployments that intentionally run a single instance opt in via
    // SEARCH_ALLOW_IN_MEMORY=true. The Elasticsearch adapter is a
    // placeholder that serves in-memory, so ELASTICSEARCH_URL does not
    // satisfy this gate either.
    throw new Error(
      esUrl
        ? 'Search backend misconfigured: ELASTICSEARCH_URL is set but the Elasticsearch adapter is a placeholder that serves the in-memory index. Configure MEILISEARCH_URL or set SEARCH_ALLOW_IN_MEMORY=true to opt into the process-local index.'
        : 'Search backend misconfigured: production requires MEILISEARCH_URL for a shared, durable index. Set SEARCH_ALLOW_IN_MEMORY=true only to opt into the process-local index for single-instance deployments.',
    );
  } else if (esUrl) {
    cachedAdapter = new ElasticsearchSearchAdapter();
    logger.info(
      { backend: 'elasticsearch_placeholder' },
      'Search backend selected (placeholder — serving in-memory index)',
    );
  } else {
    cachedAdapter = new InMemorySearchAdapter();
    logger.info({ backend: 'in_memory' }, 'Search backend selected');
  }

  return cachedAdapter;
}

/** Reset the cached adapter (useful for tests). */
export function resetSearchAdapterCache(): void {
  cachedAdapter = null;
}
