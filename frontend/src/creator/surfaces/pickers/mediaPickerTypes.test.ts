import { describe, expect, it } from 'vitest';
import { isPhotoOverlayAllowed, photoOverlayBounds } from './mediaPickerTypes';

describe('photo overlay picker behavior', () => {
  it('keeps photo overlays unavailable on video-primary pages', () => {
    expect(isPhotoOverlayAllowed('video')).toBe(false);
    expect(isPhotoOverlayAllowed('image')).toBe(true);
    expect(isPhotoOverlayAllowed()).toBe(true);
  });

  it('preserves the selected image aspect ratio inside the authored canvas bounds', () => {
    const bounds = photoOverlayBounds({ width: 1920, height: 1080 }, 2, 0.8);
    expect(bounds).toMatchObject({ width: 0.55, x: 0.56, y: 0.56 });
    expect(bounds.height).toBeCloseTo(0.2475);
    expect((bounds.width * 0.8) / bounds.height).toBeCloseTo(1920 / 1080);
    const tall = photoOverlayBounds({ width: 600, height: 2400 }, 8, 0.8);
    expect(tall.height).toBe(0.85);
    expect(tall.x).toBe(0.62);
    expect(tall.y).toBe(0.62);
  });
});
