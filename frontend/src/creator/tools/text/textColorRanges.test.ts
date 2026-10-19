import { describe, expect, it } from 'vitest';
import { applyTextColorRange, MAX_TEXT_COLOR_RANGES, normalizeTextColorRanges, rebaseTextColorRanges,
  textColorSegments, trimTextColorRanges, type TextColorRange } from '../../../../modules/thryft-media-export/src/textColorRanges';

const red = { space: 'srgb' as const, r: 1, g: 0, b: 0, a: 0.5 };
const blue = { space: 'srgb' as const, r: 0, g: 0, b: 1, a: 1 };
const range = (start: number, end: number, fill = red): TextColorRange => ({ start, end, fill });

describe('text color range helpers', () => {
  it('clips, sorts, resolves overlaps by input order, and merges equal adjacent colors', () => {
    expect(normalizeTextColorRanges('abcdef', [range(-4, 3), range(2, 4, blue), range(4, 9)]))
      .toEqual([range(0, 2), range(2, 4, blue), range(4, 6)]);
    expect(normalizeTextColorRanges('x', [range(4, 9), range(0, 1, blue)]))
      .toEqual([range(0, 1, blue)]);
  });

  it('validates malformed input and rejects excessive range counts explicitly', () => {
    expect(() => normalizeTextColorRanges('x', [range(0.5, 1)])).toThrow(/integer/);
    expect(() => normalizeTextColorRanges('x', [range(0, 1, { ...red, a: 2 })])).toThrow(/sRGB/);
    expect(() => normalizeTextColorRanges('x', Array.from({ length: MAX_TEXT_COLOR_RANGES + 1 }, () => range(0, 1))))
      .toThrow(RangeError);
  });

  it('keeps UTF-16 boundaries outside surrogate pairs', () => {
    expect(normalizeTextColorRanges('A😀B', [range(2, 2, blue)])).toEqual([]);
    expect(normalizeTextColorRanges('A😀B', [range(2, 3, blue)]))
      .toEqual([range(1, 3, blue)]);
    expect(textColorSegments('A😀B', [range(2, 3, blue)]).map(segment => segment.text)).toEqual(['A', '😀', 'B']);
  });

  it('applies a selection as the newest range and leaves collapsed selections unchanged', () => {
    const current = [range(0, 5)];
    expect(applyTextColorRange('abcde', current, { start: 2, end: 4 }, blue))
      .toEqual([range(0, 2), range(2, 4, blue), range(4, 5)]);
    expect(applyTextColorRange('abcde', current, { start: 3, end: 3 }, blue)).toEqual(current);
    expect(applyTextColorRange('A😀B', [range(1, 3)], { start: 2, end: 2 }, blue)).toEqual([range(1, 3)]);
  });

  it('rebases insertions with inherited color and shifts annotations around deletions and replacements', () => {
    expect(rebaseTextColorRanges('abcd', 'abXcd', [range(0, 2), range(2, 4, blue)]))
      .toEqual([range(0, 2), range(2, 5, blue)]);
    expect(rebaseTextColorRanges('abcd', 'ad', [range(0, 1), range(3, 4, blue)]))
      .toEqual([range(0, 1), range(1, 2, blue)]);
    expect(rebaseTextColorRanges('abcd', 'aXYd', [range(0, 1), range(3, 4, blue)]))
      .toEqual([range(0, 1), range(3, 4, blue)]);
    expect(rebaseTextColorRanges('abcd', 'aXYd', [range(1, 3, blue)]))
      .toEqual([range(1, 3, blue)]);
  });

  it('trims range offsets and segments preserve original source text', () => {
    expect(trimTextColorRanges('  abc  ', [range(0, 3), range(3, 7, blue)]))
      .toEqual([range(0, 1), range(1, 3, blue)]);
    expect(trimTextColorRanges('  abc  ', [range(0, 1), range(6, 7, blue)])).toEqual([]);
    expect(textColorSegments('ab😀cd', [range(2, 4, blue)])).toEqual([
      { text: 'ab' }, { text: '😀', fill: blue }, { text: 'cd' },
    ]);
  });
});
