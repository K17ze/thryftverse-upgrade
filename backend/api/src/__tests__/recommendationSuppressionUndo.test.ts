import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';

// S21-03 (backend half) + S5 repair coverage.
//
// S21-03: a `not_interested` interaction suppresses the listing at retrieval;
// the frontend's late-Undo writes an item-scope `usual` intent mutation.
// Before the repair the exclusion was derived from interactions rows
// unconditionally, so undo could never un-hide. The suite drives the real
// GET /recommendations/:userId route against a scripted Pool and asserts the
// item's presence in the served `items` — the output the audit requires
// ("verify recommendation output, not merely local toast or ledger record").
//
// S5: the item-to-item source must stamp the retrieval method the vector
// helper actually used (pgvector_ann / pgvector_exact / bytea_exact_scan),
// never a blanket 'item_to_item_ann'.

vi.mock('../lib/mediaEmbeddings.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/mediaEmbeddings.js')>();
  return {
    ...actual,
    hasMediaEmbeddingVectorColumn: vi.fn(async () => false),
    resolveServingEmbeddingLineage: vi.fn(async () => null),
    nearestMediaEmbeddings: vi.fn(async () => ({
      hits: [],
      method: 'pgvector_ann' as const,
      degraded: false,
    })),
    mapNeighbourAssetsToListings: vi.fn(async () => []),
  };
});

import {
  hasMediaEmbeddingVectorColumn,
  mapNeighbourAssetsToListings,
  nearestMediaEmbeddings,
  resolveServingEmbeddingLineage,
} from '../lib/mediaEmbeddings.js';
import {
  itemToItemSourceLabel,
  registerRecommendationRoutes,
} from '../routes/recommendations.js';
import { registerRecommendationIntentRoutes } from '../routes/recommendationIntent.js';

type ListingRow = {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  price_gbp: string;
  original_price_gbp: string | null;
  image_url: string | null;
  status: string;
  created_at: string;
  media_width: number | null;
  media_height: number | null;
  interaction_count: string;
  seller_rating: string | null;
  seller_response_hours: string | null;
  seller_reach_state: string;
};

type InteractionRow = {
  listing_id: string;
  action: string;
  strength: string;
  created_at: string;
  title: string;
  description: string;
  category: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  price_gbp: string;
};

type MutationRow = {
  scope: string;
  target_id: string;
  target_label: string;
  direction: string;
  created_at: string;
};

type HarnessState = {
  listings: ListingRow[];
  interactions: InteractionRow[];
  mutations: MutationRow[];
  anchors: { embedding: Buffer; dimensions: number }[];
  i2iListings: ListingRow[];
  followedListings: ListingRow[];
  impressionInserts: unknown[][];
  mediaRows: ReturnType<typeof mediaRow>[];
  mediaQueries: string[][];
};

function mediaRow(listingId: string, uri: string, sortOrder: number, video = false) {
  return {
    id: `${listingId}-${sortOrder}`, listing_id: listingId, image_url: uri, sort_order: sortOrder,
    media_width: 1200, media_height: 1600, media_type: video ? 'video' : 'image',
    poster_url: video ? `${uri}-poster.jpg` : null, poster_verified_at: null,
    image_blurhash: null, focal_x: '0.25', focal_y: '0.4',
    media_asset_id: `${listingId}-asset-${sortOrder}`, asset_blurhash: null, lqip: null,
  };
}

function listing(id: string, overrides: Partial<ListingRow> = {}): ListingRow {
  return {
    id,
    seller_id: `seller_${id}`,
    title: `Listing ${id}`,
    description: 'A sufficiently long description for quality scoring purposes.',
    category: 'shoes',
    subcategory: null,
    brand: 'brandx',
    size: 'M',
    condition: 'good',
    price_gbp: '42.00',
    original_price_gbp: null,
    image_url: `https://img.example/${id}.jpg`,
    status: 'active',
    created_at: '2026-09-01T00:00:00.000Z',
    media_width: 800,
    media_height: 1000,
    interaction_count: '5',
    seller_rating: null,
    seller_response_hours: null,
    seller_reach_state: 'normal',
    ...overrides,
  };
}

function hideInteraction(listingId: string, createdAt: string): InteractionRow {
  return {
    listing_id: listingId,
    action: 'not_interested',
    strength: '1',
    created_at: createdAt,
    title: 'hidden',
    description: 'hidden listing description',
    category: 'shoes',
    brand: 'brandx',
    size: 'M',
    condition: 'good',
    price_gbp: '42.00',
  };
}

function itemMutation(
  listingId: string,
  direction: string,
  createdAt: string,
): MutationRow {
  return {
    scope: 'item',
    target_id: listingId,
    target_label: `Listing ${listingId}`,
    direction,
    created_at: createdAt,
  };
}

function makeState(overrides: Partial<HarnessState> = {}): HarnessState {
  return {
    listings: [],
    interactions: [],
    mutations: [],
    anchors: [],
    i2iListings: [],
    followedListings: [],
    impressionInserts: [],
    mediaRows: [],
    mediaQueries: [],
    ...overrides,
  };
}

function resultOf(rows: unknown[]) {
  return { rows, rowCount: rows.length };
}

function makeDb(state: HarnessState) {
  const query = vi.fn(async (text: string, params?: unknown[]) => {
    if (text.includes('FROM listing_images li') && text.includes('AS media_asset_id')) {
      const ids = params?.[0] as string[];
      state.mediaQueries.push(ids);
      return resultOf(state.mediaRows.filter(row => ids.includes(row.listing_id)));
    }
    if (text.includes('FROM media_derivatives')) {
      const ids = params?.[0] as string[];
      return resultOf(ids.map(id => ({
        media_asset_id: id, variant: 'webp_400', content_type: 'image/webp',
        width: 400, height: 533, canonical_url: `https://img.example/${id}-400.webp`,
      })));
    }
    if (text.includes('FROM user_intent_versions')) return resultOf([]);
    if (text.includes('user_intent_mutations')) return resultOf(state.mutations);
    if (text.includes('recommendation_topic_projection')) return resultOf([]);
    if (text.includes('FROM interactions i')) return resultOf(state.interactions);
    if (text.includes('FROM media_bindings')) return resultOf(state.anchors);
    if (text.includes('FROM listings l')) {
      // Distinguish the candidateListingsSql call sites by their predicate /
      // ORDER BY fragment.
      if (text.includes('array_position')) return resultOf(state.i2iListings);
      if (text.includes('LOWER(l.category)')) return resultOf([]);
      if (text.includes('user_follows')) return resultOf(state.followedListings);
      if (text.includes('ORDER BY COALESCE')) return resultOf([]);
      return resultOf(state.listings);
    }
    return resultOf([]);
  });
  const client = {
    query: vi.fn(async (text: string, params?: unknown[]) => {
      if (text.includes('INSERT INTO recommendation_impressions')) {
        state.impressionInserts.push(params ?? []);
      }
      return resultOf([]);
    }),
    release: vi.fn(),
  };
  return {
    query,
    connect: vi.fn(async () => client),
    client,
  };
}

function makeRedis(): Redis {
  const multi = () => {
    const chain: Record<string, unknown> = {};
    for (const name of ['lpush', 'ltrim', 'incr', 'set', 'del', 'expire']) {
      chain[name] = vi.fn(() => chain);
    }
    chain.exec = vi.fn(async () => []);
    return chain;
  };
  return {
    get: vi.fn(async () => null),
    set: vi.fn(async () => 'OK'),
    del: vi.fn(async () => 1),
    incr: vi.fn(async () => 1),
    expire: vi.fn(async () => 1),
    multi: vi.fn(multi),
  } as unknown as Redis;
}

async function buildApp(state: HarnessState, redis = makeRedis()): Promise<FastifyInstance> {
  const app = Fastify();
  const db = makeDb(state);
  registerRecommendationRoutes({
    app,
    db: db as unknown as Pool,
    redis,
    decisionServiceUrl: 'http://decision.invalid',
    decisionServiceTimeoutMs: 50,
    decisionServiceToken: 'test-decision-token',
    resolveAuthenticatedUserId: (
      _request: FastifyRequest,
      requested?: string,
    ) => requested ?? 'user_1',
  });
  await app.ready();
  return app;
}

async function serve(app: FastifyInstance) {
  const response = await app.inject({
    method: 'GET',
    url: '/recommendations/user_1',
  });
  expect(response.statusCode).toBe(200);
  return response.json() as {
    items: { listing: { id: string } & Record<string, unknown> }[];
    decision: { diagnostics: Record<string, unknown> };
  };
}

/** 512-dim little-endian float32 anchor payload (first element non-zero). */
function anchorEmbedding(): Buffer {
  const buffer = Buffer.alloc(512 * 4);
  buffer.writeFloatLE(1, 0);
  return buffer;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hasMediaEmbeddingVectorColumn).mockResolvedValue(false);
  vi.mocked(resolveServingEmbeddingLineage).mockResolvedValue(null);
  vi.mocked(nearestMediaEmbeddings).mockResolvedValue({
    hits: [],
    method: 'pgvector_ann',
    degraded: false,
  });
  vi.mocked(mapNeighbourAssetsToListings).mockResolvedValue([]);
  // Force the deterministic fallback decision path — the suite asserts on
  // the candidate pool the API computed, not on a decision-service double.
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new Error('decision service unavailable in test');
    }),
  );
});

describe('ranked listing media projection', () => {
  it.each(['fallback', 'cache', 'decision_service'])('serves complete galleries through the %s path with one bounded media batch', async (source) => {
    const state = makeState({
      listings: [listing('jacket'), listing('video'), listing('legacy')],
      mediaRows: [
        mediaRow('jacket', 'https://img.example/cover.jpg', 0),
        mediaRow('jacket', 'https://img.example/detail.jpg', 1),
        mediaRow('video', 'https://media.example/opaque-stream', 0, true),
      ],
    });
    const decision = {
      decision: {
        request_id: 'test-request-media', policy_version: 'recommendation-heuristic-v2.0',
        feature_schema_version: 'recommendation-features-v2',
        capability_level: 'heuristic_baseline', trained_model: false, generated_at: new Date().toISOString(),
        candidate_count: 3, eligible_count: 3, result_count: 3,
        exploration_rate: 0, cold_start: false, diagnostics: {},
      },
      recommendations: state.listings.map((row, index) => ({
        listing_id: row.id, score: 0.8, model: 'test-model', policy: 'exploit', position: index + 1,
        reason_codes: ['test'], component_scores: {},
      })),
    };
    const redis = makeRedis();
    if (source === 'cache') {
      vi.mocked(redis.get).mockImplementation(async key => String(key).startsWith('recommendations:v2:') ? JSON.stringify(decision) : null);
    } else if (source === 'decision_service') {
      vi.stubGlobal('fetch', vi.fn(async () => Response.json(decision)));
    }
    const app = await buildApp(state, redis);
    try {
      const response = await app.inject({ method: 'GET', url: '/recommendations/user_1' });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.source).toBe(source);
      expect(state.mediaQueries).toHaveLength(1);
      expect(new Set(state.mediaQueries[0])).toEqual(new Set(body.items.map((entry: { listing: { id: string } }) => entry.listing.id)));
      const jacket = body.items.find((entry: { listing: { id: string } }) => entry.listing.id === 'jacket').listing;
      expect(jacket.images).toEqual(['https://img.example/cover.jpg', 'https://img.example/detail.jpg']);
      expect(jacket.media).toHaveLength(2);
      expect(jacket.media[1]).toMatchObject({
        uri: 'https://img.example/detail.jpg', kind: 'image', sortOrder: 1,
        focalPoint: { x: 0.25, y: 0.4 }, derivatives: [expect.objectContaining({ variant: 'webp_400' })],
      });
      expect(jacket.mediaAspectRatio).toBe(0.75);
      const video = body.items.find((entry: { listing: { id: string } }) => entry.listing.id === 'video').listing;
      expect(video.images).toEqual(['https://media.example/opaque-stream-poster.jpg']);
      expect(video.media[0]).toMatchObject({ kind: 'video', uri: 'https://media.example/opaque-stream' });
      const legacy = body.items.find((entry: { listing: { id: string } }) => entry.listing.id === 'legacy').listing;
      expect(legacy.images).toEqual(['https://img.example/legacy.jpg']);
      expect(legacy.media).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('does not load or expose media for suppressed recommendations', async () => {
    const state = makeState({
      listings: [listing('hidden'), listing('visible')],
      interactions: [hideInteraction('hidden', new Date().toISOString())],
      mediaRows: [mediaRow('hidden', 'hidden.jpg', 0), mediaRow('visible', 'visible.jpg', 0)],
    });
    const app = await buildApp(state);
    try {
      const body = await serve(app);
      expect(body.items.map(entry => entry.listing.id)).toEqual(['visible']);
      expect(state.mediaQueries).toEqual([['visible']]);
    } finally {
      await app.close();
    }
  });
});

describe('recommendation retrieval lineage', () => {
  it('persists positive source ranks and preserves original source positions after deduplication', async () => {
    const state = makeState({
      followedListings: [listing('followed_first'), listing('shared')],
      listings: [listing('shared'), listing('recent_second')],
    });
    const app = await buildApp(state);
    try {
      const body = await serve(app);
      expect(new Set(body.items.map((item) => item.listing.id))).toEqual(new Set(['followed_first', 'shared', 'recent_second']));
      const lineage = new Map(state.impressionInserts.map((params) => [params[2], { source: params[9], rank: params[10] }]));
      expect(lineage.get('followed_first')).toEqual({ source: 'seller_followed', rank: 1 });
      expect(lineage.get('shared')).toEqual({ source: 'seller_followed', rank: 2 });
      // The first recency candidate was already claimed by seller_followed.
      // The remaining item's rank is still two, rather than its merge index.
      expect(lineage.get('recent_second')).toEqual({ source: 'recent_sql_keyset', rank: 2 });
    } finally {
      await app.close();
    }
  });
});

describe('S21-03 — not_interested suppression is reversible', () => {
  it('hides a listing after a not_interested interaction', async () => {
    const state = makeState({
      listings: [listing('hidden_1'), listing('other_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('hidden_1');
    expect(body.items.map((item) => item.listing.id)).toContain('other_1');
    expect(body.decision.diagnostics.user_control_suppressed).toBe(1);
  });

  it('un-hides on the next retrieval after an item-scope usual mutation', async () => {
    const state = makeState({
      listings: [listing('hidden_1'), listing('other_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('hidden_1', 'usual', '2026-09-20T10:04:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).toContain('hidden_1');
  });

  it('keeps the item hidden when the hide is newer than the undo', async () => {
    // undo at T1, then a fresh not_interested at T2 (e.g. the user hid it
    // again, and the companion exclude mutation failed to persist).
    const state = makeState({
      listings: [listing('hidden_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:06:00.000Z')],
      mutations: [itemMutation('hidden_1', 'usual', '2026-09-20T10:04:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('hidden_1');
  });

  it('handles hide → undo → hide → undo by latest event', async () => {
    const state = makeState({
      listings: [listing('flip_1')],
      interactions: [
        hideInteraction('flip_1', '2026-09-20T10:02:00.000Z'),
        hideInteraction('flip_1', '2026-09-20T10:00:00.000Z'),
      ],
      mutations: [itemMutation('flip_1', 'usual', '2026-09-20T10:03:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).toContain('flip_1');
  });

  it('keeps the item hidden when a hide follows the undo (hide → undo → hide)', async () => {
    const state = makeState({
      listings: [listing('flip_2')],
      interactions: [
        hideInteraction('flip_2', '2026-09-20T10:04:00.000Z'),
        hideInteraction('flip_2', '2026-09-20T10:00:00.000Z'),
      ],
      mutations: [itemMutation('flip_2', 'usual', '2026-09-20T10:02:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('flip_2');
  });

  it('lets the reversal win when hide and undo share a timestamp', async () => {
    // Tie → the reversal wins: the in-flight hide write carries an
    // earlier-or-equal transaction-start clock than the committed undo.
    const state = makeState({
      listings: [listing('tie_1')],
      interactions: [hideInteraction('tie_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('tie_1', 'usual', '2026-09-20T10:00:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).toContain('tie_1');
  });

  it('does not let an unrelated item mutation lift the hide', async () => {
    const state = makeState({
      listings: [listing('hidden_1'), listing('other_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('other_1', 'usual', '2026-09-20T10:05:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('hidden_1');
  });

  it('an exclude mutation newer than the hide keeps the item hidden', async () => {
    const state = makeState({
      listings: [listing('hidden_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('hidden_1', 'exclude', '2026-09-20T10:05:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('hidden_1');
  });

  it('a less/more directive never lifts a hide', async () => {
    const state = makeState({
      listings: [listing('hidden_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('hidden_1', 'less', '2026-09-20T10:05:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('hidden_1');
  });

  it('an add mutation restores the item like usual does', async () => {
    const state = makeState({
      listings: [listing('hidden_1')],
      interactions: [hideInteraction('hidden_1', '2026-09-20T10:00:00.000Z')],
      mutations: [itemMutation('hidden_1', 'add', '2026-09-20T10:05:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).toContain('hidden_1');
  });

  it('report_content suppression is never retracted by an item mutation', async () => {
    const state = makeState({
      listings: [listing('reported_1')],
      interactions: [
        { ...hideInteraction('reported_1', '2026-09-20T10:00:00.000Z'), action: 'report_content' },
      ],
      mutations: [itemMutation('reported_1', 'usual', '2026-09-20T10:05:00.000Z')],
    });
    const body = await serve(await buildApp(state));
    expect(body.items.map((item) => item.listing.id)).not.toContain('reported_1');
  });
});

describe('wire contract — items[].listing is serialized to the camelCase API shape', () => {
  // The client maps every served listing through mapBackendListingToListing,
  // which reads camelCase keys only. A raw snake_case ListingRow used to be
  // returned verbatim: priceGbp/sellerId/createdAt mapped to null and
  // isDisplayReadyListing dropped every For-You item, so these assertions
  // pin both halves of the contract — camelCase present, snake_case absent.
  it('serves camelCase listing fields and no raw row keys', async () => {
    const state = makeState({ listings: [listing('wire_1')] });
    const body = await serve(await buildApp(state));
    const served = body.items.find((item) => item.listing.id === 'wire_1');
    expect(served).toBeDefined();
    const servedListing = served!.listing;

    expect(servedListing.sellerId).toBe('seller_wire_1');
    expect(servedListing.priceGbp).toBe(42);
    expect(servedListing.imageUrl).toBe('https://img.example/wire_1.jpg');
    expect(servedListing.createdAt).toBe('2026-09-01T00:00:00.000Z');
    expect(servedListing.status).toBe('active');
    expect(servedListing.seller).toEqual({
      id: 'seller_wire_1',
      rating: null,
      responseHours: null,
    });

    // Raw ListingRow keys must not leak onto the wire.
    expect(servedListing).not.toHaveProperty('image_url');
    expect(servedListing).not.toHaveProperty('price_gbp');
    expect(servedListing).not.toHaveProperty('seller_id');
    expect(servedListing).not.toHaveProperty('created_at');
  });

  it('projects primary-image geometry for the masonry grid', async () => {
    const state = makeState({ listings: [listing('wire_2')] });
    const body = await serve(await buildApp(state));
    const served = body.items.find((item) => item.listing.id === 'wire_2');
    expect(served).toBeDefined();
    expect(served!.listing.mediaWidth).toBe(800);
    expect(served!.listing.mediaHeight).toBe(1000);
    expect(served!.listing.mediaAspectRatio).toBe(0.8);
  });

  it('omits mediaAspectRatio when image geometry is unknown', async () => {
    const state = makeState({
      listings: [listing('wire_3', { media_width: null, media_height: null })],
    });
    const body = await serve(await buildApp(state));
    const served = body.items.find((item) => item.listing.id === 'wire_3');
    expect(served).toBeDefined();
    expect(served!.listing.mediaWidth).toBeNull();
    expect(served!.listing.mediaAspectRatio).toBeNull();
  });
});

describe('S21-03 — mutate route retracts committed hides atomically', () => {
  async function runMutation(direction: string) {
    const app = Fastify();
    const calls: { text: string; params: unknown[] | undefined }[] = [];
    const client = {
      query: vi.fn(async (text: string, params?: unknown[]) => {
        calls.push({ text, params });
        if (text.includes('FROM user_intent_versions')) {
          return resultOf([{ intent_version: '3' }]);
        }
        if (text.includes('INSERT INTO user_intent_mutations')) {
          return resultOf([{ mutation_id: '42' }]);
        }
        return resultOf([]);
      }),
      release: vi.fn(),
    };
    const db = {
      query: vi.fn(async () => resultOf([])),
      connect: vi.fn(async () => client),
    };
    registerRecommendationIntentRoutes({
      app,
      db: db as unknown as Pool,
      redis: makeRedis(),
      resolveAuthenticatedUserId: (_r: FastifyRequest, requested?: string) =>
        requested ?? 'user_1',
    });
    await app.ready();
    const response = await app.inject({
      method: 'POST',
      url: '/recommendations/intent/user_1/mutate',
      payload: {
        idempotencyKey: `undo-${direction}-1`,
        scope: 'item',
        targetId: 'hidden_1',
        targetLabel: 'Listing hidden_1',
        direction,
        source: 'feed_action',
      },
    });
    expect(response.statusCode).toBe(200);
    await app.close();
    return calls;
  }

  it.each(['usual', 'add'])(
    'item-scope %s deletes committed not_interested rows inside the mutation transaction',
    async (direction) => {
      const calls = await runMutation(direction);
      const deleteCall = calls.find((call) =>
        call.text.includes('DELETE FROM interactions'),
      );
      expect(deleteCall).toBeDefined();
      expect(deleteCall!.text).toContain("action = 'not_interested'");
      expect(deleteCall!.text).not.toContain('report_content');
      expect(deleteCall!.params).toEqual(['user_1', 'hidden_1']);
      // Ordering: BEGIN → … → INSERT mutation → DELETE hides → COMMIT.
      const insertIdx = calls.findIndex((c) =>
        c.text.includes('INSERT INTO user_intent_mutations'),
      );
      const deleteIdx = calls.findIndex((c) =>
        c.text.includes('DELETE FROM interactions'),
      );
      const commitIdx = calls.findIndex((c) => c.text.trim() === 'COMMIT');
      expect(insertIdx).toBeGreaterThan(-1);
      expect(deleteIdx).toBeGreaterThan(insertIdx);
      expect(commitIdx).toBeGreaterThan(deleteIdx);
    },
  );

  it.each(['exclude', 'less', 'more', 'remove'])(
    'item-scope %s does not retract interaction rows',
    async (direction) => {
      const calls = await runMutation(direction);
      expect(
        calls.find((call) => call.text.includes('DELETE FROM interactions')),
      ).toBeUndefined();
    },
  );
});

describe('S5 — item-to-item lineage reports the actual retrieval method', () => {
  it('maps helper methods to honest source labels', () => {
    expect(itemToItemSourceLabel(['pgvector_ann'])).toBe('item_to_item_ann');
    expect(itemToItemSourceLabel(['pgvector_exact'])).toBe('item_to_item_exact');
    expect(itemToItemSourceLabel(['bytea_exact_scan'])).toBe('item_to_item_fallback');
    // Mixed anchor fan-out reports the weakest method that actually ran.
    expect(
      itemToItemSourceLabel(['pgvector_ann', 'pgvector_exact']),
    ).toBe('item_to_item_exact');
    expect(
      itemToItemSourceLabel(['pgvector_ann', 'bytea_exact_scan']),
    ).toBe('item_to_item_fallback');
  });

  async function serveWithMethod(method: 'pgvector_ann' | 'pgvector_exact' | 'bytea_exact_scan') {
    vi.mocked(hasMediaEmbeddingVectorColumn).mockResolvedValue(true);
    vi.mocked(resolveServingEmbeddingLineage).mockResolvedValue({
      modelId: 'model_a',
      modelVersion: 'v1',
      preprocessingVersion: 'p1',
      dimensions: 512,
    });
    vi.mocked(nearestMediaEmbeddings).mockResolvedValue({
      hits: [
        {
          mediaAssetId: 'asset_1',
          modelId: 'model_a',
          modelVersion: 'v1',
          preprocessingVersion: 'p1',
          checksumSha256: 'abc',
          similarity: 0.9,
          distance: 0.1,
        },
      ],
      method,
      degraded: method !== 'pgvector_ann',
      ...(method === 'bytea_exact_scan' ? { degradedReason: 'dimension_mismatch' as const } : {}),
    });
    vi.mocked(mapNeighbourAssetsToListings).mockResolvedValue([
      { listingId: 'i2i_1', distance: 0.1 },
    ]);
    const state = makeState({
      listings: [listing('base_1')],
      interactions: [
        {
          ...hideInteraction('anchor_1', '2026-09-20T10:00:00.000Z'),
          action: 'save',
        },
      ],
      anchors: [{ embedding: anchorEmbedding(), dimensions: 512 }],
      i2iListings: [listing('i2i_1')],
    });
    const body = await serve(await buildApp(state));
    return { body, state };
  }

  it('pgvector_ann serves as item_to_item_ann', async () => {
    const { body, state } = await serveWithMethod('pgvector_ann');
    const sources = body.decision.diagnostics.retrieval_sources as Record<string, number>;
    expect(sources.item_to_item_ann).toBe(1);
    expect(sources.item_to_item_exact).toBeUndefined();
    expect(sources.item_to_item_fallback).toBeUndefined();
    // The impression row must stamp the same honest source.
    expect(state.impressionInserts.length).toBeGreaterThan(0);
    const i2iImpression = state.impressionInserts.find((params) => params[2] === 'i2i_1');
    expect(i2iImpression).toBeDefined();
    expect(i2iImpression![9]).toBe('item_to_item_ann');
  });

  it('an unindexed exact scan is reported as item_to_item_exact, never ANN', async () => {
    const { body, state } = await serveWithMethod('pgvector_exact');
    const sources = body.decision.diagnostics.retrieval_sources as Record<string, number>;
    expect(sources.item_to_item_exact).toBe(1);
    expect(sources.item_to_item_ann).toBeUndefined();
    const i2iImpression = state.impressionInserts.find((params) => params[2] === 'i2i_1');
    expect(i2iImpression![9]).toBe('item_to_item_exact');
    const i2iDiag = body.decision.diagnostics.item_to_item_retrieval as {
      methods: string[];
      source_label: string;
    };
    expect(i2iDiag.methods).toEqual(['pgvector_exact']);
    expect(i2iDiag.source_label).toBe('item_to_item_exact');
  });

  it('the bounded BYTEA scan is reported as item_to_item_fallback, never ANN', async () => {
    const { body, state } = await serveWithMethod('bytea_exact_scan');
    const sources = body.decision.diagnostics.retrieval_sources as Record<string, number>;
    expect(sources.item_to_item_fallback).toBe(1);
    expect(sources.item_to_item_ann).toBeUndefined();
    const i2iImpression = state.impressionInserts.find((params) => params[2] === 'i2i_1');
    expect(i2iImpression![9]).toBe('item_to_item_fallback');
    const i2iDiag = body.decision.diagnostics.item_to_item_retrieval as {
      methods: string[];
      degraded_reasons?: string[];
    };
    expect(i2iDiag.methods).toEqual(['bytea_exact_scan']);
    expect(i2iDiag.degraded_reasons).toEqual(['dimension_mismatch']);
  });
});

// R20 — feed pagination. The For You feed previously hard-stopped at a single
// 24-item slate with an "end of list" footer while every reference feed scrolls
// continuously. These cover the contract that makes the feed continuous: the
// window helper, the cursor serve, disjoint pages, and a truthful terminal state.
describe('For You feed pagination', () => {
  const poolSize = 40;

  function rankedPool(): ListingRow[] {
    return Array.from({ length: poolSize }, (_, index) =>
      // Interaction count varies so the deterministic fallback produces a
      // stable ranking; the assertions never depend on the specific order.
      listing(`page_${String(index).padStart(2, '0')}`, {
        interaction_count: String(100 - index),
      }),
    );
  }

  async function servePage(after: number, limit: number) {
    const state = makeState({ listings: rankedPool() });
    const app = await buildApp(state);
    try {
      const response = await app.inject({
        method: 'GET',
        url: `/recommendations/user_1?after=${after}&limit=${limit}`,
      });
      expect(response.statusCode).toBe(200);
      return {
        state,
        body: response.json() as {
          items: { listing: { id: string }; position: number }[];
          pagination: { hasMore: boolean; nextCursor: number; limit: number };
        },
      };
    } finally {
      await app.close();
    }
  }

  it('the window helper never invents hasMore and never serves past the window', async () => {
    const { applyRecommendationWindow } = await import('../routes/recommendations.js');
    const ranked = Array.from({ length: 30 }, (_, index) => index);

    const first = applyRecommendationWindow(ranked, 0, 10);
    expect(first.items).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(first.hasMore).toBe(true);

    const last = applyRecommendationWindow(ranked, 20, 10);
    expect(last.items).toEqual([20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
    // Ranked length (30) is not greater than 20 + 10 → honest end of feed.
    expect(last.hasMore).toBe(false);

    const past = applyRecommendationWindow(ranked, 30, 10);
    expect(past.items).toEqual([]);
    expect(past.hasMore).toBe(false);
  });

  it('pages the served feed through a real cursor with no overlap and a truthful end', async () => {
    const first = await servePage(0, 24);
    expect(first.body.items).toHaveLength(24);
    expect(first.body.pagination.hasMore).toBe(true);
    expect(first.body.pagination.nextCursor).toBe(24);
    expect(first.body.pagination.limit).toBe(24);
    expect(first.body.items.map((item) => item.position)).toEqual(
      Array.from({ length: 24 }, (_, index) => index + 1),
    );
    // Media is projected for the served page only, not the full ranked pool.
    expect(first.state.mediaQueries).toHaveLength(1);
    expect(first.state.mediaQueries[0]).toHaveLength(24);

    const second = await servePage(first.body.pagination.nextCursor, 24);
    const firstIds = new Set(first.body.items.map((item) => item.listing.id));
    const secondIds = second.body.items.map((item) => item.listing.id);
    expect(second.body.items).toHaveLength(poolSize - 24);
    expect(secondIds.every((id) => !firstIds.has(id))).toBe(true);
    // Positions continue the global ranking rather than restarting.
    expect(second.body.items[0].position).toBe(25);
    // Only 40 candidates were ranked: the feed honestly reports an end.
    expect(second.body.pagination.hasMore).toBe(false);
    expect(second.body.pagination.nextCursor).toBe(poolSize);

    const ids = new Set([...firstIds, ...secondIds]);
    expect(ids.size).toBe(poolSize);
  });

  it('a cursor past the ranked pool serves an empty page and reports no more', async () => {
    const beyond = await servePage(poolSize + 5, 24);
    expect(beyond.body.items).toHaveLength(0);
    expect(beyond.body.pagination.hasMore).toBe(false);
    // Nothing served → no media batch issued at all.
    expect(beyond.state.mediaQueries).toHaveLength(0);
  });

  it('keeps the default single-serve behaviour when no cursor is sent', async () => {
    const state = makeState({ listings: rankedPool() });
    const app = await buildApp(state);
    try {
      const response = await app.inject({ method: 'GET', url: '/recommendations/user_1' });
      expect(response.statusCode).toBe(200);
      const body = response.json() as {
        items: unknown[];
        pagination: { hasMore: boolean; nextCursor: number };
      };
      // Unchanged page size; the additive field simply reports that more exists.
      expect(body.items).toHaveLength(24);
      expect(body.pagination.hasMore).toBe(true);
      expect(body.pagination.nextCursor).toBe(24);
    } finally {
      await app.close();
    }
  });
});
