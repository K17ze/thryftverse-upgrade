import { describe, expect, it } from 'vitest';
import { categoryGridLayout } from './categoryGridLayout';

describe('category index grid geometry', () => {
  it.each([320, 360, 375, 390, 428, 590, 768, 900, 1200])(
    'fills the page keylines at %i dp without collapsing a column',
    (width) => {
      const layout = categoryGridLayout(width);
      const tileWidths = Array.from({ length: layout.columns }, (_, index) =>
        layout.tileWidthAt(index),
      );
      const occupiedWidth = tileWidths.reduce((sum, tileWidth) => sum + tileWidth, 0)
        + layout.gap * (layout.columns - 1)
        + layout.edge * 2;

      expect(layout.columns).toBeGreaterThanOrEqual(2);
      expect(tileWidths.every((tileWidth) => tileWidth > 0)).toBe(true);
      expect(occupiedWidth).toBe(width);
      expect(Math.max(...tileWidths) - Math.min(...tileWidths)).toBeLessThanOrEqual(1);
    },
  );

  it('keeps two authored category columns on compact phones and follows feed breakpoints', () => {
    expect(categoryGridLayout(375).columns).toBe(2);
    expect(categoryGridLayout(589).columns).toBe(2);
    expect(categoryGridLayout(590).columns).toBe(3);
    expect(categoryGridLayout(900).columns).toBe(4);
  });
});
