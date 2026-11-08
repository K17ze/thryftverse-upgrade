/**
 * Shape contract: one number per shape, and every number states what it is for.
 *
 * This repository published a radius role table and a radius scale that disagreed
 * with each other: `Radius.sheet` was 20 while the role called `sheetDialog` mapped
 * "sheet" to 12, and 16 call sites used that role for panels, follow buttons and
 * rails that are none of those things. `EditorRadius` held a private copy of the
 * same values. A table like that cannot be followed, because it does not say what
 * any value means.
 *
 * The reference applications were read directly for this - their compiled resource
 * tables and their shape drawables, decoded with aapt2 and cross-checked against
 * their own layout files (docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md).
 * What they agree on, and what this gate therefore holds:
 *   - media has no radius. eBay names one `card_corner_radius = 0dp`; 104 Depop,
 *     87 eBay and 115 Pinterest shape drawables write zero.
 *   - a corner scale is derived from a base unit. Pinterest publishes
 *     `base_rounding_unit = 4dp` and generates its entire rounding scale from it.
 *   - a bottom sheet is 24 (eBay `bottom_sheet_corner_radius`, referenced by 27 of
 *     its drawables); a dialog that floats above the page is 16
 *     (`dialog_rounded_corner_radius`); a grouped content block is 12
 *     (`corner_radius_large`); a card is 8 (`corner_radius_medium`).
 *   - "fully rounded" is one named value: Pinterest writes 999dp for it repeatedly.
 *   - an outline is 1dp. That is the dominant stroke width in Pinterest's table
 *     (193 named entries), in eBay's drawables, and the only thing Depop's own
 *     circular-border drawable references (`@dimen/space_1dp`).
 *
 * What is deliberately not claimed here: none of this has been looked at on a
 * device, because there is no device in this environment. `Radius.sheet` moving from
 * 20 to 24 changes what a sheet's top corners look like, and that is stated in the
 * token comment and the implementation log rather than asserted as verified.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { EditorRadius, Radius, Stroke } from '../theme/designTokens';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));
const themeSource = readFileSync(path.join(SRC, 'theme/designTokens.ts'), 'utf8');

const readTable = (name: string) => {
  const key = `export const ${name} = {`;
  const start = themeSource.indexOf(key);
  if (start < 0) throw new Error(`${name} could not be read from theme/designTokens.ts`);
  // The closing `} as const;` shares a line with the last entry, so the body is
  // terminated with a comma before it is read - otherwise the final token is
  // invisible to a line-based reader and the table looks shorter than it is.
  const body = themeSource.slice(start + key.length, themeSource.indexOf('} as const;', start)) + ',\n';
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/^\s*(\w+):\s*(.+?),\s*$/gm)) out[m[1]] = m[2].trim();
  return out;
};

const radiusTable = readTable('Radius');
const editorTable = readTable('EditorRadius');

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, acc); continue; }
    if (!/\.tsx?$/.test(entry.name)) continue;
    if (full.includes('__tests__') || full.includes(`${path.sep}theme${path.sep}`)) continue;
    acc.push(full);
  }
  return acc;
};

/**
 * Values that are not multiples of the four-unit base, each with the reason it is
 * kept. A shape value without a reason is exactly the kind of number this contract
 * exists to catch, so adding one here is a decision, not a fix to a failing test.
 */
const OFF_BASE_REGISTER = {
  // The hairline corner: 2px rounding on small media bars, skeleton lines and
  // gallery thumbnails. Pinterest's dimen table ships 2dp corner radii
  // (ad_quiz_results_image_corner_radius); five call sites drew it unnamed.
  'Radius.xs': 2,
  // A rounded bar rather than a card. Pinterest's own radius table includes 18dp.
  'Radius.rail': 18,
  // An on-media tool backplate: 32pt of chrome that must read as pressable without
  // becoming a card. Depop's own radius values include 10dp.
  'Radius.plate': 10,
  // A chat bubble is a capsule. eBay's `capsule_corner_radius` is 20dp.
  'Radius.chat': 20,
} as const;

describe('shape roles: one number per shape, each with a stated purpose', () => {
  it('a bottom sheet is the takeover shape, and there is only one number for it', () => {
    expect(Radius.sheet).toBe(24);
    expect(Radius.sheet).toBe(Radius.xxl);
    expect(RadiusRoleValue.sheetSurface).toBe(Radius.sheet);
  });

  it('the roles that mixed sheets with panels are retired and no longer used', () => {
    const retired = ['sheetDialog', 'standalonePanel'];
    const uses: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const name of retired) {
        for (const m of text.matchAll(new RegExp(`RadiusRoleValue\\.${name}\\b`, 'g'))) {
          uses.push(`${path.relative(SRC, file)}:${text.slice(0, m.index).split(/\r?\n/).length} ${name}`);
        }
      }
    }
    expect(uses).toEqual([]);
  });

  it('each surviving role names a real surface and points at a published step', () => {
    expect(RadiusRoleValue.editorialEdge).toBe(Radius.none);
    expect(RadiusRoleValue.mediaThumbnail).toBe(Radius.md);
    expect(RadiusRoleValue.contentBlock).toBe(Radius.lg);
    expect(RadiusRoleValue.elevatedPanel).toBe(Radius.xl);
    expect(RadiusRoleValue.pillAvatar).toBe(Radius.full);
  });

  it('the deprecated editor table holds aliases, not a second copy of each value', () => {
    expect(editorTable.sheet).toBe('Radius.sheet');
    expect(editorTable.rail).toBe('Radius.rail');
    expect(editorTable.plate).toBe('Radius.plate');
    expect(editorTable.thumb).toBe('Radius.full');
    expect(EditorRadius.sheet).toBe(Radius.sheet);
    expect(EditorRadius.plate).toBe(Radius.plate);
  });

  it('the radius scale is derived from a four-unit base, except where a reason is written', () => {
    // Keyed by name: a set of the values would let 18 excuse any other 18-point
    // value in the table, which is not what a register is for.
    const offBase = Object.entries(radiusTable)
      .filter(([name, value]) => {
        const numeric = Number(value);
        if (!Number.isFinite(numeric)) return false;
        if (numeric === 0 || numeric >= 999) return false;
        if (numeric % 4 === 0) return false;
        return !Object.keys(OFF_BASE_REGISTER).includes(`Radius.${name}`);
      })
      .map(([name, value]) => `Radius.${name} = ${value}`);
    expect(offBase).toEqual([]);
    // Every registered exception must be a real value in the table, so the register
    // cannot keep an entry a later edit has moved away from.
    for (const [name, value] of Object.entries(OFF_BASE_REGISTER)) {
      const key = name.split('.')[1];
      expect((Radius as Record<string, number>)[key]).toBe(value);
    }
  });

  /**
   * One registered exception, named and located, rather than a class of numbers.
   * The camera shutter ring is drawn around `SHUTTER_SIZE` of on-media chrome at a
   * weight chosen against that size; it is not an outline of a control and it is
   * not a ring separating media from media. Naming it in the theme would add a
   * token with exactly one user, so it stays here where its reason has to be read.
   */
  const REGISTERED_STROKE_EXCEPTIONS = [
    { file: 'components/VisualSearchCamera.tsx', width: 5, reason: 'shutter ring drawn around on-media chrome sized by SHUTTER_SIZE' },
    // DEP-053 savedSearchHighlight affordance: the 8px brand alert dot on the
    // saved-searches entry. Its ring is drawn in colors.background to carve the dot
    // out of the header surface it overlaps; the width is chosen against the 8px dot,
    // not against any content edge, so it is chrome, not a published separator stroke.
    { file: 'components/browse/BrowseHeader.tsx', width: 1.5, reason: 'background-colored ring carved around an 8px saved-search alert dot (DEP-053), sized to the dot' },
  ];

  it('every stroke width the app draws is a published one, apart from the registered exceptions', () => {
    const published = new Set([0, Stroke.hairline, Stroke.standard, Stroke.emphasis, Stroke.mediaRing]);
    const unexplained: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      const rel = path.relative(SRC, file).replace(/\\/g, '/');
      for (const m of text.matchAll(/borderWidth:\s*(\d+(?:\.\d+)?)/g)) {
        const value = Number(m[1]);
        if (published.has(value)) continue;
        const line = text.slice(0, m.index).split(/\r?\n/).length;
        const registered = REGISTERED_STROKE_EXCEPTIONS.some((e) => rel.endsWith(e.file) && e.width === value);
        if (!registered) unexplained.push(`${rel}:${line} borderWidth: ${value}`);
      }
    }
    expect(unexplained).toEqual([]);
  });

  it('stroke literals that duplicate a published token are counted, and the count only goes down', () => {
    // 423 places already write Stroke.standard / Stroke.emphasis. The rest write the
    // same numbers as numbers. That is naming debt rather than a visual defect, so it
    // is ratcheted rather than pretending to be gone.
    const published = new Set<number>([Stroke.hairline, Stroke.standard, Stroke.emphasis, Stroke.mediaRing]);
    let asNumbers = 0;
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/borderWidth:\s*(\d+(?:\.\d+)?)/g)) {
        const value = Number(m[1]);
        if (value === 0) continue; // explicitly "no border"
        if (published.has(value)) asNumbers += 1;
      }
    }
    expect(asNumbers).toBeLessThanOrEqual(44);
  });

  it('the outline widths are the ones the references use', () => {
    expect(Stroke.standard).toBe(1);
    expect(Stroke.emphasis).toBe(2);
    expect(Radius.full).toBe(999);
  });
});
