/**
 * sheetChrome.test.ts — the bottom-sheet geometry contract.
 *
 * The values are the measured reference dimensions supplied for this task;
 * source-text checks keep SheetContainer from growing a second set of numbers.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Control, HitSlop, Radius } from '../../theme/designTokens';
import { IconHitTarget } from '../../theme/iconTokens';
import { SheetChrome, sheetFrameFor } from './sheetChrome';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('SheetChrome — one authority for bottom-sheet geometry', () => {
  it('uses the named sheet radius and measured grabber geometry', () => {
    expect(SheetChrome.radius).toBe(Radius.sheet);
    expect(SheetChrome.radius).toBe(24);
    expect(SheetChrome.grabber.width).toBe(32);
    expect(SheetChrome.grabber.height).toBe(4);
    expect(SheetChrome.grabber.borderRadius).toBe(Radius.full);
    expect(SheetChrome.handle.touchHeight).toBe(Control.row);
    expect(SheetChrome.handle.touchHeight).toBe(48);
    expect(SheetChrome.handle.bottomPadding).toBe(20);
  });

  it('uses the measured header, action, and touch-target dimensions', () => {
    // Pinterest `comp_sheet_header_min_height` = 64dp (sema-tokens.md §9); the
    // app-level `bottom_sheet_header_cell_height` = 60dp it used to cite is the
    // legacy cell variant.
    expect(SheetChrome.header.minHeight).toBe(64);
    expect(SheetChrome.done.minWidth).toBe(64);
    expect(SheetChrome.done.minHeight).toBe(Control.row);
    expect(SheetChrome.done.minHeight).toBe(48);
    expect(SheetChrome.touchTarget.row).toBe(Control.row);
    expect(SheetChrome.touchTarget.hitSlop).toBe(HitSlop.target);
    expect(SheetChrome.touchTarget.icon).toBe(IconHitTarget.preferred);
  });

  it('caps wide sheets at the measured maximum and centres them', () => {
    expect(SheetChrome.maxWidth).toBe(640);
    expect(sheetFrameFor(390)).toEqual({ width: 390, left: 0, right: 0 });
    expect(sheetFrameFor(640)).toEqual({ width: 640, left: 0, right: 0 });
    expect(sheetFrameFor(414)).toEqual({ width: 414, left: 0, right: 0 });
    expect(sheetFrameFor(800)).toEqual({ width: 640, left: 80, right: 80 });
    expect(sheetFrameFor(1024)).toEqual({ width: 640, left: 192, right: 192 });
    expect(sheetFrameFor(800, 500)).toEqual({ width: 500, left: 150, right: 150 });
  });

  it('keeps SheetContainer on the shared authority', () => {
    const animations = read('./CreatorAnimations.tsx');
    expect(animations).toMatch(/import \{ SheetChrome, sheetFrameFor \} from '\.\/sheetChrome'/);
    expect(animations).toContain('sheetFrameFor(windowWidth)');
    expect(animations).not.toContain('Radius.xxl');
    expect(animations).not.toMatch(/handle:\s*\{[^}]*width:\s*36/);
    expect(animations).not.toMatch(/handle:\s*\{[^}]*height:\s*5/);
    expect(animations).toContain('minHeight: SheetChrome.header.minHeight');
    expect(animations).toContain('minWidth: SheetChrome.done.minWidth');
    expect(animations).toContain('minHeight: SheetChrome.done.minHeight');
  });
});
