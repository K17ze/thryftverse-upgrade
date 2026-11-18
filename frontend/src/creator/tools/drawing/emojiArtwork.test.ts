import { describe, expect, it } from 'vitest';
import { emojiArtworkBounds, getDrawingEmojiArtwork, requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { layoutEmojiStamps } from '../../core/drawing/emojiStampLayout';

describe('persisted emoji stamp geometry', () => {
  it('places stamps at exact traveled distances across corners and keeps rotation disabled when authored as zero', () => {
    const stamps = layoutEmojiStamps([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }], 20, 0, 32, 0, 0);
    const expected = [[0, 0], [20, 0], [30, 10], [30, 30]];
    expect(stamps).toHaveLength(expected.length);
    stamps.forEach((stamp, index) => { expect(stamp.x).toBeCloseTo(expected[index][0], 8);
      expect(stamp.y).toBeCloseTo(expected[index][1], 8); expect(stamp.rotation).toBe(0); });
  });
  it('keeps seeded jitter and rotation reproducible and proportional at different resolutions', () => {
    const points = [{ x: 10, y: 20 }, { x: 90, y: 40 }];
    const small = layoutEmojiStamps(points, 24, 0.2, 32, 3, 10);
    const large = layoutEmojiStamps(points.map(p => ({ x: p.x * 3, y: p.y * 3 })), 72, 0.2, 96, 3, 10);
    expect(layoutEmojiStamps(points, 24, 0.2, 32, 3, 10)).toEqual(small);
    large.forEach((stamp, index) => { expect(stamp.x).toBeCloseTo(small[index].x * 3, 8);
      expect(stamp.y).toBeCloseTo(small[index].y * 3, 8); expect(stamp.rotation).toBe(small[index].rotation); });
  });
  it('preserves rectangular artwork proportions and rejects unavailable versions or arbitrary keys', () => {
    const watermelon = requireDrawingEmojiArtwork('🍉');
    expect(emojiArtworkBounds(watermelon, 64)).toEqual({ width: 64, height: 25.22 * 64 / 36 });
    expect(getDrawingEmojiArtwork('🔥', 'unavailable')).toBeNull();
    expect(getDrawingEmojiArtwork('__proto__')).toBeNull();
  });
  it('rejects invalid spacing instead of entering an infinite stamp loop', () => {
    expect(() => layoutEmojiStamps([{ x: 0, y: 0 }, { x: 10, y: 10 }], 0, 0, 32)).toThrow('Invalid');
  });
});
