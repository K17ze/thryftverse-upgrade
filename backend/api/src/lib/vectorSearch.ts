import {
  createSearchAdapter,
  sanitizeFilterLiteral,
  type SearchResult,
} from './searchAdapter.js';
import { meilisearchApiKey } from './meilisearchConfig.js';
import { logger } from './logger.js';
import type { RetrievalMeta, RetrievalFallbackReason } from './retrievalMeta.js';

export interface SemanticSearchOptions {
  limit?: number;
  filters?: Record<string, unknown>;
}

/**
 * Result of a semantic search attempt. `retrievalMeta` discloses which
 * method actually produced the results and whether a higher-capability
 * method was attempted but fell back — so callers never imply semantic
 * search was used when it was not.
 */
export interface SemanticSearchResult {
  results: SearchResult[];
  retrievalMeta: RetrievalMeta;
}

interface MeiliSearchClient {
  index(name: string): MeiliIndex;
}

interface MeiliIndex {
  search(
    q: string,
    opts?: Record<string, unknown>,
  ): Promise<{
    hits?: Array<Record<string, unknown> & { _rankingScore?: number }>;
  }>;
}

interface MeiliModule {
  // meilisearch <0.35 exported `MeiliSearch`; >=0.35 renamed it `Meilisearch`.
  // Accept either so the client is found on whichever version resolves.
  MeiliSearch?: new (config: { host: string; apiKey?: string }) => MeiliSearchClient;
  Meilisearch?: new (config: { host: string; apiKey?: string }) => MeiliSearchClient;
}

let cachedMeiliClient: MeiliSearchClient | null | undefined;

// ── Embedder readiness cache ─────────────────────────────────────────────────
// The settings endpoint is hit at most once per READINESS_CACHE_TTL ms to avoid
// adding a round-trip to every search request.
const READINESS_CACHE_TTL_MS = 60_000;
// The readiness probe runs inside search requests — bound the settings
// fetch so a hung Meilisearch degrades to `settings_fetch_failed` instead
// of stalling the query path.
const EMBEDDER_SETTINGS_TIMEOUT_MS = 5_000;
let readinessCache: {
  result: { ready: boolean; embedderNames: string[]; reason?: string };
  expiresAt: number;
} | null = null;

async function getMeiliClient(): Promise<MeiliSearchClient | null> {
  if (cachedMeiliClient !== undefined) {
    return cachedMeiliClient;
  }

  const url = process.env.MEILISEARCH_URL;
  if (!url) {
    cachedMeiliClient = null;
    return null;
  }

  try {
    const mod = (await import('meilisearch').catch(() => null)) as MeiliModule | null;
    const Client = mod?.MeiliSearch ?? mod?.Meilisearch;
    if (!Client) {
      cachedMeiliClient = null;
      return null;
    }
    cachedMeiliClient = new Client({
      host: url,
      apiKey: meilisearchApiKey(),
    });
    return cachedMeiliClient;
  } catch {
    cachedMeiliClient = null;
    return null;
  }
}

/**
 * Check whether the Meilisearch index has a configured embedder. Returns
 * true only when the embedders settings endpoint returns a non-empty
 * object with at least one embedder. The result is cached for
 * READINESS_CACHE_TTL_MS so the settings endpoint is not hit on every
 * search request.
 */
export async function checkEmbedderReadiness(): Promise<{
  ready: boolean;
  embedderNames: string[];
  reason?: string;
}> {
  if (readinessCache && Date.now() < readinessCache.expiresAt) {
    return readinessCache.result;
  }

  const client = await getMeiliClient();
  if (!client) {
    const result = { ready: false, embedderNames: [] as string[], reason: 'meilisearch_not_configured' as const };
    readinessCache = { result, expiresAt: Date.now() + READINESS_CACHE_TTL_MS };
    return result;
  }

  try {
    const indexName = process.env.MEILISEARCH_INDEX ?? 'listings';
    const response = await fetch(
      `${process.env.MEILISEARCH_URL}/indexes/${indexName}/settings/embedders`,
      {
        headers: { Authorization: `Bearer ${meilisearchApiKey() ?? ''}` },
        signal: AbortSignal.timeout(EMBEDDER_SETTINGS_TIMEOUT_MS),
      },
    );
    if (!response.ok) {
      const result = { ready: false, embedderNames: [] as string[], reason: `settings_endpoint_${response.status}` as const };
      readinessCache = { result, expiresAt: Date.now() + READINESS_CACHE_TTL_MS };
      return result;
    }
    const embedders = (await response.json()) as Record<string, unknown>;
    const names = Object.keys(embedders);
    if (names.length === 0) {
      const result = { ready: false, embedderNames: [] as string[], reason: 'no_embedders_configured' as const };
      readinessCache = { result, expiresAt: Date.now() + READINESS_CACHE_TTL_MS };
      return result;
    }
    const result = { ready: true, embedderNames: names };
    readinessCache = { result, expiresAt: Date.now() + READINESS_CACHE_TTL_MS };
    return result;
  } catch {
    const result = { ready: false, embedderNames: [] as string[], reason: 'settings_fetch_failed' as const };
    readinessCache = { result, expiresAt: Date.now() + READINESS_CACHE_TTL_MS };
    return result;
  }
}

/**
 * Invalidate the cached readiness result so the next call re-checks the
 * settings endpoint. Useful after embedder configuration is applied.
 */
export function invalidateEmbedderReadinessCache(): void {
  readinessCache = null;
}

function buildMeiliFilter(filters: Record<string, unknown>): string | undefined {
  const expressions: string[] = [];
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null) {
      continue;
    }
    // Same filter-literal safety rule as lib/searchAdapter.ts: filter keys
    // and string values are caller-supplied (the /search/semantic body is a
    // free record), and Meilisearch filter syntax has no verified in-literal
    // escape — the old `\"` substitution assumed one. Keys must be plain
    // identifiers (anything else would be an unknown-filterable-attribute
    // error from the engine anyway, so skipping it changes nothing that
    // worked); string values lose the characters that could terminate or
    // escape the literal.
    if (!/^[A-Za-z0-9_]+$/.test(key)) {
      continue;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) continue;
      expressions.push(`${key} = ${value}`);
    } else if (typeof value === 'string') {
      expressions.push(`${key} = "${sanitizeFilterLiteral(value)}"`);
    }
  }
  return expressions.length > 0 ? expressions.join(' AND ') : undefined;
}

/**
 * Perform a semantic search. Uses Meilisearch hybrid search when the
 * SDK and a configured embedder are available, otherwise degrades to the
 * regular text SearchAdapter. Never throws — on any error it falls back
 * to a plain text search so the caller always receives results.
 *
 * The returned `retrievalMeta` is honest about what happened:
 *   - hybrid search succeeded            → method 'hybrid', embedderConfigured true
 *   - no Meilisearch URL / SDK           → method 'lexical', fallbackReason 'embedder_unconfigured'
 *   - embedder not ready (probed)        → method 'lexical', fallbackReason 'embedder_unconfigured'
 *   - hybrid call failed (missing embed) → method 'lexical', fallbackReason 'embedder_unconfigured'
 *   - hybrid call failed (other error)   → method 'lexical', fallbackReason 'hybrid_search_failed'
 *   - text fallback also failed          → method 'lexical', fallbackReason 'hybrid_search_failed', empty results
 *
 * A warning is logged on every fallback so operators can detect an
 * unconfigured embedder instead of relying on silent degradation.
 */
export async function semanticSearch(
  query: string,
  options: SemanticSearchOptions,
): Promise<SemanticSearchResult> {
  const limit = options.limit ?? 24;
  const adapter = createSearchAdapter();
  const adapterInfo = adapter.retrievalInfo();

  const client = await getMeiliClient();
  if (client) {
    const readiness = await checkEmbedderReadiness();
    if (!readiness.ready) {
      logger.warn(
        { reason: readiness.reason },
        'semanticSearch: embedder not ready, skipping hybrid attempt',
      );
      const fallbackResults = await textFallback(adapter, query, options, limit);
      return {
        results: fallbackResults,
        retrievalMeta: {
          method: 'lexical',
          fallbackReason: 'embedder_unconfigured',
          embedderConfigured: false,
          searchEngineVersion: adapterInfo.searchEngineVersion,
        },
      };
    }

    try {
      const indexName = process.env.MEILISEARCH_INDEX ?? 'listings';
      const index = client.index(indexName);
      const searchOpts: Record<string, unknown> = {
        limit,
        hybrid: { embedder: 'default', semanticRatio: 0.5 },
      };
      // Public-serving predicate: the index can carry non-public statuses
      // (single-listing sync indexes draft/paused documents), so the
      // hybrid query is always constrained to the active corpus — the
      // same predicate the full sync and the route-level re-check apply.
      // `status` is a configured filterable attribute; it is applied last
      // so a caller-supplied filter can never widen past it.
      const filter = buildMeiliFilter({ ...(options.filters ?? {}), status: 'active' });
      if (filter) {
        searchOpts.filter = filter;
      }

      const response = await index.search(query, searchOpts);
      const results = (response.hits ?? []).map((hit) => ({
        id: String(hit.id),
        score: typeof hit._rankingScore === 'number' ? hit._rankingScore : 1,
        document: hit as unknown as SearchResult['document'],
      }));
      // The hybrid call succeeded, so a configured embedder is proven.
      return {
        results,
        retrievalMeta: {
          method: 'hybrid',
          embedderConfigured: true,
          searchEngineVersion: adapterInfo.searchEngineVersion,
        },
      };
    } catch (error) {
      const reason = classifyHybridError(error);
      logger.warn(
        { err: error, fallbackReason: reason },
        'semanticSearch: hybrid search unavailable, falling back to text search',
      );
      const fallbackResults = await textFallback(adapter, query, options, limit);
      return {
        results: fallbackResults,
        retrievalMeta: {
          method: 'lexical',
          fallbackReason: reason,
          embedderConfigured: false,
          searchEngineVersion: adapterInfo.searchEngineVersion,
        },
      };
    }
  }

  // No Meilisearch client at all — the embedder is unconfigured.
  logger.warn(
    { meilisearchUrl: process.env.MEILISEARCH_URL ?? null },
    'semanticSearch: Meilisearch embedder unconfigured, falling back to text search',
  );
  const fallbackResults = await textFallback(adapter, query, options, limit);
  return {
    results: fallbackResults,
    retrievalMeta: {
      method: 'lexical',
      fallbackReason: 'embedder_unconfigured',
      embedderConfigured: false,
      searchEngineVersion: adapterInfo.searchEngineVersion,
    },
  };
}

/**
 * Inspect a hybrid-search error and decide whether the embedder was the
 * cause (e.g. Meilisearch rejects an unknown embedder name) or some other
 * failure. This keeps the fallbackReason honest without over-claiming.
 *
 * Meilisearch errors are structured objects with `code`, `message`, and
 * `type` fields. We check the structured `code` first (the authoritative
 * signal), then fall back to precise message inspection. We deliberately
 * do NOT treat a bare mention of the word "embedder" as proof the embedder
 * is unconfigured — an error like "embedder response timeout" is a
 * transient runtime failure, not a configuration problem, and must not be
 * misclassified (the previous implementation made that mistake).
 */
export function classifyHybridError(error: unknown): RetrievalFallbackReason {
  if (typeof error === 'object' && error !== null) {
    const code = String((error as { code?: unknown }).code ?? '').toLowerCase();
    // Meilisearch raises these codes when the requested embedder is not
    // configured on the index (unknown name) or hybrid search references a
    // missing embedder.
    if (
      code === 'invalid_search_embedder' ||
      code === 'embedder_not_found' ||
      code === 'search_embedder_not_found'
    ) {
      return 'embedder_unconfigured';
    }

    const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
    // Only match messages that explicitly tie the embedder to a
    // missing/unconfigured/not-found condition. A bare "embedder" token
    // (e.g. "embedder response timeout") must NOT match.
    if (
      /embedder[^a-z].*(not found|not configured|unconfigured|does not exist|is missing)/.test(message) ||
      /(not found|not configured|unconfigured|does not exist|is missing).*embedder/.test(message)
    ) {
      return 'embedder_unconfigured';
    }
  }

  return 'hybrid_search_failed';
}

/**
 * Run the text-search fallback through the SearchAdapter. Returns an empty
 * array (rather than throwing) if the fallback itself fails, so the caller
 * always receives a well-formed result.
 */
async function textFallback(
  adapter: ReturnType<typeof createSearchAdapter>,
  query: string,
  options: SemanticSearchOptions,
  limit: number,
): Promise<SearchResult[]> {
  try {
    return await adapter.search({
      query,
      filters: options.filters as never,
      limit,
    });
  } catch (error) {
    logger.error(
      { err: error },
      'semanticSearch: text search fallback failed',
    );
    return [];
  }
}
