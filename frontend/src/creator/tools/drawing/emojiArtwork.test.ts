import { describe, expect, it } from 'vitest';
import { emojiArtworkBounds, getDrawingEmojiArtwork, requireDrawingEmojiArtwork } from '../../../../modules/thryft-media-export/src/drawingEmojiArtwork';
import { layoutEmojiStamps } from '../../core/drawing/emojiStampLayout';
import { emojiStrokeFields } from '../../../../modules/thryft-media-export/src/drawingGeometry';
import {
  DEFAULT_EMOJI_CHARACTER,
  DEFAULT_EMOJI_ROTATION_RANGE,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
} from '../../../../modules/thryft-media-export/src/drawingDefaults';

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
  it('resolves a stroke that declared nothing into a shape that can draw, and leaves a declared stroke alone', () => {
    // Every surface read these fields its own way: the web preview substituted 32 / 24 / 0 / 15 and a flame,
    // the export substituted the same numbers again, and the canvas passed the empty character straight to
    // the artwork lookup, which throws. One omitted field was three behaviours. This function is now the
    // only place a missing field means anything — and a stroke that declared values, including a rotation of
    // zero, is never overwritten by the recovery values.
    expect(emojiStrokeFields({})).toEqual({ emoji: DEFAULT_EMOJI_CHARACTER, size: DEFAULT_EMOJI_STAMP_SIZE,
      spacing: DEFAULT_EMOJI_STAMP_SPACING, jitter: DEFAULT_EMOJI_STAMP_JITTER,
      rotationRange: DEFAULT_EMOJI_ROTATION_RANGE });
    expect(emojiStrokeFields({ emoji: '', emojiSize: 2, emojiSpacing: 2, emojiJitter: 0.25, emojiRotation: 0 }))
      .toEqual({ emoji: DEFAULT_EMOJI_CHARACTER, size: 2, spacing: 2, jitter: 0.25, rotationRange: 0 });
    expect(() => requireDrawingEmojiArtwork(emojiStrokeFields({}).emoji)).not.toThrow();
  });
});
