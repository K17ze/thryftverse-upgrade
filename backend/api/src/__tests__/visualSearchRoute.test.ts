// Visual Search route — integration tests for the upgraded, SSRF-hardened,
// privacy-preserving visual-search endpoint.
//
// These tests exercise the route handler registered by
// `registerVisualSearchRoutes` against a mock Fastify app and mock pg pools.
// They encode the flagship upgrade contract:
//   - SSRF protection via `safeFetchMediaBuffer` (loopback/private IPs blocked)
//   - 5 MB base64 payload cap in `decodeQueryImage`
//   - reduced fan-out: CANDIDATE_CAP = 60, SCORING_CONCURRENCY = 4
//   - telemetry privacy: SHA-256 hash of imageUrl stored, never the raw URL
//   - honest retrieval metadata (similarityMethod / visualMatching / fallbackReason)

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Module mocks must be hoisted to the top of the file scope. Vitest hoists
// `vi.mock` calls automatically, but the factory closures may only reference
// `vi` (and identifiers prefixed with `mock`).
vi.mock('../lib/safeRemoteMediaFetch.js', () => ({
  safeFetchMediaBuffer: vi.fn(),
}));

vi.mock('../lib/visualSimilarity.js', () => ({
  extractImageFeatures: vi.fn(),
  extractRemoteImageFeatures: vi.fn(),
  computeSimilarity: vi.fn(),
  mapWithConcurrency: vi.fn(),
}));

// W26-G: the embedding leg is mocked at its module seam — default answer
// is "no query embedding derivable" so existing tests exercise the pure
// histogram path exactly as before.
vi.mock('../lib/visualQueryEmbeddings.js', () => ({
  rankCandidatesByUploadEmbedding: vi.fn(),
}));

// Imported after mocks so the route picks up the mocked dependencies.
import { registerVisualSearchRoutes } from '../routes/visualSearch.js';
import { safeFetchMediaBuffer } from '../lib/safeRemoteMediaFetch.js';
import {
  extractImageFeatures,
  extractRemoteImageFeatures,
  computeSimilarity,
  mapWithConcurrency,
} from '../lib/visualSimilarity.js';
import { rankCandidatesByUploadEmbedding } from '../lib/visualQueryEmbeddings.js';

// ── Test fixtures ─────────────────────────────────────────────────────────────

const LISTING_ROW = {
  id: 'l1',
  seller_id: 's1',
  title: 'Nike Air Max 90',
  description: 'Gently worn trainers, size 10.',
  price_gbp: 45,
  image_url: 'https://cdn.thryftverse.test/img/l1.jpg',
  status: 'active',
  category: 'shoes',
  brand: 'nike',
  size: '10',
  condition: 'good',
  original_price_gbp: 110,
  created_at: '2026-01-01T00:00:00Z',
  seller_username: 'sneakerhead',
};

/** A tiny valid PNG (1x1 transparent) used as a stand-in image buffer. */
const FAKE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** A non-trivial feature vector returned by the mocked extractor. */
const FAKE_FEATURES = {
  histogram: new Array(64).fill(1 / 64),
  grid: new Array(12).fill(0.5),
  luminance: 0.5,
  contrast: 0.25,
  aspectRatio: 1,
};

// ── Mock Fastify + pg pool helpers ────────────────────────────────────────────

interface CapturedHandler {
  (request: { body: unknown }, reply: MockReply): Promise<unknown>;
}

interface MockReply {
  code: (c: number) => MockReply;
  _sentCode: number;
}

function createMockApp(): {
  app: { post: (path: string, handler: CapturedHandler) => void };
  handler: CapturedHandler;
} {
  let captured: CapturedHandler | undefined;
  const app = {
    // The real route registers with the 3-argument form
    // `app.post(path, options, handler)` so a per-route `config.rateLimit`
    // can be supplied. The mock accepts both the 2- and 3-argument forms and
    // captures the last argument as the handler.
    post: (_path: string, optsOrHandler: unknown, maybeHandler?: CapturedHandler) => {
      captured = maybeHandler ?? (optsOrHandler as CapturedHandler);
    },
  };
  // `handler` is a stable delegating function rather than a getter: tests
  // destructure it BEFORE calling registerVisualSearchRoutes, so an eager
  // getter would throw "route handler was not registered" at destructure
  // time. Delegation defers the capture check to invocation.
  const handler: CapturedHandler = (request, reply) => {
    if (!captured) throw new Error('route handler was not registered');
    return captured(request, reply);
  };
  return {
    app: app as unknown as { post: (path: string, handler: CapturedHandler) => void },
    handler,
  };
}

function createMockReply(): MockReply {
  const reply: MockReply = { _sentCode: 200, code: () => reply };
  reply.code = (c: number) => {
    reply._sentCode = c;
    return reply;
  };
  return reply;
}

/** Mock read-replica pool: returns listing rows for listing queries, [] for image queries. */
function createMockReadDb(rows: unknown[] = [LISTING_ROW]) {
  const query = vi.fn(async (text: string, _args?: unknown[]) => {
    if (text.includes('listing_images')) return { rows: [] };
    return { rows };
  });
  return { query };
}

/** Mock primary pool: captures the telemetry INSERT. */
function createMockDb() {
  const query = vi.fn(async () => ({ rows: [] }));
  return { query };
}

async function invokeHandler(
  handler: CapturedHandler,
  body: unknown,
): Promise<{ result: unknown; reply: MockReply }> {
  const reply = createMockReply();
  const result = await handler({ body }, reply);
  return { result, reply };
}

// ── Test setup / teardown ─────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Default: image fetch succeeds with a real-ish buffer.
  vi.mocked(safeFetchMediaBuffer).mockResolvedValue({
    buffer: FAKE_PNG_BUFFER,
    contentType: 'image/png',
  });
  vi.mocked(extractImageFeatures).mockResolvedValue(FAKE_FEATURES);
  vi.mocked(extractRemoteImageFeatures).mockResolvedValue(FAKE_FEATURES);
  vi.mocked(computeSimilarity).mockReturnValue(0.87);
  vi.mocked(mapWithConcurrency).mockResolvedValue([]);
  // Default: no embedding can be derived for the upload — the honest
  // 'no_query_embedding' outcome for this deploy.
  vi.mocked(rankCandidatesByUploadEmbedding).mockResolvedValue({
    status: 'no_query_embedding',
    similarityByListing: new Map(),
    scoredCandidates: 0,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── 1. SSRF protection — imageUrl validation ─────────────────────────────────

describe('SSRF protection — imageUrl validation', () => {
  it('rejects a non-URL imageUrl at the schema layer (zod parse throws)', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    await expect(invokeHandler(handler, { imageUrl: 'not-a-url' })).rejects.toThrow();
    // The schema must not have admitted the malformed URL far enough to reach
    // the telemetry INSERT or any candidate query.
    expect(safeFetchMediaBuffer).not.toHaveBeenCalled();
  });

  it('accepts http://127.0.0.1/ at the schema layer but blocks it via safeFetchMediaBuffer (returns null)', async () => {
    const { app, handler } = createMockApp();
    const db = createMockDb();
    registerVisualSearchRoutes({
      app,
      db,
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // SSRF guard returns null for loopback addresses.
    vi.mocked(safeFetchMediaBuffer).mockResolvedValue(null);

    const { result } = await invokeHandler(handler, { imageUrl: 'http://127.0.0.1/' });

    // safeFetchMediaBuffer was invoked with the loopback URL (the route did
    // not bypass it with a raw fetch).
    expect(safeFetchMediaBuffer).toHaveBeenCalledWith(
      'http://127.0.0.1/',
      expect.anything(),
    );
    // Because the image could not be decoded, the route must fall back to
    // filter-only ordering rather than implying visual matching.
    const body = result as { similarityMethod: string; visualMatching: boolean };
    expect(body.similarityMethod).toBe('filter_only');
    expect(body.visualMatching).toBe(false);
  });
});

// ── 2. Base64 size limit ──────────────────────────────────────────────────────

describe('Base64 size limit', () => {
  it('rejects an imageBase64 payload larger than 5MB (decodeQueryImage returns null)', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // 5 MB + 1 byte, base64-encoded. decodeQueryImage must refuse payloads
    // whose decoded size exceeds the 5 MB cap.
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 0).toString('base64');

    const { result } = await invokeHandler(handler, { imageBase64: oversized });

    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      retrievalMeta: { fallbackReason?: string };
    };
    expect(body.similarityMethod).toBe('filter_only');
    expect(body.visualMatching).toBe(false);
    expect(body.retrievalMeta.fallbackReason).toBe('image_decode_failed');
    // The remote fetch path must not have been triggered when base64 was
    // supplied (and it was rejected before any feature extraction).
    expect(safeFetchMediaBuffer).not.toHaveBeenCalled();
    expect(extractImageFeatures).not.toHaveBeenCalled();
  });
});

// ── 3. Candidate cap reduced ──────────────────────────────────────────────────

describe('Candidate cap reduced (CANDIDATE_CAP = 60)', () => {
  it('caps the candidate LIMIT at 60 even when limit*3 would request more', async () => {
    const { app, handler } = createMockApp();
    const readDb = createMockReadDb();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb,
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // limit=48 => limit*3 = 144. With CANDIDATE_CAP=60 the candidate query
    // LIMIT must be 60, not 144 (and not 150).
    await invokeHandler(handler, { limit: 48 });

    const firstCallArgs = readDb.query.mock.calls[0][1] as unknown[];
    const candidateLimit = firstCallArgs[firstCallArgs.length - 1];
    expect(candidateLimit).toBe(60);
  });
});

// ── 4. Scoring concurrency reduced ────────────────────────────────────────────

describe('Scoring concurrency reduced (SCORING_CONCURRENCY = 4)', () => {
  it('invokes mapWithConcurrency with a concurrency limit of 4 (not 8)', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // Supply a valid image so the image-scoring branch runs.
    await invokeHandler(handler, { imageUrl: 'https://cdn.thryftverse.test/q.jpg' });

    expect(mapWithConcurrency).toHaveBeenCalled();
    const concurrencyArg = vi.mocked(mapWithConcurrency).mock.calls[0][1];
    expect(concurrencyArg).toBe(4);
  });
});

// ── 5. Telemetry privacy — URL hash stored, not raw URL ───────────────────────

describe('Telemetry privacy — URL hash stored, not raw URL', () => {
  it('stores a SHA-256 hash (64 hex chars) of imageUrl, never the raw URL', async () => {
    const { app, handler } = createMockApp();
    const db = createMockDb();
    registerVisualSearchRoutes({
      app,
      db,
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    const rawUrl = 'https://cdn.thryftverse.test/secret/private-image.jpg';
    await invokeHandler(handler, { imageUrl: rawUrl });

    // The telemetry INSERT is the first call against the primary db pool.
    const insertCall = db.query.mock.calls.find((c: unknown[]) =>
      String(c[0]).includes('INSERT INTO visual_search_requests'),
    );
    expect(insertCall).toBeDefined();
    const insertArgs = (insertCall as unknown as unknown[])?.[1] as unknown[] | undefined;
    // Args: [id, image_url]. The image_url column must hold the hash.
    const storedUrlValue = insertArgs?.[1];
    expect(typeof storedUrlValue).toBe('string');
    expect(storedUrlValue).toMatch(/^[0-9a-f]{64}$/);
    expect(storedUrlValue).not.toBe(rawUrl);
    // And it must be the actual SHA-256 of the raw URL.
    const expectedHash = await sha256Hex(rawUrl);
    expect(storedUrlValue).toBe(expectedHash);
  });
});

// ── 6. Honest retrieval metadata ──────────────────────────────────────────────

describe('Honest retrieval metadata', () => {
  it('reports filter_only / visualMatching=false when no image is supplied', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    const { result } = await invokeHandler(handler, { limit: 24 });
    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      retrievalMeta: { method: string; fallbackReason?: string };
    };

    expect(body.similarityMethod).toBe('filter_only');
    expect(body.visualMatching).toBe(false);
    expect(body.retrievalMeta.method).toBe('filter_only');
    expect(extractImageFeatures).not.toHaveBeenCalled();
  });

  it('reports filter_only with fallbackReason=image_decode_failed when image decode fails', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // Simulate an image that was supplied but could not be fetched/decoded
    // (SSRF block, network failure, non-image content, etc.).
    vi.mocked(safeFetchMediaBuffer).mockResolvedValue(null);

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.thryftverse.test/broken.jpg',
    });
    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      retrievalMeta: { method: string; fallbackReason?: string };
    };

    expect(body.similarityMethod).toBe('filter_only');
    expect(body.visualMatching).toBe(false);
    expect(body.retrievalMeta.method).toBe('filter_only');
    expect(body.retrievalMeta.fallbackReason).toBe('image_decode_failed');
    expect(extractImageFeatures).not.toHaveBeenCalled();
  });

  it('reports heuristic_color_features / visualMatching=true when image scoring succeeds', async () => {
    const { app, handler } = createMockApp();
    // Provide a scoreable candidate (with a primary image) so the scoring
    // branch is exercised end-to-end with the mocked feature extractor.
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb([{ ...LISTING_ROW, image_url: 'https://cdn.test/l1.jpg' }]),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // mapWithConcurrency returns one scored entry aligned to index 0.
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
    ]);

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.thryftverse.test/query.jpg',
    });
    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      retrievalMeta: {
        method: string;
        fallbackReason?: string;
        embedderConfigured: boolean;
      };
      items: { similarityScore: number | null }[];
    };

    expect(body.similarityMethod).toBe('heuristic_color_features');
    expect(body.visualMatching).toBe(true);
    expect(body.retrievalMeta.method).toBe('heuristic_color_features');
    expect(body.retrievalMeta.fallbackReason).toBeUndefined();
    // No request-time image encoder exists — the wire must say so even on
    // the happy path.
    expect(body.retrievalMeta.embedderConfigured).toBe(false);
    expect(body.items[0].similarityScore).toBe(0.87);
  });
});

// ── 7. Retrieval-scoped facets (F08) ──────────────────────────────────────────
//
// Facets are retrieval parameters: they must narrow the SQL candidate set
// itself (WHERE clause), not post-filter returned rows. The response carries
// per-facet-value counts scoped under every other filter except that facet's
// own dimension.

describe('Retrieval-scoped facets (F08)', () => {
  /** Mock readDb that answers COUNT aggregate queries with a synthetic row. */
  function createFacetAwareReadDb(rows: unknown[] = [LISTING_ROW]) {
    const query = vi.fn(async (text: string, _args?: unknown[]) => {
      if (text.includes('listing_images')) return { rows: [] };
      if (text.includes('COUNT(')) {
        // Synthetic aggregate row: total + f0..f17 per-value FILTER counts.
        const row: Record<string, number> = { total: 7 };
        for (let i = 0; i < 18; i++) row[`f${i}`] = i;
        return { rows: [row] };
      }
      return { rows };
    });
    return { query };
  }

  function registerFacetApp(readDb: { query: ReturnType<typeof vi.fn> }) {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb,
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);
    return handler;
  }

  it('narrows the candidate SQL query with the selected facet (not a post-filter)', async () => {
    const readDb = createFacetAwareReadDb();
    const handler = registerFacetApp(readDb);

    await invokeHandler(handler, { facets: { color: 'Red', style: 'Vintage' } });

    // The candidate query is the first readDb call (SELECT … FROM listings
    // … ORDER BY … LIMIT) — facet conditions must be in its WHERE clause.
    const candidateCall = readDb.query.mock.calls.find(
      (c) => String(c[0]).includes('ORDER BY') && String(c[0]).includes('LIMIT'),
    );
    expect(candidateCall).toBeDefined();
    const sql = String(candidateCall![0]);
    expect(sql).toContain('ILIKE');
    const callArgs = candidateCall![1] as unknown[];
    expect(callArgs).toContain('%Red%');
    expect(callArgs).toContain('%Vintage%');
  });

  it('returns per-facet counts and matchCount in the response', async () => {
    const readDb = createFacetAwareReadDb();
    const handler = registerFacetApp(readDb);

    const { result } = await invokeHandler(handler, { facets: { color: 'Red' } });
    const body = result as {
      facets: {
        colors: { value: string; count: number }[];
        styles: { value: string; count: number }[];
      };
      matchCount: number;
    };

    expect(body.matchCount).toBe(7);
    expect(body.facets.colors).toHaveLength(10);
    expect(body.facets.styles).toHaveLength(8);
    // The mock returns f<i> = i; 'Red' is index 3 in the colour vocabulary.
    expect(body.facets.colors[3]).toEqual({ value: 'Red', count: 3 });
    expect(body.facets.styles[0]).toEqual({ value: 'Vintage', count: 0 });
  });

  it('scopes each facet dimension under all filters except its own', async () => {
    const readDb = createFacetAwareReadDb();
    const handler = registerFacetApp(readDb);

    await invokeHandler(handler, { facets: { color: 'Red', style: 'Vintage' } });

    // Aggregate queries carry FILTER clauses: 10 for the colour dimension,
    // 8 for the style dimension.
    const countCalls = readDb.query.mock.calls.filter((c) =>
      String(c[0]).includes('FILTER'),
    );
    const colorCountCall = countCalls.find(
      (c) => (String(c[0]).match(/FILTER/g) ?? []).length === 10,
    );
    const styleCountCall = countCalls.find(
      (c) => (String(c[0]).match(/FILTER/g) ?? []).length === 8,
    );
    expect(colorCountCall).toBeDefined();
    expect(styleCountCall).toBeDefined();

    // Colour scope = base filters + style facet (colour excluded): the
    // first scope arg is the style pattern, followed by the 10 vocab values.
    const colorScopeArgs = colorCountCall![1] as unknown[];
    expect(colorScopeArgs).toHaveLength(11);
    expect(colorScopeArgs[0]).toBe('%Vintage%');

    // Style scope = base filters + colour facet (style excluded).
    const styleScopeArgs = styleCountCall![1] as unknown[];
    expect(styleScopeArgs).toHaveLength(9);
    expect(styleScopeArgs[0]).toBe('%Red%');
  });

  it('unions plural facet/category/brand terms (M1) — the pool widens, never narrows', async () => {
    const readDb = createFacetAwareReadDb();
    const handler = registerFacetApp(readDb);

    await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      regions: [
        { x: 0.05, y: 0.05, width: 0.4, height: 0.4 },
        { x: 0.55, y: 0.55, width: 0.4, height: 0.4 },
      ],
      // A secondary object's detected category/brand/colour join the pool
      // as OR terms alongside the primary object's.
      category: 'shoes',
      categories: ['shoes', 'bags'],
      brands: ['nike', 'adidas'],
      facets: { colors: ['Blue', 'Red'] },
    });

    const candidateCall = readDb.query.mock.calls.find(
      (c) => String(c[0]).includes('ORDER BY') && String(c[0]).includes('LIMIT'),
    );
    expect(candidateCall).toBeDefined();
    const sql = String(candidateCall![0]);
    const callArgs = candidateCall![1] as unknown[];
    // Multi-term dimensions emit ANY predicates over one array parameter.
    expect(sql).toContain('l.category = ANY(');
    expect(sql).toContain('l.brand ILIKE ANY(');
    expect(sql).toContain('ILIKE ANY(');
    expect(callArgs).toContainEqual(['shoes', 'bags']);
    expect(callArgs).toContainEqual(['%nike%', '%adidas%']);
    expect(callArgs).toContainEqual(['%Blue%', '%Red%']);
  });

  it('keeps the single-value predicates unchanged for singular fields', async () => {
    const readDb = createFacetAwareReadDb();
    const handler = registerFacetApp(readDb);

    await invokeHandler(handler, {
      category: 'shoes',
      brand: 'nike',
      facets: { color: 'Red' },
    });

    const candidateCall = readDb.query.mock.calls.find(
      (c) => String(c[0]).includes('ORDER BY') && String(c[0]).includes('LIMIT'),
    );
    expect(candidateCall).toBeDefined();
    const sql = String(candidateCall![0]);
    // Singular wire fields must produce the same single-term SQL as before
    // — no ANY() wrapping, identical parameterisation.
    expect(sql).not.toContain('ANY(');
    const callArgs = candidateCall![1] as unknown[];
    expect(callArgs).toContain('shoes');
    expect(callArgs).toContain('%nike%');
    expect(callArgs).toContain('%Red%');
  });
});

// ── helpers ───────────────────────────────────────────────────────────────────

async function sha256Hex(input: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(input).digest('hex');
}

// ── R24 region-of-interest visual search ──────────────────────────────────────

describe('R24 region-of-interest visual search', () => {
  const VALID_REGION = { x: 0.1, y: 0.1, width: 0.5, height: 0.5 };

  function register() {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);
    return handler;
  }

  it('forwards the region to feature extraction and reports queryScope=region', async () => {
    const handler = register();
    // The real extractor fires onRegionApplied(true) when the crop ran.
    vi.mocked(extractImageFeatures).mockImplementation(
      async (_buffer, opts) => {
        opts?.onRegionApplied?.(true);
        return FAKE_FEATURES;
      },
    );

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      region: VALID_REGION,
    });

    expect(extractImageFeatures).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ region: VALID_REGION }),
    );
    const meta = (result as { retrievalMeta: { queryScope?: string } }).retrievalMeta;
    expect(meta.queryScope).toBe('region');
  });

  it('reports whole_image when the extractor rejects the crop as degenerate', async () => {
    const handler = register();
    vi.mocked(extractImageFeatures).mockImplementation(
      async (_buffer, opts) => {
        opts?.onRegionApplied?.(false);
        return FAKE_FEATURES;
      },
    );

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      region: VALID_REGION,
    });

    const meta = (result as { retrievalMeta: { queryScope?: string } }).retrievalMeta;
    // The crop did not run — the response must not claim region scoping.
    expect(meta.queryScope).toBe('whole_image');
  });

  it('reports whole_image when no region is supplied', async () => {
    const handler = register();
    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const meta = (result as { retrievalMeta: { queryScope?: string } }).retrievalMeta;
    expect(meta.queryScope).toBe('whole_image');
  });

  it('rejects a region that exceeds the image bounds', async () => {
    const handler = register();
    await expect(
      invokeHandler(handler, {
        imageUrl: 'https://cdn.example.com/query.jpg',
        region: { x: 0.8, y: 0.1, width: 0.5, height: 0.5 },
      }),
    ).rejects.toThrow();
  });

  it('rejects a degenerate sliver region at the schema layer', async () => {
    const handler = register();
    await expect(
      invokeHandler(handler, {
        imageUrl: 'https://cdn.example.com/query.jpg',
        region: { x: 0, y: 0, width: 0.01, height: 0.01 },
      }),
    ).rejects.toThrow();
  });
});

// ── W26-G multi-object regions ────────────────────────────────────────────────

describe('W26-G multi-object regions', () => {
  const REGION_A = { x: 0.05, y: 0.05, width: 0.4, height: 0.4 };
  const REGION_B = { x: 0.55, y: 0.55, width: 0.4, height: 0.4 };

  function register() {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);
    return handler;
  }

  it('extracts a feature set per region and annotates items per object', async () => {
    const handler = register();
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
    ]);
    // Region A scores 0.5, region B scores 0.9 — the item's score is the
    // best across objects and objectIndex points at B.
    vi.mocked(computeSimilarity)
      .mockReturnValueOnce(0.5)
      .mockReturnValueOnce(0.9);

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      regions: [REGION_A, REGION_B],
    });

    // One extraction per requested region, each carrying its own rect.
    expect(extractImageFeatures).toHaveBeenCalledTimes(2);
    expect(extractImageFeatures).toHaveBeenNthCalledWith(
      1,
      expect.any(Buffer),
      expect.objectContaining({ region: REGION_A }),
    );
    expect(extractImageFeatures).toHaveBeenNthCalledWith(
      2,
      expect.any(Buffer),
      expect.objectContaining({ region: REGION_B }),
    );

    const body = result as {
      items: {
        similarityScore: number | null;
        objectScores?: (number | null)[];
        objectIndex?: number;
      }[];
      embeddingRanking?: { status: string; scoredCandidates: number };
    };
    expect(body.items[0].similarityScore).toBeCloseTo(0.9);
    expect(body.items[0].objectScores).toEqual([0.5, 0.9]);
    expect(body.items[0].objectIndex).toBe(1);
    // A region-scoped query must not invoke the whole-image embedding leg,
    // and the wire must say so — never imply the leg ran.
    expect(rankCandidatesByUploadEmbedding).not.toHaveBeenCalled();
    expect(body.embeddingRanking?.status).toBe('skipped_region_scope');
    expect(body.embeddingRanking?.scoredCandidates).toBe(0);
  });

  it('treats `regions: []` as absent — no rejection, `region` still applies', async () => {
    const handler = register();
    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      regions: [],
    });
    // The empty array must not fail schema validation nor suppress the
    // singular field — the request resolves exactly as if `regions` was
    // never sent.
    expect(extractImageFeatures).toHaveBeenCalledTimes(1);
    expect(extractImageFeatures).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({
        region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      }),
    );
    expect((result as { ok: boolean }).ok).toBe(true);
  });

  it('prefers `regions` over the singular `region` when both are sent', async () => {
    const handler = register();
    await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
      regions: [REGION_A],
    });
    expect(extractImageFeatures).toHaveBeenCalledTimes(1);
    expect(extractImageFeatures).toHaveBeenCalledWith(
      expect.any(Buffer),
      expect.objectContaining({ region: REGION_A }),
    );
  });

  it('keeps single-region behaviour and skips per-object annotation', async () => {
    const handler = register();
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
    ]);
    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      region: REGION_A,
    });
    const body = result as {
      items: { objectScores?: unknown; objectIndex?: unknown }[];
    };
    expect(extractImageFeatures).toHaveBeenCalledTimes(1);
    expect(body.items[0].objectScores).toBeUndefined();
    expect(body.items[0].objectIndex).toBeUndefined();
  });

  it('rejects more than the max object regions', async () => {
    const handler = register();
    await expect(
      invokeHandler(handler, {
        imageUrl: 'https://cdn.example.com/query.jpg',
        regions: [REGION_A, REGION_B, REGION_A, REGION_B, REGION_A],
      }),
    ).rejects.toThrow();
  });

  it('applies singular facet fields as shared pool filters on multi-region requests (O27 intent)', async () => {
    const { app, handler } = createMockApp();
    const readDb = createMockReadDb();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb,
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    // Multi-region request carrying only a singular member-visible
    // facet — the documented contract is that it narrows the shared
    // pool (the chip is an active filter), not that it gets dropped or
    // silently widened. Per-object detected values belong in the
    // plural fields.
    await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
      regions: [REGION_A, REGION_B],
      facets: { color: 'Navy' },
    });

    const candCall = readDb.query.mock.calls.find(
      (c) => String(c[0]).includes('ORDER BY') && String(c[0]).includes('LIMIT'),
    );
    expect(candCall).toBeDefined();
    const sql = String(candCall![0]);
    // One single-value ILIKE for the facet — no ANY() union invented
    // server-side, and no per-region facet derived from the rects.
    expect(sql).toContain('ILIKE');
    expect(sql).not.toContain('ANY(');
    const callArgs = candCall![1] as unknown[];
    expect(callArgs).toContain('%Navy%');
  });
});

// ── W26-G media-embedding ranking leg ─────────────────────────────────────────

describe('W26-G media-embedding ranking', () => {
  function register(rows: unknown[] = [LISTING_ROW]) {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb(rows),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);
    return handler;
  }

  it('invokes the embedding leg for whole-image queries and reports its status', async () => {
    const handler = register();
    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    expect(rankCandidatesByUploadEmbedding).toHaveBeenCalled();
    const body = result as {
      similarityMethod: string;
      embeddingRanking?: { status: string; scoredCandidates: number };
    };
    // Mocked leg derived no query embedding — histogram method stands.
    expect(body.similarityMethod).toBe('heuristic_color_features');
    expect(body.embeddingRanking?.status).toBe('no_query_embedding');
    expect(body.embeddingRanking?.scoredCandidates).toBe(0);
  });

  it('reports media_embedding and blends scores when the leg scores candidates', async () => {
    const handler = register();
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
    ]);
    vi.mocked(rankCandidatesByUploadEmbedding).mockResolvedValue({
      status: 'scored',
      similarityByListing: new Map([['l1', 0.9]]),
      scoredCandidates: 1,
      method: 'pgvector_ann',
      degraded: false,
    });

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      retrievalMeta: { method: string; embedderConfigured: boolean };
      embeddingRanking?: {
        status: string;
        method?: string;
        scoredCandidates: number;
      };
      items: { similarityScore: number | null }[];
    };
    expect(body.similarityMethod).toBe('media_embedding');
    expect(body.visualMatching).toBe(true);
    expect(body.retrievalMeta.method).toBe('media_embedding');
    // Even when stored embeddings did the ranking, no request-time
    // encoder exists — the wire must not imply one.
    expect(body.retrievalMeta.embedderConfigured).toBe(false);
    expect(body.embeddingRanking?.status).toBe('scored');
    expect(body.embeddingRanking?.method).toBe('pgvector_ann');
    expect(body.embeddingRanking?.scoredCandidates).toBe(1);
    // Blend: 0.65 * 0.9 (embedding) + 0.35 * 0.87 (histogram).
    expect(body.items[0].similarityScore).toBeCloseTo(
      0.65 * 0.9 + 0.35 * 0.87,
    );
  });

  it('keeps uncovered candidates on their pure histogram score — no zero-vector penalty', async () => {
    const handler = register([
      LISTING_ROW,
      { ...LISTING_ROW, id: 'l2', title: 'Adidas Gazelle', brand: 'adidas' },
    ]);
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
      { idx: 1, features: FAKE_FEATURES },
    ]);
    // The leg covers only l1 — l2 must keep its histogram score rather
    // than being zeroed out or dropped.
    vi.mocked(rankCandidatesByUploadEmbedding).mockResolvedValue({
      status: 'scored',
      similarityByListing: new Map([['l1', 0.9]]),
      scoredCandidates: 1,
      method: 'pgvector_ann',
      degraded: false,
    });

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const body = result as {
      items: { id: string; similarityScore: number | null }[];
      embeddingRanking?: { scoredCandidates: number };
    };
    const l1 = body.items.find((i) => i.id === 'l1');
    const l2 = body.items.find((i) => i.id === 'l2');
    expect(l1?.similarityScore).toBeCloseTo(0.65 * 0.9 + 0.35 * 0.87);
    // Uncovered → pure histScore, exactly the pre-blend rank.
    expect(l2?.similarityScore).toBeCloseTo(0.87);
    expect(body.embeddingRanking?.scoredCandidates).toBe(1);
  });

  it('stamps per-item matchMethod honestly when the pool mixes legs (O27)', async () => {
    const handler = register([
      LISTING_ROW,
      { ...LISTING_ROW, id: 'l2', title: 'Adidas Gazelle', brand: 'adidas' },
      // l3 has no primary image URL — it can only ever be facet-surfaced.
      { ...LISTING_ROW, id: 'l3', title: 'Plain scarf', brand: null, image_url: null },
    ]);
    // Histogram features resolve for the two image-bearing candidates —
    // l3 never reaches scoreableIndices because it has no primary image.
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
      { idx: 1, features: FAKE_FEATURES },
    ]);
    vi.mocked(rankCandidatesByUploadEmbedding).mockResolvedValue({
      status: 'scored',
      similarityByListing: new Map([['l1', 0.9]]),
      scoredCandidates: 1,
      method: 'pgvector_ann',
      degraded: false,
    });

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const body = result as {
      similarityMethod: string;
      embeddingRanking?: { scoredCandidates: number; candidateCount: number };
      items: {
        id: string;
        similarityScore: number | null;
        matchMethod: string;
      }[];
    };

    // The response-level method stays 'media_embedding' (contract-compat),
    // but the pool mixes legs — per-item matchMethod is the truth.
    expect(body.similarityMethod).toBe('media_embedding');
    expect(body.embeddingRanking?.scoredCandidates).toBe(1);
    expect(body.embeddingRanking?.candidateCount).toBe(3);

    const l1 = body.items.find((i) => i.id === 'l1');
    const l2 = body.items.find((i) => i.id === 'l2');
    const l3 = body.items.find((i) => i.id === 'l3');
    // Embedding-covered → media_embedding; histogram-only →
    // heuristic_color_features; unscored pool member → filter_only.
    expect(l1?.matchMethod).toBe('media_embedding');
    expect(l2?.matchMethod).toBe('heuristic_color_features');
    expect(l3?.matchMethod).toBe('filter_only');
    expect(l3?.similarityScore).toBeNull();
  });

  it('stamps heuristic_color_features per item when only the colour leg ran', async () => {
    const handler = register();
    vi.mocked(mapWithConcurrency).mockResolvedValue([
      { idx: 0, features: FAKE_FEATURES },
    ]);
    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const body = result as {
      similarityMethod: string;
      items: { matchMethod: string }[];
      embeddingRanking?: { candidateCount: number };
    };
    expect(body.similarityMethod).toBe('heuristic_color_features');
    expect(body.items[0].matchMethod).toBe('heuristic_color_features');
    expect(body.embeddingRanking?.candidateCount).toBe(1);
  });

  it('stamps filter_only per item when no image scoring ran', async () => {
    const handler = register();
    const { result } = await invokeHandler(handler, { limit: 24 });
    const body = result as {
      similarityMethod: string;
      items: { matchMethod: string }[];
    };
    expect(body.similarityMethod).toBe('filter_only');
    expect(body.items[0].matchMethod).toBe('filter_only');
  });

  it('ranks on pure embedding when the query cannot be feature-extracted — no blend claim', async () => {
    const handler = register();
    // sharp fails on the query → no histogram leg, but the checksum
    // anchor still scored.
    vi.mocked(extractImageFeatures).mockRejectedValue(new Error('decode'));
    vi.mocked(rankCandidatesByUploadEmbedding).mockResolvedValue({
      status: 'scored',
      similarityByListing: new Map([['l1', 0.9]]),
      scoredCandidates: 1,
      method: 'pgvector_ann',
      degraded: false,
    });

    const { result } = await invokeHandler(handler, {
      imageUrl: 'https://cdn.example.com/query.jpg',
    });
    const body = result as {
      similarityMethod: string;
      visualMatching: boolean;
      note?: string;
      items: { similarityScore: number | null }[];
    };
    expect(body.similarityMethod).toBe('media_embedding');
    expect(body.visualMatching).toBe(true);
    // Embedding-only: score is the raw cosine, not the blend formula.
    expect(body.items[0].similarityScore).toBeCloseTo(0.9);
    // The note must not claim a blend that never ran (repair N1).
    expect(body.note).toBeDefined();
    expect(body.note).not.toContain('blended');
  });
});

// ── W26-G refinementGuides ────────────────────────────────────────────────────

describe('W26-G refinementGuides', () => {
  it('derives dominant facets of the match pool', async () => {
    const { app, handler } = createMockApp();
    registerVisualSearchRoutes({
      app,
      db: createMockDb(),
      readDb: createMockReadDb([
        LISTING_ROW, // category 'shoes', brand 'nike'
        {
          ...LISTING_ROW,
          id: 'l2',
          category: 'shoes',
          brand: 'adidas',
          title: 'Adidas Gazelle Red suede',
        },
      ]),
    } as unknown as Parameters<typeof registerVisualSearchRoutes>[0]);

    const { result } = await invokeHandler(handler, { limit: 24 });
    const body = result as {
      refinementGuides?: {
        categories: { value: string; count: number }[];
        brands: { value: string; count: number }[];
        colors: { value: string; count: number }[];
      };
    };
    expect(body.refinementGuides).toBeDefined();
    expect(body.refinementGuides?.categories[0]).toEqual({
      value: 'shoes',
      count: 2,
    });
    // Brand counts derive from the pool's own values.
    const brands = body.refinementGuides?.brands ?? [];
    expect(brands.map((b) => b.value).sort()).toEqual(['adidas', 'nike']);
    // 'Red' is named in l2's title — colour guides reuse the facet
    // vocabulary's substring matching over pool text.
    expect(body.refinementGuides?.colors).toEqual([
      { value: 'Red', count: 1 },
    ]);
  });
});
