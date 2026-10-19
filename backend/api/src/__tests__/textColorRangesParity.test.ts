import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { normalizeTextColorRanges, textColorSegments, type TextColorRange } from '../lib/media/textColorRanges.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..', '..', '..');
const canonicalPath = join(repoRoot, 'frontend', 'modules', 'thryft-media-export', 'src', 'textColorRanges.ts');

function loadCanonical(): { normalizeTextColorRanges: typeof normalizeTextColorRanges; textColorSegments: typeof textColorSegments } {
  const source = readFileSync(canonicalPath, 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} as Record<string, unknown> };
  new Function('exports', 'module', js)(module.exports, module);
  return module.exports as unknown as ReturnType<typeof loadCanonical>;
}

const color = (r: number, g: number, b: number, a = 1): TextColorRange['fill'] => ({ space: 'srgb', r, g, b, a });

describe('server text color range mirror matches the published helper', () => {
  const canonical = loadCanonical();

  it('matches segmentation for overlaps, clipping, empty ranges and UTF-16 surrogate boundaries', () => {
    const ranges: TextColorRange[] = [
      { start: -2, end: 0, fill: color(1, 0, 0) }, // empty after clipping must not perturb precedence
      { start: 0, end: 4, fill: color(0, 1, 0) },
      { start: 2, end: 8, fill: color(0, 0, 1, 0.5) },
      { start: 8, end: 99, fill: color(1, 0, 1) },
    ];
    const text = 'A😀BCDE';
    expect(normalizeTextColorRanges(text, ranges)).toEqual(canonical.normalizeTextColorRanges(text, ranges));
    expect(textColorSegments(text, ranges)).toEqual(canonical.textColorSegments(text, ranges));
    const emptyEmojiRange = [{ start: 2, end: 2, fill: color(1, 0, 0) }];
    expect(textColorSegments(text, emptyEmojiRange)).toEqual([{ text }]);
    expect(textColorSegments(text, emptyEmojiRange)).toEqual(canonical.textColorSegments(text, emptyEmojiRange));
  });

  it('refuses malformed source intervals and non-sRGB fills the same way as the editor', () => {
    const malformed = [
      { text: 'abcd', ranges: [{ start: 3, end: 1, fill: color(1, 0, 0) }] },
      { text: 'abcd', ranges: [{ start: 0.5, end: 2, fill: color(1, 0, 0) }] },
      { text: 'abcd', ranges: [{ start: 0, end: 2, fill: { space: 'display-p3', r: 1, g: 0, b: 0, a: 1 } }] },
    ];
    for (const { text, ranges } of malformed) {
      expect(() => textColorSegments(text, ranges as TextColorRange[])).toThrow();
      expect(() => canonical.textColorSegments(text, ranges as TextColorRange[])).toThrow();
      expect(() => textColorSegments(text, ranges as TextColorRange[])).toThrowError(
        /Text color|Range|UTF-16|sRGB|finite/i,
      );
    }
  });
});
