'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  DEFAULT_CREATOR_FPS,
  resolveCreatorFps,
  resolveCreatorFrameDurationMs,
  resolveCreatorCanvasFps,
  quantizeCreatorTimelineDeltaMs,
} = require('./creatorTimelineTimebase.js');

test('uses the document default frame rate for missing and invalid values', () => {
  assert.equal(DEFAULT_CREATOR_FPS, 30);
  for (const fps of [undefined, 0, 121, Number.NaN, '24']) {
    assert.equal(resolveCreatorFps(fps), 30);
  }
});

test('uses the default FPS for malformed legacy canvas values', () => {
  for (const canvas of [undefined, null, 'canvas', [], {}, { fps: null }, { fps: '24' }, { fps: 121 }]) {
    assert.equal(resolveCreatorCanvasFps(canvas), DEFAULT_CREATOR_FPS);
  }
  assert.equal(resolveCreatorCanvasFps({ fps: 24 }), 24);
});

test('quantizes positive and negative timeline deltas to the project frame grid', () => {
  assert.equal(resolveCreatorFrameDurationMs(30), 1000 / 30);
  assert.equal(quantizeCreatorTimelineDeltaMs(20, 30), 1000 / 30);
  assert.equal(quantizeCreatorTimelineDeltaMs(-20, 30), -1000 / 30);
  assert.equal(quantizeCreatorTimelineDeltaMs(22, 24), 1000 / 24);
});

test('non-finite edits are inert', () => {
  assert.equal(quantizeCreatorTimelineDeltaMs(Number.NaN, 30), 0);
  assert.equal(quantizeCreatorTimelineDeltaMs(Number.POSITIVE_INFINITY, 30), 0);
});

test('native trim commits and browser pointer/keyboard edits use this same timebase', () => {
  const root = path.resolve(__dirname, '..', '..');
  const native = fs.readFileSync(path.join(root, 'frontend/src/creator/poster/useClipOps.ts'), 'utf8');
  const browser = fs.readFileSync(path.join(root, 'web/src/components/create/CanonicalTimeline.tsx'), 'utf8');
  assert.match(native, /quantizeCreatorTimelineDeltaMs\(op\.deltaMs, document\.canvas\.fps\)/);
  assert.match(browser, /quantizeCreatorTimelineDeltaMs\(requestedDuration, canvasFps\)/);
  assert.match(browser, /quantizeCreatorTimelineDeltaMs\(range\.startMs, canvasFps\)/);
  assert.match(browser, /resolveCreatorFrameDurationMs\(fps\)/);
});
