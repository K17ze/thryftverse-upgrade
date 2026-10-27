/**
 * useSmartGuides.test.ts — the alignment model, without a device.
 *
 * Guides are the feedback a compositor trusts: if a line says "your edge is on
 * that edge", it must be true at that moment. Two failure modes are pinned
 * here because both were live in this app's editor:
 *   1. computing a resizing layer's own edges from `layer.scale` — which only
 *      changes when a transform commits — so the lines describe the box the
 *      user already left behind while sizing text or an image;
 *   2. drawing a guide twice because two of the layer's own edges matched the
 *      same target line.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { CreatorLayer } from '../../core/projectStore/composition';
import {
  layerEdges,
  matchAlignmentGuides,
  siblingEdgeTargets } from './useSmartGuides';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
const layer = (fields: Partial<CreatorLayer>) => fields as CreatorLayer;

describe('siblingEdgeTargets — the lines the editor is allowed to draw', () => {
  it('turns each sibling into its edge and centre positions in canvas pixels', () => {
    const targets = siblingEdgeTargets(
      [layer({ x: 0.5, y: 0.25, width: 0.2, height: 0.1, scale: 1 })],
      1000,
      800,
    );
    expect(targets.x).toEqual([400, 500, 600]);
    expect(targets.y).toEqual([160, 200, 240]);
  });

  it('follows a sibling scale, so guides track what is actually on canvas', () => {
    const targets = siblingEdgeTargets([layer({ x: 0.5, y: 0.5, width: 0.2, height: 0.1, scale: 2 })], 1000, 800);
    expect(targets.x).toEqual([300, 500, 700]);
  });
});

describe('matchAlignmentGuides — the match, not the guess', () => {
  const targets = { x: [220, 500], y: [100, 400] };

  it('reports the target line a layer edge is sitting on', () => {
    const guides = matchAlignmentGuides(layerEdges(170, 80, 50, 20), targets);
    expect(guides.vertical).toEqual([220]);
    expect(guides.horizontal).toEqual([100]);
  });

  it('stays silent outside the capture band', () => {
    const guides = matchAlignmentGuides(layerEdges(160, 70, 50, 20), targets);
    expect(guides.vertical).toEqual([]);
    expect(guides.horizontal).toEqual([]);
  });

  it('draws the line once even when two siblings produce the same target', () => {
    const guides = matchAlignmentGuides(
      layerEdges(500, 400, 100, 100),
      { x: [500, 500], y: [400, 400] },
    );
    expect(guides.vertical).toEqual([500]);
    expect(guides.horizontal).toEqual([400]);
  });

  it('measures a resized layer by the scale it has now, not the one it committed with', () => {
    // A text block being dragged down by a corner handle: its half-width goes
    // from 50px to 42px, which puts its right edge exactly on the 212px line a
    // sibling sits on. While the finger is down, `layer.scale` is still the
    // pre-gesture value, so the committed box matches nothing.
    const targets = { x: [212], y: [] };
    const committed = matchAlignmentGuides(layerEdges(170, 80, 50, 20), targets);
    const live = matchAlignmentGuides(layerEdges(170, 80, 50 * 0.84, 20), targets);
    expect(committed.vertical).toEqual([]);
    expect(live.vertical).toEqual([212]);
  });
});

describe('the guide model is fed live transform values', () => {
  it('computes the layer box from the scale the gesture is writing', () => {
    const source = read('./useSmartGuides.ts');
    expect(source).toMatch(/scale: scaleSV\.value/);
    expect(source).toMatch(/const halfWidth = \(layer\.width \* canvasWidth \/ 2\) \* live\.scale/);
    // The defect this replaced: the layer's committed scale as the source of truth.
    expect(source).not.toMatch(/layer\.scale \*/);
    expect(source).toMatch(/re-evaluates|scaleSV/);
  });

  it('is supplied the live scale by the renderer that owns the gesture', () => {
    const renderer = read('./LayerRenderer.tsx');
    expect(renderer).toMatch(/useSmartGuides\(\{[\s\S]{0,260}scaleSV,\n\s*onGuidesChange,/);
  });
});
