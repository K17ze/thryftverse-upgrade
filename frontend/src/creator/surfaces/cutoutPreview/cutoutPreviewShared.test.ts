import { describe, expect, it } from 'vitest';
import { fitCutoutPreviewSize } from './cutoutPreviewShared';

describe('fitCutoutPreviewSize', () => {
  it('contains landscape and portrait sources without changing their aspect ratio', () => {
    expect(fitCutoutPreviewSize(4000, 2000, 360, 180)).toEqual({ width: 360, height: 180 });
    expect(fitCutoutPreviewSize(2000, 4000, 360, 180)).toEqual({ width: 90, height: 180 });
  });

  it('rejects unknown or invalid dimensions instead of inventing a brush coordinate basis', () => {
    expect(fitCutoutPreviewSize(0, 512, 360, 180)).toBeNull();
    expect(fitCutoutPreviewSize(512, Number.NaN, 360, 180)).toBeNull();
    expect(fitCutoutPreviewSize(512, 512, 0, 180)).toBeNull();
  });
});
