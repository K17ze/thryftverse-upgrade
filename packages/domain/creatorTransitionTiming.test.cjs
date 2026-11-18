'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  CREATOR_TRANSITION_TIMING,
  resolveCreatorTransitionWindowMs,
  creatorBoundaryWindowMs,
} = require('./creatorTransitionTiming.js');

// ── Window resolution semantics (mirror native resolveTransitionDurationMs) ──

test('unknown and empty transition ids resolve to a zero window', () => {
  assert.equal(resolveCreatorTransitionWindowMs(undefined), 0);
  assert.equal(resolveCreatorTransitionWindowMs(null), 0);
  assert.equal(resolveCreatorTransitionWindowMs(''), 0);
  assert.equal(resolveCreatorTransitionWindowMs('not-a-transition'), 0);
});

test('presets resolve to their declared default window', () => {
  assert.equal(resolveCreatorTransitionWindowMs('fade'), 300);
  assert.equal(resolveCreatorTransitionWindowMs('zoom'), 300);
  assert.equal(resolveCreatorTransitionWindowMs('rock'), 700);
  assert.equal(resolveCreatorTransitionWindowMs('cut'), 0);
});

test('authored overrides win but clamp into the preset bounds', () => {
  assert.equal(resolveCreatorTransitionWindowMs('fade', 500), 500);
  assert.equal(resolveCreatorTransitionWindowMs('fade', 50), 120);
  assert.equal(resolveCreatorTransitionWindowMs('fade', 9000), 1500);
  assert.equal(resolveCreatorTransitionWindowMs('flash', 1500), 1000);
  assert.equal(resolveCreatorTransitionWindowMs('jump-cut', 1400), 1200);
});

test('non-finite overrides fall back to the preset default', () => {
  assert.equal(resolveCreatorTransitionWindowMs('fade', Number.NaN), 300);
  assert.equal(resolveCreatorTransitionWindowMs('fade', Number.POSITIVE_INFINITY), 300);
  assert.equal(resolveCreatorTransitionWindowMs('fade', '500'), 300);
});

// ── Boundary rule (mirror native effectiveBoundaryWindowMs / xfade chain) ──

test('a fitting boundary consumes its window as overlap', () => {
  assert.equal(creatorBoundaryWindowMs({
    transitionId: 'fade', transitionDurationMs: 500,
    accumulatedOutputMs: 5000, incomingSpanMs: 5000,
  }), 500);
});

test('edge-touching windows degrade to a cut on both sides', () => {
  // rock's window (700 default, 1500 max) can reach a 1000ms span edge.
  assert.equal(creatorBoundaryWindowMs({
    transitionId: 'rock', transitionDurationMs: 1500,
    accumulatedOutputMs: 1000, incomingSpanMs: 9000,
  }), 0);
  assert.equal(creatorBoundaryWindowMs({
    transitionId: 'rock', transitionDurationMs: 1500,
    accumulatedOutputMs: 9000, incomingSpanMs: 1000,
  }), 0);
});

test('cut and unknown boundaries never consume time', () => {
  assert.equal(creatorBoundaryWindowMs({
    transitionId: 'cut', accumulatedOutputMs: 5000, incomingSpanMs: 5000,
  }), 0);
  assert.equal(creatorBoundaryWindowMs({
    transitionId: 'not-a-transition', accumulatedOutputMs: 5000, incomingSpanMs: 5000,
  }), 0);
});

// ── Three-surface parity gate ────────────────────────────────────────
// The native editor table and the backend export table carry render specs
// alongside the timing windows. Parse both and fail on ANY drift from the
// canonical domain table — a window must mean the same thing in authoring,
// web preview, and export. GAP-EDIT-01 (.flagship/editor-creator-audit.md).

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function extractTimingTable(relativePath) {
  const src = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
  const table = {};
  const entryRe = /^\s*(?:'([^']+)'|([A-Za-z-]+)):\s*\{([\s\S]*?)\n  \},?/gm;
  let match;
  while ((match = entryRe.exec(src)) !== null) {
    const id = match[1] || match[2];
    const body = match[3];
    const d = body.match(/durationMs:\s*(\d+)/);
    const min = body.match(/minDurationMs:\s*(\d+)/);
    const max = body.match(/maxDurationMs:\s*(\d+)/);
    if (d && min && max) {
      table[id] = { durationMs: Number(d[1]), minDurationMs: Number(min[1]), maxDurationMs: Number(max[1]) };
    }
  }
  return table;
}

const SURFACES = [
  ['native', 'frontend/modules/thryft-media-export/src/transitionGraph.ts'],
  ['backend', 'backend/api/src/lib/media/transitionGraph.ts'],
];

for (const [surface, relativePath] of SURFACES) {
  test(`${surface} transition timing table matches the canonical domain contract`, () => {
    const table = extractTimingTable(relativePath);
    const domainIds = Object.keys(CREATOR_TRANSITION_TIMING).sort();
    const surfaceIds = Object.keys(table).sort();
    assert.deepEqual(surfaceIds, domainIds,
      `${surface} transition id set drifted from packages/domain/creatorTransitionTiming.js`);
    for (const id of domainIds) {
      assert.deepEqual(table[id], CREATOR_TRANSITION_TIMING[id],
        `${surface} timing window for '${id}' drifted from the canonical contract`);
    }
  });
}

test('the canonical table covers the full authored grammar (51 presets)', () => {
  assert.equal(Object.keys(CREATOR_TRANSITION_TIMING).length, 51);
  for (const window of Object.values(CREATOR_TRANSITION_TIMING)) {
    assert.ok(window.minDurationMs <= window.durationMs, 'default below min bound');
    assert.ok(window.durationMs <= window.maxDurationMs, 'default above max bound');
  }
});