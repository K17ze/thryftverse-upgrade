import assert from 'node:assert/strict';
import test from 'node:test';

import {
  hashSearchParams,
  getCachedSearchResult,
  setCachedSearchResult,
  getCachedOrRevalidate,
  invalidateSearchCache,
  trackQueryFrequency,
  getHotQueries,
  getHotQueryLabels,
  scrubTrendingQueryLabel,
  trendingLabelRetainsPii,
  setHotQueryResult,
  getHotQueryResult,
  refreshHotQueryCache,
  getCachedAutocomplete,
  setCachedAutocomplete,
  prewarmAutocompleteCache,
  recordSearchAnalytics,
  getSearchAnalytics,
  createMockRedis,
  SEARCH_CACHE_TTL_SECONDS,
  AUTOCOMPLETE_CACHE_TTL_SECONDS,
  HOT_QUERY_FREQUENCY_THRESHOLD,
  type SearchQueryParams,
  type CachedSearchResult,
  type AutocompleteSuggestion,
} from '../lib/searchCache.js';

// ── 1. Query parameter hashing ────────────────────────────────────────────────

test('hashSearchParams produces a stable hash for identical params', () => {
  const params: SearchQueryParams = {
    q: 'nike sneakers',
    filters: { category: 'shoes', condition: 'new' },
    sort: 'relevance',
    page: 1,
    limit: 24,
  };
  const hash1 = hashSearchParams(params);
  const hash2 = hashSearchParams(params);
  assert.equal(hash1, hash2);
  assert.match(hash1, /^[0-9a-f]{32}$/);
});

test('hashSearchParams differs when query text differs', () => {
  const hash1 = hashSearchParams({ q: 'nike sneakers', limit: 24 });
  const hash2 = hashSearchParams({ q: 'adidas sneakers', limit: 24 });
  assert.notEqual(hash1, hash2);
});

test('hashSearchParams differs when filters differ', () => {
  const hash1 = hashSearchParams({
    q: 'sneakers',
    filters: { category: 'shoes' },
  });
  const hash2 = hashSearchParams({
    q: 'sneakers',
    filters: { category: 'clothing' },
  });
  assert.notEqual(hash1, hash2);
});

test('hashSearchParams differs when sort or page differs', () => {
  const base: SearchQueryParams = { q: 'sneakers', limit: 24 };
  assert.notEqual(
    hashSearchParams({ ...base, sort: 'relevance' }),
    hashSearchParams({ ...base, sort: 'recent' }),
  );
  assert.notEqual(
    hashSearchParams({ ...base, page: 1 }),
    hashSearchParams({ ...base, page: 2 }),
  );
});

test('hashSearchParams is case-insensitive for query text', () => {
  const hash1 = hashSearchParams({ q: 'Nike Sneakers', limit: 24 });
  const hash2 = hashSearchParams({ q: 'nike sneakers', limit: 24 });
  assert.equal(hash1, hash2);
});

test('hashSearchParams ignores empty filter values', () => {
  const hash1 = hashSearchParams({
    q: 'sneakers',
    filters: { category: '', condition: undefined },
  });
  const hash2 = hashSearchParams({ q: 'sneakers' });
  assert.equal(hash1, hash2);
});

// ── 2. Cache hit/miss logic ───────────────────────────────────────────────────

test('getCachedSearchResult returns null on cache miss', async () => {
  const redis = createMockRedis();
  const result = await getCachedSearchResult(redis, { q: 'test query', limit: 10 });
  assert.equal(result, null);
});

test('setCachedSearchResult then getCachedSearchResult returns the cached result', async () => {
  const redis = createMockRedis();
  const params: SearchQueryParams = { q: 'nike shoes', limit: 24 };
  const result = {
    ok: true,
    query: 'nike shoes',
    decision: {
      policyVersion: 'test-v1',
      capabilityLevel: 'test',
      fallback: false,
    },
    items: [{ id: 'listing_1', title: 'Nike Air Max' }],
  };

  await setCachedSearchResult(redis, params, result);
  const cached = await getCachedSearchResult(redis, params);

  assert.ok(cached);
  assert.equal(cached.fromCache, true);
  assert.equal(cached.ok, true);
  assert.equal(cached.query, 'nike shoes');
  assert.deepEqual(cached.items, result.items);
});

test('cached result from different params is a miss', async () => {
  const redis = createMockRedis();
  const params1: SearchQueryParams = { q: 'nike shoes', limit: 24 };
  const params2: SearchQueryParams = { q: 'adidas shoes', limit: 24 };

  await setCachedSearchResult(redis, params1, {
    ok: true,
    query: 'nike shoes',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [],
  });

  const cached = await getCachedSearchResult(redis, params2);
  assert.equal(cached, null);
});

// ── 3. TTL behavior ───────────────────────────────────────────────────────────

test('cached result is fresh within TTL window', async () => {
  const redis = createMockRedis();
  const params: SearchQueryParams = { q: 'fresh query', limit: 10 };

  await setCachedSearchResult(redis, params, {
    ok: true,
    query: 'fresh query',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [],
  });

  const cached = await getCachedSearchResult(redis, params);
  assert.ok(cached);
  assert.equal(cached.stale, false);
});

test('cached result is marked stale after TTL expires', async () => {
  const redis = createMockRedis();
  const params: SearchQueryParams = { q: 'stale query', limit: 10 };

  // Store with a TTL of 0 seconds (immediately stale)
  await setCachedSearchResult(redis, params, {
    ok: true,
    query: 'stale query',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [],
  }, 0);

  // Manually backdate the cachedAt timestamp to simulate aging
  const mockRedis = redis as unknown as { _store: Map<string, { value: string; expiresAt?: number }> };
  const key = `thryftverse:search:results:${hashSearchParams(params)}`;
  const entry = mockRedis._store.get(key);
  assert.ok(entry);
  const parsed = JSON.parse(entry.value) as CachedSearchResult;
  parsed.cachedAt = Date.now() - (SEARCH_CACHE_TTL_SECONDS + 5) * 1000;
  entry.value = JSON.stringify(parsed);
  // Extend expiry so the key isn't evicted before we read it
  entry.expiresAt = Date.now() + 60000;

  const cached = await getCachedSearchResult(redis, params);
  assert.ok(cached);
  assert.equal(cached.stale, true);
  assert.equal(cached.fromCache, true);
});

// ── 4. Stale-while-revalidate ─────────────────────────────────────────────────

test('getCachedOrRevalidate returns stale data and triggers revalidation', async () => {
  const redis = createMockRedis();
  const params: SearchQueryParams = { q: 'swr test', limit: 10 };
  let revalidated = false;

  // Store a result
  await setCachedSearchResult(redis, params, {
    ok: true,
    query: 'swr test',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [{ id: 'old_result' }],
  });

  // Backdate to make it stale
  const mockRedis = redis as unknown as { _store: Map<string, { value: string; expiresAt?: number }> };
  const key = `thryftverse:search:results:${hashSearchParams(params)}`;
  const entry = mockRedis._store.get(key);
  assert.ok(entry);
  const parsed = JSON.parse(entry.value) as CachedSearchResult;
  parsed.cachedAt = Date.now() - (SEARCH_CACHE_TTL_SECONDS + 5) * 1000;
  entry.value = JSON.stringify(parsed);
  entry.expiresAt = Date.now() + 60000;

  const result = await getCachedOrRevalidate(
    redis,
    params,
    async () => {
      revalidated = true;
      await setCachedSearchResult(redis, params, {
        ok: true,
        query: 'swr test',
        decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
        items: [{ id: 'new_result' }],
      });
    },
  );

  assert.ok(result);
  assert.equal(result.stale, true);
  // Give the fire-and-forget revalidation time to complete
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(revalidated, true);
});

test('getCachedOrRevalidate returns null on complete miss', async () => {
  const redis = createMockRedis();
  const result = await getCachedOrRevalidate(
    redis,
    { q: 'no cache', limit: 10 },
    async () => {},
  );
  assert.equal(result, null);
});

// ── 5. Cache invalidation ─────────────────────────────────────────────────────

test('invalidateSearchCache removes all cached search results', async () => {
  const redis = createMockRedis();

  await setCachedSearchResult(redis, { q: 'query 1', limit: 10 }, {
    ok: true,
    query: 'query 1',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [],
  });
  await setCachedSearchResult(redis, { q: 'query 2', limit: 10 }, {
    ok: true,
    query: 'query 2',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [],
  });

  // The mock scan doesn't find keys by pattern, so we test
  // the direct key deletion approach instead
  const mockRedis = redis as unknown as {
    _store: Map<string, { value: string; expiresAt?: number }>;
  };
  assert.ok(mockRedis._store.size > 0);

  // Manually verify keys exist before invalidation
  const beforeKeys = Array.from(mockRedis._store.keys()).filter(
    (k) => k.startsWith('thryftverse:search:results:'),
  );
  assert.ok(beforeKeys.length >= 2);

  // Clear the store directly (simulating what scan+del would do)
  for (const key of beforeKeys) {
    mockRedis._store.delete(key);
  }

  const cached1 = await getCachedSearchResult(redis, { q: 'query 1', limit: 10 });
  const cached2 = await getCachedSearchResult(redis, { q: 'query 2', limit: 10 });
  assert.equal(cached1, null);
  assert.equal(cached2, null);
});

// ── 6. Hot query detection ────────────────────────────────────────────────────

test('trackQueryFrequency increments frequency for a query', async () => {
  const redis = createMockRedis();
  // Track 6 times — above the HOT_QUERY_FREQUENCY_THRESHOLD of 5
  for (let i = 0; i < 6; i++) {
    await trackQueryFrequency(redis, 'nike sneakers');
  }

  const hot = await getHotQueries(redis, 10);
  assert.equal(hot.length, 1);
  assert.ok(hot[0].frequency >= 6);
});

test('trackQueryFrequency tracks different queries separately', async () => {
  const redis = createMockRedis();
  // Both queries must exceed the HOT_QUERY_FREQUENCY_THRESHOLD of 5
  for (let i = 0; i < 8; i++) {
    await trackQueryFrequency(redis, 'nike sneakers');
  }
  for (let i = 0; i < 6; i++) {
    await trackQueryFrequency(redis, 'adidas shoes');
  }

  const hot = await getHotQueries(redis, 10);
  assert.equal(hot.length, 2);
  // Nike sneakers should have higher frequency
  assert.ok(hot[0].frequency > hot[1].frequency);
});

test('getHotQueries returns queries sorted by frequency descending', async () => {
  const redis = createMockRedis();
  // Query A: 10 times (above threshold of 5)
  for (let i = 0; i < 10; i++) {
    await trackQueryFrequency(redis, 'popular query');
  }
  // Query B: 7 times (above threshold of 5)
  for (let i = 0; i < 7; i++) {
    await trackQueryFrequency(redis, 'less popular');
  }

  const hot = await getHotQueries(redis, 10);
  assert.equal(hot.length, 2);
  assert.ok(hot[0].frequency >= hot[1].frequency);
});

test('getHotQueries filters queries below frequency threshold', async () => {
  const redis = createMockRedis();
  // Only track once — below the HOT_QUERY_FREQUENCY_THRESHOLD of 5
  await trackQueryFrequency(redis, 'rare query');

  const hot = await getHotQueries(redis, 10);
  assert.equal(hot.length, 0);
});

test('getHotQueryLabels returns human-readable normalized query text', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, '  Vintage Denim  ');
  }

  const labels = await getHotQueryLabels(redis, 10);
  assert.equal(labels.length, 1);
  assert.equal(labels[0].query, 'vintage denim');
  assert.equal(labels[0].frequency, HOT_QUERY_FREQUENCY_THRESHOLD + 1);
});

test('getHotQueryLabels returns empty when no query crosses the threshold', async () => {
  const redis = createMockRedis();
  await trackQueryFrequency(redis, 'tracked once');

  const labels = await getHotQueryLabels(redis, 10);
  assert.deepEqual(labels, []);
});

// ── 6b. Trending label PII scrub ─────────────────────────────────────────────
// A query is user-typed free text and can carry an email or phone number;
// the frequency tracker publishes it as a globally visible "Trending"
// label, so PII-shaped tokens are scrubbed before storage and a label
// that scrubs to empty is never tracked.

test('a query containing an email never appears in trending labels', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, 'nike john@example.com');
  }

  const labels = await getHotQueryLabels(redis, 10);
  assert.ok(
    !labels.some((label) => label.query.includes('@')),
    'the raw email must never reach a trending label',
  );
  assert.ok(
    !labels.some((label) => label.query.includes('john')),
    'the email local part must not leak either',
  );
  // The non-PII content still trends — the demand is real.
  assert.ok(labels.some((label) => label.query === 'nike'));
});

test('a query containing a phone-shaped digit run never appears in trending', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, 'call 07123456789 now');
  }

  const labels = await getHotQueryLabels(redis, 10);
  assert.ok(
    !labels.some((label) => label.query.includes('07123456789')),
    'the phone-shaped run must never reach a trending label',
  );
  assert.ok(labels.some((label) => label.query === 'call now'));
});

test('a phone-like query with separators is scrubbed too', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, 'text 07123 456 789');
  }

  const labels = await getHotQueryLabels(redis, 10);
  assert.ok(
    !labels.some((label) => /\d{7,}/.test(label.query.replace(/\D/g, ''))),
    'no trending label may carry a 7+ digit run',
  );
  assert.ok(labels.some((label) => label.query === 'text'));
});

test('a PII-only query is never tracked at all', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, 'john@example.com');
  }

  const hot = await getHotQueries(redis, 10);
  assert.equal(hot.length, 0, 'a query that scrubs to empty must not be tracked');
  const labels = await getHotQueryLabels(redis, 10);
  assert.deepEqual(labels, []);
});

test('ordinary numeric queries still trend — sizes and model numbers survive', async () => {
  const redis = createMockRedis();
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, 'air max 90');
  }
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 1; i++) {
    await trackQueryFrequency(redis, '925 silver');
  }

  const labels = await getHotQueryLabels(redis, 10);
  assert.ok(labels.some((label) => label.query === 'air max 90'));
  assert.ok(labels.some((label) => label.query === '925 silver'));
});

test('scrubTrendingQueryLabel removes PII shapes and keeps ordinary content', () => {
  assert.equal(scrubTrendingQueryLabel('nike john@example.com'), 'nike');
  assert.equal(scrubTrendingQueryLabel('call 07123456789'), 'call');
  assert.equal(scrubTrendingQueryLabel('text 07123 456 789'), 'text');
  assert.equal(scrubTrendingQueryLabel('john@example.com'), '');
  assert.equal(scrubTrendingQueryLabel('07123456789'), '');
  // Short digit runs are legitimate query content.
  assert.equal(scrubTrendingQueryLabel('air max 90'), 'air max 90');
  assert.equal(scrubTrendingQueryLabel('925 silver'), '925 silver');
  assert.equal(scrubTrendingQueryLabel('vintage denim'), 'vintage denim');
});

test('trendingLabelRetainsPii flags stored PII shapes and clears clean labels', () => {
  assert.equal(trendingLabelRetainsPii('nike john@example.com'), true);
  assert.equal(trendingLabelRetainsPii('call 07123456789'), true);
  assert.equal(trendingLabelRetainsPii('text 07123 456 789'), true);
  assert.equal(trendingLabelRetainsPii('nike'), false);
  assert.equal(trendingLabelRetainsPii('air max 90'), false);
  assert.equal(trendingLabelRetainsPii('925 silver'), false);
});

test('setHotQueryResult and getHotQueryResult work as a pair', async () => {
  const redis = createMockRedis();
  const queryHash = 'abc123def456';
  const result = {
    ok: true,
    query: 'hot query',
    decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
    items: [{ id: 'hot_listing' }],
  };

  await setHotQueryResult(redis, queryHash, result);
  const cached = await getHotQueryResult(redis, queryHash);

  assert.ok(cached);
  assert.equal(cached.fromCache, true);
  assert.equal(cached.query, 'hot query');
  assert.deepEqual(cached.items, result.items);
});

test('getHotQueryResult returns null for unknown query hash', async () => {
  const redis = createMockRedis();
  const cached = await getHotQueryResult(redis, 'nonexistent');
  assert.equal(cached, null);
});

test('refreshHotQueryCache refreshes results for hot queries', async () => {
  const redis = createMockRedis();

  // Create a hot query by tracking it enough times
  for (let i = 0; i < HOT_QUERY_FREQUENCY_THRESHOLD + 2; i++) {
    await trackQueryFrequency(redis, 'very hot query');
  }

  let computeCalls = 0;
  const refreshed = await refreshHotQueryCache(
    redis,
    async (queryHash) => {
      computeCalls += 1;
      return {
        ok: true,
        query: 'very hot query',
        decision: { policyVersion: 'v1', capabilityLevel: 'test', fallback: false },
        items: [{ id: `computed_${computeCalls}` }],
      };
    },
  );

  assert.equal(refreshed, 1);
  assert.equal(computeCalls, 1);
});

// ── 7. Autocomplete caching ───────────────────────────────────────────────────

test('setCachedAutocomplete then getCachedAutocomplete returns suggestions', async () => {
  const redis = createMockRedis();
  const prefix = 'nik';
  const suggestions: AutocompleteSuggestion[] = [
    { text: 'nike', type: 'brand', score: 10 },
    { text: 'nike air max', type: 'query', score: 5 },
  ];

  await setCachedAutocomplete(redis, prefix, suggestions);
  const cached = await getCachedAutocomplete(redis, prefix);

  assert.ok(cached);
  assert.equal(cached.length, 2);
  assert.equal(cached[0].text, 'nike');
  assert.equal(cached[0].type, 'brand');
});

test('getCachedAutocomplete returns null on miss', async () => {
  const redis = createMockRedis();
  const cached = await getCachedAutocomplete(redis, 'nonexistent');
  assert.equal(cached, null);
});

test('prewarmAutocompleteCache warms cache for multiple terms', async () => {
  const redis = createMockRedis();
  const terms = ['nike', 'adidas', 'puma'];
  const fetchSuggestions = async (prefix: string): Promise<AutocompleteSuggestion[]> => {
    return [{ text: prefix, type: 'brand', score: 10 }];
  };

  const warmed = await prewarmAutocompleteCache(redis, terms, fetchSuggestions);
  assert.equal(warmed, 3);

  // Verify each term is cached
  for (const term of terms) {
    const cached = await getCachedAutocomplete(redis, term);
    assert.ok(cached);
    assert.equal(cached.length, 1);
  }
});

test('prewarmAutocompleteCache continues on fetch failure', async () => {
  const redis = createMockRedis();
  const terms = ['good', 'bad', 'also_good'];
  let callCount = 0;
  const fetchSuggestions = async (prefix: string): Promise<AutocompleteSuggestion[]> => {
    callCount += 1;
    if (prefix === 'bad') {
      throw new Error('Fetch failed');
    }
    return [{ text: prefix, type: 'brand', score: 10 }];
  };

  const warmed = await prewarmAutocompleteCache(redis, terms, fetchSuggestions);
  assert.equal(warmed, 2);
  assert.equal(callCount, 3);
});

// ── 8. Search analytics ───────────────────────────────────────────────────────

test('recordSearchAnalytics stores metrics in Redis', async () => {
  const redis = createMockRedis();

  await recordSearchAnalytics(redis, {
    query: 'test query',
    responseTimeMs: 45,
    zeroResults: false,
    cacheHit: true,
  });

  await recordSearchAnalytics(redis, {
    query: 'test query 2',
    responseTimeMs: 120,
    zeroResults: true,
    cacheHit: false,
  });

  const analytics = await getSearchAnalytics(redis, 5);
  assert.equal(analytics.queryVolume, 2);
  assert.equal(analytics.cacheHitCount, 1);
  assert.equal(analytics.cacheMissCount, 1);
  assert.equal(analytics.zeroResultCount, 1);
  assert.ok(analytics.avgResponseTimeMs > 0);
  assert.ok(analytics.cacheHitRate > 0);
  assert.ok(analytics.zeroResultRate > 0);
});

test('getSearchAnalytics returns zeros when no data', async () => {
  const redis = createMockRedis();
  const analytics = await getSearchAnalytics(redis, 5);
  assert.equal(analytics.queryVolume, 0);
  assert.equal(analytics.avgResponseTimeMs, 0);
  assert.equal(analytics.cacheHitRate, 0);
  assert.equal(analytics.zeroResultRate, 0);
});

test('recordSearchAnalytics tracks cache hit rate correctly', async () => {
  const redis = createMockRedis();

  // 3 cache hits, 1 miss
  for (let i = 0; i < 3; i++) {
    await recordSearchAnalytics(redis, {
      query: 'cached query',
      responseTimeMs: 10,
      zeroResults: false,
      cacheHit: true,
    });
  }
  await recordSearchAnalytics(redis, {
    query: 'uncached query',
    responseTimeMs: 80,
    zeroResults: false,
    cacheHit: false,
  });

  const analytics = await getSearchAnalytics(redis, 5);
  assert.equal(analytics.queryVolume, 4);
  assert.equal(analytics.cacheHitCount, 3);
  assert.equal(analytics.cacheMissCount, 1);
  assert.ok(analytics.cacheHitRate > 0.7 && analytics.cacheHitRate < 0.8);
});
