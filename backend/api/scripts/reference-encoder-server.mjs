#!/usr/bin/env node
/**
 * W30-E — Reference image-embedding server (staging/dev pipeline verification).
 *
 * ⚠️  NON-PRODUCTION WEAK BASELINE — HONEST LABELLING ⚠️
 *
 * This is a REAL encoder in the contract sense: it is deterministic, always
 * returns a finite vector of exactly the declared dimensionality, and similar
 * byte streams score nearer than dissimilar ones. It is NOT a quality model:
 * it extracts hand-rolled features from the *encoded file bytes* (no JPEG/PNG
 * decoding — zero-dependency raw byte math), so it captures byte-level
 * similarity, not semantic image content. It exists so the W28-E encoder leg
 * (registerImageEncoder seam + HttpImageEmbeddingEncoder env adapter +
 * media_embedding worker + POST /visual-search query leg) can be exercised
 * end-to-end in staging/dev with a truthful, dimension-correct vector.
 *
 * Production replacement: a CLIP-class image encoder (SigLIP/CLIP family)
 * behind the exact same wire contract — swap VISUAL_EMBEDDING_SERVICE_URL and
 * the model lineage env vars; no API code changes required.
 *
 * Wire contract (mirrored byte-for-byte from
 * src/lib/mediaEmbeddings.ts — HttpImageEmbeddingEncoder):
 *
 *   POST <VISUAL_EMBEDDING_SERVICE_URL>            (any path is accepted)
 *   headers: content-type: application/json
 *            authorization: Bearer <token>         (required when
 *                                                 REFERENCE_ENCODER_TOKEN set)
 *   body: {
 *     image_base64: string,                        — raw image bytes, base64
 *     model_id: string,                            — echoed lineage (ignored:
 *     model_version: string,                          this server has one
 *     preprocessing_version: string                   fixed lineage by design)
 *   }
 *   → 200 { "embedding": number[], "dimensions": number }
 *      embedding: finite floats, length === dimensions, L2-normalised.
 *   → 400 { "error": string }   malformed JSON / missing or empty image_base64
 *   → 401 { "error": "unauthorized" }   when REFERENCE_ENCODER_TOKEN is set
 *                                      and the bearer token does not match
 *   → 413 { "error": "payload_too_large" }
 *   GET /health → 200 { status, encoder, dimensions }
 *
 * Feature recipe (deterministic, 512-dim canonical):
 *   leg A (256 dims) "downsampled perceptual hash": sample 1024 evenly-spaced
 *     bytes into a 32×32 luma-proxy grid, reduce to 16×16 block means,
 *     express each block as its deviation from the global mean (÷255).
 *   leg B (256 dims) "colour-histogram surrogate": the 256-bin byte-value
 *     histogram minus the uniform baseline (1/256).
 *   packed to `dimensions` by deterministic index mapping, then L2-normalised.
 *
 * Env:
 *   REFERENCE_ENCODER_PORT        listen port (default 4700; 0 = ephemeral)
 *   REFERENCE_ENCODER_HOST        bind host (default 127.0.0.1)
 *   REFERENCE_ENCODER_TOKEN       optional bearer token clients must send
 *   REFERENCE_ENCODER_DIMENSIONS  output dims (default 512 — matches the
 *                                 pgvector column vector(512))
 *
 * Run:   npm run encoder:reference
 * Smoke: node scripts/smoke-reference-encoder.mjs
 */

import http from 'node:http';

const PORT = Number(process.env.REFERENCE_ENCODER_PORT ?? 4700);
const HOST = (process.env.REFERENCE_ENCODER_HOST ?? '127.0.0.1').trim();
const TOKEN = (process.env.REFERENCE_ENCODER_TOKEN ?? '').trim() || null;
const DIMENSIONS_RAW = Number(process.env.REFERENCE_ENCODER_DIMENSIONS ?? 512);
const DIMENSIONS =
  Number.isInteger(DIMENSIONS_RAW) && DIMENSIONS_RAW > 0 ? DIMENSIONS_RAW : 512;

/** base64 of a 50 MB image is ~67 MB — cap the JSON body generously above it. */
const MAX_BODY_BYTES = 100 * 1024 * 1024;

// ── Feature extraction (raw byte math, deterministic) ────────────────────────

const HASH_GRID = 32; // 32×32 sampled luma-proxy grid (1024 samples)
const HASH_CELLS = 16; // 16×16 block means → 256 dims
const HIST_BINS = 256; // byte-value histogram → 256 dims
const CANONICAL_DIMS = HASH_CELLS * HASH_CELLS + HIST_BINS; // 512

function canonicalFeatures(bytes) {
  const len = bytes.length;

  // Leg A: 16×16 block means over a 32×32 evenly-sampled byte grid,
  // expressed as deviation from the global sample mean.
  const sampled = new Float64Array(HASH_GRID * HASH_GRID);
  let globalSum = 0;
  for (let i = 0; i < sampled.length; i++) {
    const v = bytes[Math.floor((i * len) / sampled.length)];
    sampled[i] = v;
    globalSum += v;
  }
  const globalMean = globalSum / sampled.length;
  const blockLeg = new Float64Array(HASH_CELLS * HASH_CELLS);
  const cellSize = HASH_GRID / HASH_CELLS; // 2
  for (let cy = 0; cy < HASH_CELLS; cy++) {
    for (let cx = 0; cx < HASH_CELLS; cx++) {
      let sum = 0;
      for (let dy = 0; dy < cellSize; dy++) {
        for (let dx = 0; dx < cellSize; dx++) {
          sum += sampled[(cy * cellSize + dy) * HASH_GRID + (cx * cellSize + dx)];
        }
      }
      blockLeg[cy * HASH_CELLS + cx] =
        (sum / (cellSize * cellSize) - globalMean) / 255;
    }
  }

  // Leg B: byte-value histogram minus the uniform baseline.
  const counts = new Float64Array(HIST_BINS);
  for (let i = 0; i < len; i++) {
    counts[bytes[i]] += 1;
  }
  const uniform = 1 / HIST_BINS;
  const histLeg = new Float64Array(HIST_BINS);
  for (let b = 0; b < HIST_BINS; b++) {
    histLeg[b] = counts[b] / len - uniform;
  }

  const canonical = new Float64Array(CANONICAL_DIMS);
  canonical.set(blockLeg, 0);
  canonical.set(histLeg, HASH_CELLS * HASH_CELLS);
  return canonical;
}

/** Deterministic index-mapping pack to `dimensions`, then L2-normalise. */
function embed(bytes) {
  const canonical = canonicalFeatures(bytes);
  const out = new Array(DIMENSIONS);
  for (let i = 0; i < DIMENSIONS; i++) {
    out[i] = canonical[Math.floor((i * CANONICAL_DIMS) / DIMENSIONS)];
  }
  let norm = 0;
  for (const v of out) {
    norm += v * v;
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < DIMENSIONS; i++) {
      out[i] /= norm;
    }
  }
  // A zero vector is a legal, honest output here — the API's serving guards
  // park zero-norm rows at status='placeholder' and never rank them.
  return out;
}

// ── HTTP plumbing (node:http only, zero dependencies) ────────────────────────

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('payload_too_large'), { code: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function authorised(req) {
  if (!TOKEN) {
    return true;
  }
  return req.headers.authorization === `Bearer ${TOKEN}`;
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') {
      sendJson(res, 200, {
        status: 'ok',
        encoder: 'reference-byte-features',
        dimensions: DIMENSIONS,
        note: 'NON-PRODUCTION weak baseline — pipeline verification only',
      });
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }
    if (!authorised(req)) {
      sendJson(res, 401, { error: 'unauthorized' });
      return;
    }

    const raw = await readBody(req);
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      sendJson(res, 400, { error: 'invalid_json' });
      return;
    }
    const imageBase64 = body?.image_base64;
    if (typeof imageBase64 !== 'string' || imageBase64.length === 0) {
      sendJson(res, 400, { error: 'missing_image_base64' });
      return;
    }
    const imageBytes = Buffer.from(imageBase64, 'base64');
    if (imageBytes.length === 0) {
      sendJson(res, 400, { error: 'empty_image' });
      return;
    }

    const vector = embed(imageBytes);
    sendJson(res, 200, { embedding: vector, dimensions: DIMENSIONS });
  } catch (err) {
    if (err?.code === 413) {
      sendJson(res, 413, { error: 'payload_too_large' });
      return;
    }
    sendJson(res, 500, { error: 'internal_error' });
  }
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  // Machine-readable line — the smoke test parses this to learn the port.
  console.log(
    JSON.stringify({
      event: 'reference_encoder_listening',
      url: `http://${HOST}:${address.port}`,
      dimensions: DIMENSIONS,
      tokenRequired: TOKEN !== null,
      label: 'NON-PRODUCTION weak baseline — pipeline verification only',
    }),
  );
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
