import { describe, expect, it } from 'vitest';
import {
  BAND_ORDER,
  bandFor,
  bandsFit,
  bandsFor,
  bandsOverlap,
  type CreatorBandOptions,
} from './creatorBands';

const VIEWPORTS = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 428, height: 926 },
] as const;

function options(width: number, height: number, insetsBottom: number, keyboardHeight = 0): CreatorBandOptions {
  return {
    insetsBottom,
    screenSafeArea: { width, height, top: 44, keyboardHeight },
  };
}

describe('creator dock bands', () => {
  it('keeps the measured mode offset and lifts the colliding library rail above it', () => {
    const input = options(390, 844, 34);
    const camera = bandFor('cameraBar', input);
    const library = bandFor('libraryRail', input);
    const mode = bandFor('modeSwitch', input);
    const upload = bandFor('uploadTray', input);

    expect(camera.offset).toBe(34);
    expect(camera.paddingBottom).toBe(50);
    expect(library.offset).toBe(203);
    expect(mode.offset).toBe(134);
    expect({ top: library.top, bottom: library.bottom }).toEqual({ top: 585, bottom: 641 });
    expect({ top: mode.top, bottom: mode.bottom }).toEqual({ top: 653, bottom: 710 });
    expect({ offset: upload.offset, top: upload.top, bottom: upload.bottom }).toEqual({ offset: 100, top: 94, bottom: 148 });
    expect(bandsOverlap(library, mode)).toBe(false);
  });

  it('orders bands monotonically from the camera bar upward', () => {
    for (const viewport of VIEWPORTS) {
      for (const insetsBottom of [0, 34]) {
        const bands = bandsFor(options(viewport.width, viewport.height, insetsBottom));
        for (let index = 1; index < BAND_ORDER.length; index += 1) {
          const lower = bands[BAND_ORDER[index - 1]];
          const higher = bands[BAND_ORDER[index]];
          expect(higher.top).toBeLessThan(lower.top);
          expect(higher.bottom).toBeLessThan(lower.bottom);
        }
      }
    }
  });

  it('does not overlap or leave a claimed band outside the viewport', () => {
    for (const viewport of VIEWPORTS) {
      for (const insetsBottom of [0, 34]) {
        const input = options(viewport.width, viewport.height, insetsBottom);
        const bands = Object.values(bandsFor(input));
        expect(bandsFit(bands, input)).toBe(true);
        for (let first = 0; first < bands.length; first += 1) {
          for (let second = first + 1; second < bands.length; second += 1) {
            expect(bandsOverlap(bands[first], bands[second])).toBe(false);
          }
        }
      }
    }
  });

  it('keeps every band above the keyboard when it is open', () => {
    const input = options(390, 844, 34, 336);
    const bands = Object.values(bandsFor(input));

    expect(bandsFit(bands, input)).toBe(true);
    for (const band of bands) {
      expect(band.top).toBeGreaterThanOrEqual(0);
      if (band.edge === 'bottom') {
        expect(band.bottom).toBeLessThanOrEqual(844 - 336);
      }
    }
  });
});
