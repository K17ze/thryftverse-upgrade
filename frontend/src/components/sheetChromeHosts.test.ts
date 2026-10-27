import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SheetChrome, sheetContentWidthFor, sheetFrameFor } from '../theme/sheetChrome';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const hosts = {
  bottomSheet: read('./BottomSheet.tsx'),
  picker: read('./BottomSheetPicker.tsx'),
  actionSheet: read('./sheets/ActionSheet.tsx'),
  formSheet: read('./sheets/FormSheet.tsx'),
};

describe('component sheet hosts — one chrome grammar', () => {
  it('keeps the measured authority in theme and the creator path as a re-export', () => {
    const authority = read('../theme/sheetChrome.ts');
    const creatorPath = read('../creator/shared/sheetChrome.ts');

    expect(authority).toContain('m3_comp_sheet_bottom_docked_drag_handle_width');
    expect(authority).toContain('m3_comp_sheet_bottom_docked_drag_handle_height');
    expect(authority).toContain('m3_bottom_sheet_drag_handle_bottom_padding');
    expect(authority).toContain('bottom_sheet_corner_radius');
    expect(authority).toContain('material_bottom_sheet_max_width');
    expect(authority).toContain('abc_alert_dialog_button_dimen');
    expect(authority).toContain('sheetFrameFor');
    expect(authority).toContain('sheetContentWidthFor');
    expect(creatorPath).toContain("from '../../theme/sheetChrome'");
    expect(creatorPath).not.toContain('export const SheetChrome');
  });

  it('routes both drawing hosts through the same radius, grabber, band, and frame tokens', () => {
    for (const source of [hosts.bottomSheet, hosts.picker]) {
      expect(source).toContain('SheetChrome.radius');
      expect(source).toContain('SheetChrome.grabber.width');
      expect(source).toContain('SheetChrome.grabber.height');
      expect(source).toContain('SheetChrome.handle.touchHeight');
      expect(source).toContain('SheetChrome.handle.bottomPadding');
      expect(source).toContain('sheetFrameFor');
      expect(source).toContain('sheetContentWidthFor');
      expect(source).not.toMatch(/width:\s*36/);
      expect(source).not.toMatch(/paddingTop:\s*Space\.smPlus/);
      expect(source).not.toMatch(/paddingBottom:\s*Space\.sm/);
    }
  });

  it('keeps wrapper hosts on the canonical engine and measured title geometry', () => {
    expect(hosts.actionSheet).toContain('<BottomSheet');
    expect(hosts.actionSheet).not.toMatch(/topRadius\s*=/);
    expect(hosts.actionSheet).not.toContain('Radius.xl');

    expect(hosts.formSheet).toContain('<BottomSheet');
    expect(hosts.formSheet).toContain('SheetChrome.header.minHeight');
    expect(hosts.formSheet).toContain('SheetChrome.done.minWidth');
    expect(hosts.formSheet).toContain('SheetChrome.done.minHeight');
    expect(hosts.formSheet).not.toContain('Control.row');
  });

  it('asserts the shared values and capped frame used by every host', () => {
    expect(SheetChrome.radius).toBe(24);
    expect(SheetChrome.grabber).toMatchObject({ width: 32, height: 4 });
    expect(SheetChrome.handle.bottomPadding).toBe(20);
    expect(SheetChrome.maxWidth).toBe(640);
    expect(sheetFrameFor(800)).toEqual({ width: 640, left: 80, right: 80 });
    expect(sheetContentWidthFor(800)).toBe(640);
  });
});
