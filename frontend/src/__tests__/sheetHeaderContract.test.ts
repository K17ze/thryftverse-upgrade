/**
 * The sheet header cell has one height, and it is the reference's.
 *
 * Sheet headers in the creator department had drifted the same way the grabber
 * had: four sheets declared `height: 44` and one declared `minHeight: 56`, while
 * `SheetChrome.header.minHeight` — now Pinterest's `comp_sheet_header_min_height`
 * = 64dp (sema-tokens.md §9; `bottom_sheet_header_cell_height` = 60dp is the
 * app-level cell variant) — was already followed by two others. A 44pt header
 * cell does not just look shorter; it clips the title at large text, because a
 * fixed height cannot grow.
 *
 * So the rule this gate enforces is narrow and checkable: in a module whose file
 * name names a sheet, a style keyed like a header cell either reads the shared
 * authority or is named below with a reason.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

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

const HEADER_KEYS = /^(header|sheetHeader|titleRow|overflowHeader|effectsSheetHeader|dropZoneHeader)$/;

/**
 * Style modules that belong to a sheet even though the file name does not say so.
 * Naming them here is the point: a sheet's chrome should not be invisible to this
 * gate just because the module was split out of the screen.
 */
const ALSO_SHEET_MODULES = [
  'creator/look/LookComposerStyles.ts',
  'creator/look/backgroundSheet/backgroundSheetStyles.ts',
  'creator/poster/PosterComposerStyles.ts',
  'creator/surfaces/cutoutPreview/cutoutPreviewStyles.ts',
  'creator/surfaces/folderOrganize/folderOrganizeStyles.ts',
];

/**
 * Header-shaped keys that are not sheet header cells. Each one is a decision, not
 * a number class: a drop zone's band and a title row inside a section are not the
 * sheet's own header cell.
 */
const NOT_A_SHEET_HEADER = [
  'creator/surfaces/folderOrganize/folderOrganizeStyles.ts dropZoneHeader', // drop-target band inside the sheet body, sized by Control.row
  'creator/surfaces/cutoutSheet/cutoutSheetStyles.ts titleRow', // title row inside the cutout sheet's body; 44 is the floor it needs
];

type Decl = { file: string; key: string; attr: string; expr: string };

const headerDecls = (): Decl[] => {
  const out: Decl[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    // The authority defines the number; it is not a consumer of itself.
    if (rel.startsWith('theme/')) continue;
    if (!/sheet/i.test(path.basename(file)) && !ALSO_SHEET_MODULES.includes(rel)) continue;
    const text = readFileSync(file, 'utf8');
    for (const block of text.matchAll(/(\w+):\s*\{([^{}]*)\}/g)) {
      const key = block[1];
      if (!HEADER_KEYS.test(key)) continue;
      const decl = /\b(minHeight|height):\s*([^,}]+)/.exec(block[2]);
      if (!decl) continue;
      out.push({ file: rel, key, attr: decl[1], expr: decl[2].trim() });
    }
  }
  return out;
};

describe('a sheet header cell is the height the reference publishes', () => {
  it('the authority publishes 64', () => {
    // Pinterest `comp_sheet_header_min_height` = 64dp (sema-tokens.md §9).
    expect(SheetChrome.header.minHeight).toBe(64);
  });

  it('no sheet header declares a height of its own', () => {
    const offenders = headerDecls()
      .filter((d) => !/SheetChrome\.header\.minHeight/.test(d.expr))
      .filter((d) => !NOT_A_SHEET_HEADER.some((entry) => { const [file, key] = entry.split(' '); return d.file === file && d.key === key; }))
      .map((d) => `${d.file} ${d.key} ${d.attr}: ${d.expr}`);
    console.log('[sheet header] declarations that bypass SheetChrome.header:', offenders.length, '\n  ' + offenders.join('\n  '));
    expect(offenders).toEqual([]);
  });

  it('finds the header cells it claims to check', () => {
    // Guard against a reader that matches nothing and passes for the wrong reason.
    const decls = headerDecls();
    expect(decls.length).toBeGreaterThanOrEqual(5);
    expect(decls.filter((d) => /SheetChrome\.header\.minHeight/.test(d.expr)).length).toBeGreaterThanOrEqual(5);
  });
});
