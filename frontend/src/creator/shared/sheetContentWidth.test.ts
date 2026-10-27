import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SheetChrome, sheetContentWidthFor } from './sheetChrome';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('sheet content width', () => {
  it.each([
    [390, 390],
    [640, 640],
    [641, 640],
    [800, 640],
    [1024, 640],
  ])('uses the capped sheet width for %dpt windows', (windowWidth, expected) => {
    expect(sheetContentWidthFor(windowWidth)).toBe(expected);
  });

  it('never exceeds either the configured cap or the window', () => {
    for (const windowWidth of [390, 640, 641, 800, 1024]) {
      const contentWidth = sheetContentWidthFor(windowWidth);
      expect(contentWidth).toBeLessThanOrEqual(SheetChrome.maxWidth);
      expect(contentWidth).toBeLessThanOrEqual(windowWidth);
    }
  });

  it('makes the MediaBrowser grid derive from sheet content width', () => {
    const source = read('../tools/MediaBrowser/MediaBrowserSheet.tsx');
    expect(source).toContain('useSheetContentWidth');
    expect(source).not.toContain('useWindowDimensions');
    expect(source).not.toMatch(/screenWidth\s*-\s*Space\.md/);
  });
});
