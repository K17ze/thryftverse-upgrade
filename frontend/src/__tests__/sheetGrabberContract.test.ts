/**
 * One bottom-sheet grabber, not four.
 *
 * The drag handle is the most repeated element in the app's popup surfaces, so it
 * is also the easiest one to redraw by eye. It had drifted into four different
 * bars: 32x4 in the shared host, 36x4 in three separate sheets, 40x4 in a fourth,
 * and 36x5 in the whole filter-sheet family. Every one of them was a plausible
 * local decision and none of them could be checked against anything, because the
 * number was typed at the point of drawing.
 *
 * `SheetChrome` exists so there is one owner. Its values are the measured ones:
 * Pinterest, Depop and eBay all name
 * `m3_comp_sheet_bottom_docked_drag_handle_width` = 32dp and
 * `..._height` = 4dp, and their `m3_bottom_sheet_drag_handle_bottom_padding`
 * = 20dp is the gap below it. Those three packages are why the numbers are what
 * they are, and this test is why they stay that way.
 *
 * Scope is deliberately narrow: a module whose file name names a sheet, and a
 * style key that names a handle. A slider knob, a crop handle or a selection grip
 * is a different control and is not judged here - a gate that argues about every
 * rounded rectangle gets switched off within a month.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Radius } from '../theme/designTokens';
import { SheetChrome } from '../theme/sheetChrome';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, acc); continue; }
    if (!/\.tsx?$/.test(full)) continue;
    if (full.includes('__tests__')) continue;
    acc.push(full);
  }
  return acc;
};

const HANDLE_KEYS = /^(handle|grabber|grabberWrap|handleBar|dragHandle)$/;

type Bar = { file: string; key: string; body: string };

const localBars = (): Bar[] => {
  const out: Bar[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    if (!/sheet/i.test(path.basename(file))) continue;
    if (rel.startsWith('theme/')) continue;
    const text = readFileSync(file, 'utf8');
    for (const block of text.matchAll(/(\w+):\s*\{([^{}]*)\}/g)) {
      const key = block[1];
      if (!HANDLE_KEYS.test(key)) continue;
      const body = block[2];
      // A bar is the thing with two dimensions. A text style that happens to be
      // called `handle` is not one.
      if (!/\bwidth\s*:/.test(body) || !/\bheight\s*:/.test(body)) continue;
      out.push({ file: rel, key, body });
    }
  }
  return out;
};

describe('the sheet grabber has one owner', () => {
  it('the owner publishes the numbers the references name', () => {
    expect(SheetChrome.grabber.width).toBe(32);
    expect(SheetChrome.grabber.height).toBe(4);
    expect(SheetChrome.grabber.borderRadius).toBe(Radius.full);
    expect(SheetChrome.handle.bottomPadding).toBe(20);
  });

  it('a sheet does not redraw the bar from local numbers', () => {
    const offenders = localBars()
      .filter((bar) => !/SheetChrome\.grabber\./.test(bar.body))
      .map((bar) => `${bar.file} ${bar.key}`);
    expect(offenders).toEqual([]);
  });

  it('finds the sheets it claims to check', () => {
    // A reader that silently matched nothing would pass for the wrong reason.
    const bars = localBars();
    expect(bars.length).toBeGreaterThanOrEqual(5);
    expect(bars.every((bar) => /SheetChrome\.grabber\./.test(bar.body))).toBe(true);
  });
});
