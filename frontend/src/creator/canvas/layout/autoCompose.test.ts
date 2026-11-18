import { describe, expect, it } from 'vitest';

import {
  autoCompose,
  clampCellGap,
  LAYOUT_DEFINITIONS,
  LOOK_CELL_GAP_DEFAULT,
  LOOK_CELL_GAP_MAX,
  LOOK_CELL_GAP_MIN,
} from './autoCompose';

const URIS2 = ['file:///a.jpg', 'file:///b.jpg'];
const URIS4 = ['file:///a.jpg', 'file:///b.jpg', 'file:///c.jpg', 'file:///d.jpg'];

describe('clampCellGap', () => {
  it('clamps into the slider range and repairs non-finite input', () => {
    expect(clampCellGap(LOOK_CELL_GAP_DEFAULT)).toBe(LOOK_CELL_GAP_DEFAULT);
    expect(clampCellGap(-1)).toBe(LOOK_CELL_GAP_MIN);
    expect(clampCellGap(9)).toBe(LOOK_CELL_GAP_MAX);
    expect(clampCellGap(Number.NaN)).toBe(LOOK_CELL_GAP_DEFAULT);
  });
});

describe('autoCompose cellGap', () => {
  it('reproduces authored geometry when no gap is supplied', () => {
    for (const id of Object.keys(LAYOUT_DEFINITIONS) as Array<keyof typeof LAYOUT_DEFINITIONS>) {
      const authored = LAYOUT_DEFINITIONS[id].computeTransforms(4, 320, 400);
      const defaulted = LAYOUT_DEFINITIONS[id].computeTransforms(4, 320, 400, LOOK_CELL_GAP_DEFAULT);
      // Guttered layouts derive from GAP — identical at the default.
      if (['grid', 'editorial', 'magazine', 'mosaic'].includes(id)) {
        expect(defaulted, id).toEqual(authored);
      }
    }
    // The full pipeline without options equals the explicit default gap
    // for the layouts that read it.
    const bare = autoCompose(URIS4, 320, 400);
    const explicit = autoCompose(URIS4, 320, 400, { cellGap: LOOK_CELL_GAP_DEFAULT });
    const bareGrid = bare.alternatives.find((l) => l.id === 'editorial')!;
    const explicitGrid = explicit.alternatives.find((l) => l.id === 'editorial')!;
    expect(explicitGrid.transforms).toEqual(bareGrid.transforms);
  });

  it('widens grid margins and gutters monotonically with spacing', () => {
    const tight = LAYOUT_DEFINITIONS.grid.computeTransforms(4, 320, 400, 0);
    const wide = LAYOUT_DEFINITIONS.grid.computeTransforms(4, 320, 400, 0.1);
    expect(tight[0].x).toBe(0); // zero gap → flush to the canvas edge
    expect(wide[0].x).toBeCloseTo(0.1, 6);
    // Cells shrink as the gutter grows.
    expect(wide[0].width).toBeLessThan(tight[0].width);
    // The inter-cell gutter equals the chosen spacing.
    expect(tight[1].x - (tight[0].x + tight[0].width)).toBeCloseTo(0, 6);
    expect(wide[1].x - (wide[0].x + wide[0].width)).toBeCloseTo(0.1, 6);
  });

  it('separates pair cells monotonically instead of inverting', () => {
    const flush = LAYOUT_DEFINITIONS.pair.computeTransforms(2, 320, 400, 0);
    const spaced = LAYOUT_DEFINITIONS.pair.computeTransforms(2, 320, 400, 0.1);
    // At zero spacing the two cells tile the canvas edge to edge.
    expect(flush[0].x).toBe(0);
    expect(flush[0].width).toBeCloseTo(0.5, 6);
    expect(flush[1].x).toBeCloseTo(0.5, 6);
    // More spacing → wider margins and a real gap between cells.
    const gap0 = flush[1].x - (flush[0].x + flush[0].width);
    const gap1 = spaced[1].x - (spaced[0].x + spaced[0].width);
    expect(gap0).toBeCloseTo(0, 6);
    expect(gap1).toBeCloseTo(0.1, 6);
  });

  it('keeps split-screen authored cells identical without an explicit gap', () => {
    const authored = LAYOUT_DEFINITIONS['split-screen'].computeTransforms(2, 320, 400);
    const defaulted = LAYOUT_DEFINITIONS['split-screen'].computeTransforms(2, 320, 400, 0.02);
    expect(defaulted).toEqual(authored);
    const flush = LAYOUT_DEFINITIONS['split-screen'].computeTransforms(2, 320, 400, 0);
    expect(flush[1].y).toBeCloseTo(0.5, 6); // no seam
  });

  it('leaves gutter-free layouts untouched by spacing', () => {
    for (const id of ['hero', 'scatter', 'stack', 'polaroid', 'minimal'] as const) {
      const a = LAYOUT_DEFINITIONS[id].computeTransforms(2, 320, 400, 0);
      const b = LAYOUT_DEFINITIONS[id].computeTransforms(2, 320, 400, LOOK_CELL_GAP_MAX);
      expect(b, id).toEqual(a);
    }
  });

  it('re-derives preview transforms at the chosen spacing through autoCompose', () => {
    const tight = autoCompose(URIS2, 320, 400, { cellGap: 0 });
    const wide = autoCompose(URIS2, 320, 400, { cellGap: LOOK_CELL_GAP_MAX });
    // Pair is the default for 2 assets.
    expect(tight.defaultLayout.id).toBe('pair');
    expect(wide.defaultLayout.transforms[0].width)
      .toBeLessThan(tight.defaultLayout.transforms[0].width);
  });
});
