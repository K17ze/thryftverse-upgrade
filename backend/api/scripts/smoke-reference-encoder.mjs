#!/usr/bin/env node
/**
 * W30-E — Smoke test for the reference image-embedding server.
 *
 * Two modes:
 *   - Self-contained (default): spawns scripts/reference-encoder-server.mjs on
 *     an ephemeral port with a test bearer token, exercises the contract, and
 *     kills the child on exit.
 *   - External: set REFERENCE_ENCODER_URL (and REFERENCE_ENCODER_TOKEN if the
 *     target requires it) to smoke a server that is already running — e.g.
 *     `npm run encoder:reference` in another shell.
 *
 * Validates the W28-E encoder contract exactly as
 * HttpImageEmbeddingEncoder (src/lib/mediaEmbeddings.ts) consumes it:
 *   POST {image_base64, model_id, model_version, preprocessing_version}
 *     → 200 { embedding: number[], dimensions: number }
 *   embedding.length === dimensions === declared dims (512 default)
 *   every component finite; L2 norm ≈ 1; deterministic on identical bytes.
 *
 * Usage: node scripts/smoke-reference-encoder.mjs
 */

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const serverScript = join(apiRoot, 'scripts', 'reference-encoder-server.mjs');

const EXTERNAL_URL = (process.env.REFERENCE_ENCODER_URL ?? '').trim() || null;
const TOKEN = (process.env.REFERENCE_ENCODER_TOKEN ?? 'smoke-token').trim();
const EXPECTED_DIMS = Number(process.env.REFERENCE_ENCODER_DIMENSIONS ?? 512);

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERT_FAIL: ${message}`);
  }
}

/** Deterministic pseudo-image bytes (LCG) — two distinct fixtures. */
function fakeImageBytes(seed, size = 8192) {
  const buf = Buffer.alloc(size);
  let state = seed >>> 0;
  for (let i = 0; i < size; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    buf[i] = (state >>> 16) & 0xff;
  }
  // Give it a plausible JPEG magic prefix — content is still raw bytes.
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

async function postEmbed(url, imageBytes, { token, omitLineage } = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      image_base64: imageBytes.toString('base64'),
      ...(omitLineage
        ? {}
        : {
            model_id: 'reference-byte-features',
            model_version: 'v1',
            preprocessing_version: 'v1',
          }),
    }),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function postRaw(url, rawBody, token) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: rawBody,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

function l2Norm(vector) {
  let sum = 0;
  for (const v of vector) {
    sum += v * v;
  }
  return Math.sqrt(sum);
}

/** Spawn the server on an ephemeral port; resolve with its advertised URL. */
function startServer() {
  const child = spawn(process.execPath, [serverScript], {
    env: {
      ...process.env,
      REFERENCE_ENCODER_PORT: '0',
      REFERENCE_ENCODER_HOST: '127.0.0.1',
      REFERENCE_ENCODER_TOKEN: TOKEN,
      REFERENCE_ENCODER_DIMENSIONS: String(EXPECTED_DIMS),
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('server did not report listening within 10s'));
    }, 10_000);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const line = buffer
        .split('\n')
        .find((l) => l.includes('reference_encoder_listening'));
      if (line) {
        clearTimeout(timer);
        const info = JSON.parse(line);
        resolve({ url: info.url, child });
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early (code ${code})`));
    });
  });
}

async function run() {
  console.log('REFERENCE_ENCODER_SMOKE_START');

  let url = EXTERNAL_URL;
  let child = null;
  if (!url) {
    const started = await startServer();
    url = started.url;
    child = started.child;
    console.log('SERVER_SPAWNED', url);
  } else {
    console.log('SERVER_EXTERNAL', url);
  }

  try {
    const imageA = fakeImageBytes(0xC0FFEE);
    const imageB = fakeImageBytes(0xBADC0DE);
    const embedUrl = `${url}/embed`;

    // 1. Auth enforcement (only meaningful for the spawned/token-configured
    //    server — skipped for external URLs that may not require a token).
    if (!EXTERNAL_URL) {
      const unauth = await postEmbed(embedUrl, imageA);
      assert(unauth.status === 401, `expected 401 without token, got ${unauth.status}`);
      console.log('AUTH_REJECT_OK');
    }

    // 2. Happy path — contract shape.
    const res1 = await postEmbed(embedUrl, imageA, { token: TOKEN });
    assert(res1.status === 200, `expected 200, got ${res1.status}: ${JSON.stringify(res1.json)}`);
    const { embedding, dimensions } = res1.json;
    assert(Array.isArray(embedding), 'embedding is not an array');
    assert(embedding.length === EXPECTED_DIMS,
      `embedding length ${embedding.length} !== ${EXPECTED_DIMS}`);
    assert(dimensions === EXPECTED_DIMS,
      `dimensions ${dimensions} !== ${EXPECTED_DIMS}`);
    assert(embedding.every((v) => Number.isFinite(v)),
      'embedding contains non-finite values');
    const norm = l2Norm(embedding);
    assert(Math.abs(norm - 1) < 1e-6, `L2 norm ${norm} not ≈ 1`);
    console.log('EMBED_OK', { dims: embedding.length, l2Norm: norm });

    // 3. Determinism — identical bytes → identical vector.
    const res2 = await postEmbed(embedUrl, imageA, { token: TOKEN });
    assert(res2.status === 200, 'repeat POST failed');
    assert(
      JSON.stringify(res2.json.embedding) === JSON.stringify(embedding),
      'encoder is not deterministic on identical bytes',
    );
    console.log('DETERMINISM_OK');

    // 4. Sensitivity — different bytes → different vector.
    const res3 = await postEmbed(embedUrl, imageB, { token: TOKEN });
    assert(res3.status === 200, 'second image POST failed');
    assert(
      JSON.stringify(res3.json.embedding) !== JSON.stringify(embedding),
      'different inputs produced identical embeddings',
    );
    console.log('SENSITIVITY_OK');

    // 5. Lineage fields omitted — server is lineage-fixed, still 200.
    const res4 = await postEmbed(embedUrl, imageA, { token: TOKEN, omitLineage: true });
    assert(res4.status === 200, `expected 200 without lineage fields, got ${res4.status}`);
    console.log('LINEAGE_TOLERANT_OK');

    // 6. Failure modes — honest 4xx, never a fabricated vector.
    const badJson = await postRaw(embedUrl, '{not-json', TOKEN);
    assert(badJson.status === 400, `expected 400 on invalid JSON, got ${badJson.status}`);
    const missing = await postRaw(embedUrl, '{}', TOKEN);
    assert(missing.status === 400, `expected 400 on missing image_base64, got ${missing.status}`);
    const empty = await postRaw(
      embedUrl,
      JSON.stringify({ image_base64: '' }),
      TOKEN,
    );
    assert(empty.status === 400, `expected 400 on empty image_base64, got ${empty.status}`);
    console.log('FAIL_CLOSED_OK');

    // 7. Health endpoint.
    const health = await fetch(`${url}/health`);
    assert(health.status === 200, `health returned ${health.status}`);
    console.log('HEALTH_OK');

    console.log('REFERENCE_ENCODER_SMOKE_PASS');
  } finally {
    if (child) {
      child.kill('SIGTERM');
    }
  }
}

run().catch((err) => {
  console.error('REFERENCE_ENCODER_SMOKE_FAIL', err);
  process.exit(1);
});
