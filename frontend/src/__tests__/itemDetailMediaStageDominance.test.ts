import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  COMMERCE_DETAIL_MEDIA_STAGE_FRACTION,
  commerceDetailMediaStageFraction,
  COMMERCE_DETAIL_COMPACT_WIDTH,
} from '../components/commerce/detail/types';

/**
 * PDP media-stage dominance contract.
 *
 * The media stage is the dominant object of the product-detail first
 * viewport (COMPOSITION_GUIDE MediaStageScreen). The authored fractions are
 * reference-grounded — eBay 6.280's item page gives the media gallery the
 * top half of the page (`vi_media_gallery_fragment_layout` +
 * `vi_pages_thumbnail_image` rail), and Depop's item carousel runs roughly
 * half the viewport. A cross-department sweep once shaved a 44pt hit-target
 * offset off the screen's fraction, dropping the stage under its dominance
 * bar on phones (~41% instead of 46%); this gate pins the contract so the
 * dominant object cannot be silently resized again.
 */
describe('PDP media-stage dominance', () => {
  it('keeps the authored compact and standard fractions', () => {
    expect(commerceDetailMediaStageFraction(true)).toBe(0.46);
    expect(commerceDetailMediaStageFraction(false)).toBe(0.52);
    expect(COMMERCE_DETAIL_MEDIA_STAGE_FRACTION).toEqual({ compact: 0.46, standard: 0.52 });
  });

  it('holds the stage above the reference floor on a compact phone', () => {
    // 390×844 phone: the stage must stay at or above the reference band
    // (≈45% of the viewport). A mechanical offset regression (e.g. the
    // former 44pt subtraction → ~40.8%) fails here.
    const compactStageHeight = commerceDetailMediaStageFraction(true) * 844;
    expect(compactStageHeight).toBeGreaterThanOrEqual(0.45 * 844);
  });

  it('ItemDetailScreen derives its gallery height from the owned contract', () => {
    const screen = readFileSync(
      resolve(__dirname, '../screens/ItemDetailScreen.tsx'),
      'utf-8',
    );
    // The screen consumes the shared contract — no screen-local fraction
    // literal may reappear.
    expect(screen).toContain('commerceDetailMediaStageFraction(isCompactScreen)');
    expect(screen).not.toMatch(/galleryHeightFraction\s*=\s*Math\.max\(/);
    // Skeleton-parity seam: the same value feeds the loading canvas so the
    // loading→populated swap keeps the media geometry.
    expect(screen).toMatch(/heroFraction=\{galleryHeightFraction\}/);
  });
});