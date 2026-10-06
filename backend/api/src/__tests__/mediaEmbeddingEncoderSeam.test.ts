// W28-E — Encoder seam tests.
//
// Covers the registered-encoder interface added to lib/mediaEmbeddings.ts
// (in-process registration + env-configured HTTP adapter), the request-time
// path in lib/visualQueryEmbeddings.ts (encoder embed → lineage-matched
// ranking, with honest failure modes), and the worker's encoder dispatch
// (no encoder → honest no-op; real vector → 'ready'; zero vector → parked
// 'placeholder'; lineage mismatch → skip). No path may fabricate a vector.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The worker handler pulls in the DB pool, the SSRF-safe fetcher, and
// sharp — all mocked at their module seams so the handler runs in-process.
vi.mock('../db/pool.js', () => ({
  db: { query: vi.fn() },
  readDb: { query: vi.fn() },
  replicaConfigured: false,
}));
vi.mock('../lib/safeRemoteMediaFetch.js', () => ({
  safeFetchMediaBuffer: vi.fn(),
  fetchPinnedRemoteMedia: vi.fn(),
}));
vi.mock('sharp', () => ({
  default: () => ({
    metadata: async () => ({ width: 800, height: 600, format: 'jpeg' }),
  }),
}));

import { db } from '../db/pool.js';
import { safeFetchMediaBuffer } from '../lib/safeRemoteMediaFetch.js';
import {
  describeImageEncoder,
  mediaEmbeddingCoverageReport,
  registerImageEncoder,
  resolveImageEncoder,
  validateEncoderEmbedding,
  HttpImageEmbeddingEncoder,
  type ImageEmbeddingEncoder,
} from '../lib/mediaEmbeddings.js';
import { rankCandidatesByUploadEmbedding } from '../lib/visualQueryEmbeddings.js';
import { serialiseEmbedding } from '../workers/handlers/mediaEmbeddingUtils.js';
import { processMediaEmbeddingJob } from '../workers/handlers/mediaEmbeddingHandler.js';
import type { Queryable } from '../lib/autoFeedback.js';

const FAKE_IMAGE = Buffer.from('fake-jpeg-bytes');

const SERVING = {
  model_id: 'siglip2',
  model_version: 'v1',
  preprocessing_version: 'v1',
  dimensions: 4,
};

function makeEncoder(
  embedImpl: () => Promise<number[]> = async () => [1, 0, 0, 0],
  lineage = {
    modelId: 'siglip2',
    modelVersion: 'v1',
    preprocessingVersion: 'v1',
    dimensions: 4,
  },
): ImageEmbeddingEncoder & { embedImage: ReturnType<typeof vi.fn> } {
  return {
    name: 'test-encoder',
    lineage,
    embedImage: vi.fn(embedImpl),
  };
}

/** Queryable mock routing media_embeddings queries by SQL shape. */
function createEmbeddingDb(opts: {
  servingLineage?: object | null;
  checksumRows?: object[];
  bindings?: object[];
  scanRows?: object[];
}): Queryable & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn(async (text: string, _args?: unknown[]) => {
    if (text.includes('pg_attribute') || text.includes('pg_indexes')) {
      // pgvector capability probe → no column on this deploy.
      return { rows: [{ has_column: false, has_ann_index: false }] };
    }
    if (text.includes('LEFT JOIN model_artifacts')) {
      return { rows: opts.servingLineage === null ? [] : [opts.servingLineage ?? SERVING] };
    }
    if (text.includes('checksum_sha256 = $1')) {
      return { rows: opts.checksumRows ?? [] };
    }
    if (text.includes('FROM media_bindings')) {
      return { rows: opts.bindings ?? [] };
    }
    if (text.includes('ORDER BY generated_at DESC')) {
      return { rows: opts.scanRows ?? [] };
    }
    return { rows: [] };
  });
  return { query } as Queryable & { query: ReturnType<typeof vi.fn> };
}

const ENV_KEYS = [
  'VISUAL_EMBEDDING_SERVICE_URL',
  'VISUAL_EMBEDDING_SERVICE_TOKEN',
  'VISUAL_EMBEDDING_MODEL_ID',
  'VISUAL_EMBEDDING_MODEL_VERSION',
  'VISUAL_EMBEDDING_PREPROCESSING_VERSION',
  'VISUAL_EMBEDDING_DIMENSIONS',
  'VISUAL_EMBEDDING_TIMEOUT_MS',
] as const;

let unregister: (() => void) | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of ENV_KEYS) delete process.env[key];
  vi.mocked(safeFetchMediaBuffer).mockResolvedValue({
    buffer: FAKE_IMAGE,
    contentType: 'image/jpeg',
  });
  // Default handler db: no existing embedding, no pgvector column.
  vi.mocked(db.query).mockImplementation(async (text: string) => {
    if (String(text).includes('pg_attribute')) return { rows: [{ exists: false }] };
    return { rows: [] };
  });
});

afterEach(() => {
  unregister?.();
  unregister = null;
  for (const key of ENV_KEYS) delete process.env[key];
  vi.unstubAllGlobals();
});

// ── Encoder registry ─────────────────────────────────────────────────────────

describe('encoder registry', () => {
  it('resolves null when nothing is registered and no env is configured', () => {
    expect(resolveImageEncoder()).toBeNull();
    expect(describeImageEncoder().registered).toBe(false);
  });

  it('register → resolve → unregister roundtrip', () => {
    const encoder = makeEncoder();
    unregister = registerImageEncoder(encoder);
    expect(resolveImageEncoder()).toBe(encoder);
    const desc = describeImageEncoder();
    expect(desc.registered).toBe(true);
    expect(desc.source).toBe('registered');
    expect(desc.lineage?.modelId).toBe('siglip2');
    unregister();
    unregister = null;
    expect(resolveImageEncoder()).toBeNull();
  });

  it('rejects an invalid lineage at registration time', () => {
    expect(() =>
      registerImageEncoder(makeEncoder(async () => [1], {
        modelId: 'x',
        modelVersion: 'v1',
        preprocessingVersion: 'v1',
        dimensions: 0,
      })),
    ).toThrow('EMBEDDING_ENCODER_INVALID_LINEAGE');
  });
});

// ── HTTP encoder adapter ─────────────────────────────────────────────────────

describe('HttpImageEmbeddingEncoder', () => {
  const lineage = {
    modelId: 'siglip2',
    modelVersion: 'v1',
    preprocessingVersion: 'v1',
    dimensions: 4,
  };

  it('POSTs base64 + lineage and returns the validated vector', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ embedding: [0.5, 0.5, 0, 0], dimensions: 4 }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const encoder = new HttpImageEmbeddingEncoder({
      endpointUrl: 'https://ml.internal/embed-image',
      token: 'secret',
      lineage,
    });
    const vector = await encoder.embedImage(FAKE_IMAGE);

    expect(vector).toEqual([0.5, 0.5, 0, 0]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://ml.internal/embed-image');
    const body = JSON.parse(String(init.body));
    expect(body.model_id).toBe('siglip2');
    expect(typeof body.image_base64).toBe('string');
    expect((init.headers as Record<string, string>).authorization).toBe(
      'Bearer secret',
    );
  });

  it('throws on a non-2xx response — never fabricates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 501 })),
    );
    const encoder = new HttpImageEmbeddingEncoder({
      endpointUrl: 'https://ml.internal/embed-image',
      lineage,
    });
    await expect(encoder.embedImage(FAKE_IMAGE)).rejects.toThrow(
      'EMBEDDING_SERVICE_HTTP_501',
    );
  });

  it('throws on a malformed/mismatched embedding payload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ embedding: [1, 2] }), // wrong dims
      })),
    );
    const encoder = new HttpImageEmbeddingEncoder({
      endpointUrl: 'https://ml.internal/embed-image',
      lineage,
    });
    await expect(encoder.embedImage(FAKE_IMAGE)).rejects.toThrow(
      'EMBEDDING_ENCODER_BAD_DIMENSIONS',
    );
  });

  it('env configuration activates the seam without code changes', () => {
    process.env.VISUAL_EMBEDDING_SERVICE_URL = 'https://ml.internal/embed-image';
    process.env.VISUAL_EMBEDDING_MODEL_ID = 'siglip2';
    process.env.VISUAL_EMBEDDING_MODEL_VERSION = 'v1';
    process.env.VISUAL_EMBEDDING_DIMENSIONS = '4';
    const resolved = resolveImageEncoder();
    expect(resolved).not.toBeNull();
    expect(describeImageEncoder().source).toBe('env');
    // Partial config stays dormant.
    delete process.env.VISUAL_EMBEDDING_DIMENSIONS;
    expect(resolveImageEncoder()).toBeNull();
  });
});

// ── Request-time path (rankCandidatesByUploadEmbedding) ──────────────────────

describe('rankCandidatesByUploadEmbedding — encoder seam', () => {
  it('embeds the upload directly when a lineage-matched encoder is registered', async () => {
    const encoder = makeEncoder(async () => [1, 0, 0, 0]);
    unregister = registerImageEncoder(encoder);

    const dbMock = createEmbeddingDb({
      bindings: [{ media_asset_id: 'a1', listing_id: 'l1' }],
      scanRows: [
        {
          media_asset_id: 'a1',
          model_id: 'siglip2',
          model_version: 'v1',
          preprocessing_version: 'v1',
          checksum_sha256: 'abc',
          dimensions: 4,
          norm: 1,
          embedding: serialiseEmbedding([1, 0, 0, 0]),
        },
      ],
    });

    const result = await rankCandidatesByUploadEmbedding(
      dbMock,
      FAKE_IMAGE,
      ['l1'],
    );

    expect(encoder.embedImage).toHaveBeenCalledWith(FAKE_IMAGE);
    expect(result.status).toBe('scored');
    expect(result.queryVectorSource).toBe('encoder');
    expect(result.encoderStatus).toBe('used');
    expect(result.similarityByListing.get('l1')).toBeCloseTo(1);
    expect(result.method).toBe('bytea_exact_scan');
  });

  it('encoder lineage mismatch → never called, checksum fallback disclosed', async () => {
    const encoder = makeEncoder(async () => [1, 0, 0, 0], {
      modelId: 'other-model',
      modelVersion: 'v9',
      preprocessingVersion: 'v1',
      dimensions: 4,
    });
    unregister = registerImageEncoder(encoder);

    const dbMock = createEmbeddingDb({ checksumRows: [] });
    const result = await rankCandidatesByUploadEmbedding(
      dbMock,
      FAKE_IMAGE,
      ['l1'],
    );

    expect(encoder.embedImage).not.toHaveBeenCalled();
    expect(result.status).toBe('no_query_embedding');
    expect(result.encoderStatus).toBe('lineage_mismatch');
  });

  it('encoder failure → honest fallback to checksum anchor, encoderStatus failed', async () => {
    const encoder = makeEncoder(async () => {
      throw new Error('EMBEDDING_SERVICE_HTTP_503');
    });
    unregister = registerImageEncoder(encoder);

    const dbMock = createEmbeddingDb({ checksumRows: [] });
    const result = await rankCandidatesByUploadEmbedding(
      dbMock,
      FAKE_IMAGE,
      ['l1'],
    );

    expect(result.status).toBe('no_query_embedding');
    expect(result.encoderStatus).toBe('failed');
  });

  it('no encoder + byte-identical stored embedding → checksum_reuse still works', async () => {
    const checksumBytes = FAKE_IMAGE;
    const checksumHex = (
      await import('node:crypto')
    ).createHash('sha256').update(checksumBytes).digest('hex');
    const dbMock = createEmbeddingDb({
      checksumRows: [
        { embedding: serialiseEmbedding([0, 1, 0, 0]), dimensions: 4 },
      ],
      bindings: [{ media_asset_id: 'a1', listing_id: 'l1' }],
      scanRows: [
        {
          media_asset_id: 'a1',
          model_id: 'siglip2',
          model_version: 'v1',
          preprocessing_version: 'v1',
          checksum_sha256: checksumHex,
          dimensions: 4,
          norm: 1,
          embedding: serialiseEmbedding([0, 1, 0, 0]),
        },
      ],
    });

    const result = await rankCandidatesByUploadEmbedding(
      dbMock,
      FAKE_IMAGE,
      ['l1'],
    );

    expect(result.status).toBe('scored');
    expect(result.queryVectorSource).toBe('checksum_reuse');
    expect(result.encoderStatus).toBe('not_registered');
  });
});

// ── Worker dispatch (processMediaEmbeddingJob) ───────────────────────────────

describe('processMediaEmbeddingJob — encoder dispatch', () => {
  const job = {
    mediaAssetId: 'ma1',
    imageUrl: 'https://cdn.thryftverse.test/ma1.jpg',
    modelId: 'siglip2',
    modelVersion: 'v1',
    preprocessingVersion: 'v1',
  };

  function inserts(): unknown[][] {
    return vi
      .mocked(db.query)
      .mock.calls.filter((c) =>
        String(c[0]).includes('INSERT INTO media_embeddings'),
      ) as unknown[][];
  }

  it('no encoder → honest no-op, no row written', async () => {
    await processMediaEmbeddingJob(job);
    expect(inserts()).toHaveLength(0);
  });

  it('registered encoder writes a ready row under its declared lineage', async () => {
    unregister = registerImageEncoder(makeEncoder(async () => [0.5, 0.5, 0, 0]));
    await processMediaEmbeddingJob(job);

    expect(inserts()).toHaveLength(1);
    const args = inserts()[0][1] as unknown[];
    // Column order: …, quality_flags($8), status($9), norm($10).
    expect(args[8]).toBe('ready');
    expect(JSON.parse(String(args[7])).placeholder).toBe(false);
    expect(JSON.parse(String(args[7])).encoder).toBe('test-encoder');
  });

  it('a degenerate (zero-norm) encoder output is parked at placeholder, never ready', async () => {
    unregister = registerImageEncoder(makeEncoder(async () => [0, 0, 0, 0]));
    await processMediaEmbeddingJob(job);

    expect(inserts()).toHaveLength(1);
    const args = inserts()[0][1] as unknown[];
    expect(args[8]).toBe('placeholder');
  });

  it('encoder lineage mismatch → skip, no false-identity write', async () => {
    unregister = registerImageEncoder(
      makeEncoder(async () => [1, 0, 0, 0], {
        modelId: 'other-model',
        modelVersion: 'v9',
        preprocessingVersion: 'v1',
        dimensions: 4,
      }),
    );
    await processMediaEmbeddingJob(job);
    expect(inserts()).toHaveLength(0);
  });

  it('encoder throw propagates (BullMQ retry/DLQ owns the failure)', async () => {
    unregister = registerImageEncoder(
      makeEncoder(async () => {
        throw new Error('EMBEDDING_SERVICE_HTTP_500');
      }),
    );
    await expect(processMediaEmbeddingJob(job)).rejects.toThrow(
      'EMBEDDING_SERVICE_HTTP_500',
    );
    expect(inserts()).toHaveLength(0);
  });
});

// ── Coverage telemetry ───────────────────────────────────────────────────────

describe('mediaEmbeddingCoverageReport', () => {
  it('reports ready vs placeholder coverage honestly — placeholders never count as serving', async () => {
    const dbMock = {
      query: vi.fn(async (text: string) => {
        if (text.includes('FROM media_assets')) {
          return { rows: [{ total_assets: 10 }] };
        }
        if (text.includes('LEFT JOIN model_artifacts')) {
          return { rows: [] }; // no serving lineage — nothing ready
        }
        if (text.includes('COUNT(*) FILTER')) {
          return {
            rows: [
              {
                model_id: 'siglip2',
                model_version: 'v1',
                preprocessing_version: 'v1',
                dimensions: 4,
                embedding_count: 10,
                ready_count: 0,
                placeholder_count: 10,
              },
            ],
          };
        }
        return { rows: [] };
      }),
    } as unknown as Queryable;

    const report = await mediaEmbeddingCoverageReport(dbMock);
    expect(report.totalPublishedImageAssets).toBe(10);
    expect(report.lineages[0].coveragePct).toBe(100);
    // The honest number: a corpus of placeholder rows is 0% serving coverage.
    expect(report.lineages[0].readyCoveragePct).toBe(0);
    expect(report.servingLineage).toBeNull();
    expect(report.encoder.registered).toBe(false);
  });
});

// ── Vector validation ────────────────────────────────────────────────────────

describe('validateEncoderEmbedding', () => {
  const lineage = {
    modelId: 'm',
    modelVersion: 'v1',
    preprocessingVersion: 'v1',
    dimensions: 3,
  };
  it('accepts a finite vector of the declared length', () => {
    expect(() => validateEncoderEmbedding([1, 2, 3], lineage)).not.toThrow();
  });
  it('rejects wrong length and non-finite values', () => {
    expect(() => validateEncoderEmbedding([1, 2], lineage)).toThrow(
      'EMBEDDING_ENCODER_BAD_DIMENSIONS',
    );
    expect(() =>
      validateEncoderEmbedding([1, Number.NaN, 3], lineage),
    ).toThrow('EMBEDDING_ENCODER_NON_FINITE_VECTOR');
  });
});
