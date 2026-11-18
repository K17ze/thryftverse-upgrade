/**
 * Touch-area derivation contract.
 *
 * A touch area is the box a control draws plus what is left up to the target. That
 * is a derivation, and for a while this repository wrote the answer without the
 * input: `hitSlop={8}` on a 16pt glyph is a 32pt target, `hitSlop={8}` on an 18pt
 * glyph is a 34pt target, and nothing at either call site says which control got
 * which. Measured across this app's own stylesheets (.flagship/w101/measure-hit-slop.mjs):
 * 682 `hitSlop` props, 356 of which state the box they are compensating for. Of those
 * 356, 212 left the control below the 44pt floor this theme declares and only 35 met
 * the 48pt target the theme calls preferred. The other 326 could not be evaluated at
 * all without reading the file around them.
 *
 * The reference applications declare the box. In the aapt2-decoded resource tables of
 * all four reference APKs the named touch dimensions are 48dp and they are dimensions
 * on a control, not padding on a call site: Depop's in-app message close button
 * declares `click_area_height = 48dp`, ExoPlayer's scrubber declares
 * `exo_styled_progress_touch_target_height = 48dp`, Android's own
 * `abc_action_button_min_height_material` is 48dp and eBay's category rows are 48dp.
 * Decoding and evidence: docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md.
 *
 * What is checked:
 *   1. Every published preset equals the derivation of the box its name claims. A
 *      preset cannot be hand-edited away from the box it is named after, and
 *      Control.glyphHitSlop cannot drift from HitSlop.around(Control.iconCompact).
 *   2. Every `HitSlop.around(...)` that applies to all four sides reaches the target
 *      it claims, given the box the call site states.
 *   3. A ratchet, one ceiling per remaining class, each with the reason it is still
 *      open. The counts may fall and may not rise.
 *
 * What this test does not claim: it reads source text. It does not prove that a
 * finger lands where it should. The row-limited class below is deliberately not
 * expanded sideways, because growing a hit area into a neighbour is a decision that
 * needs a device, and there is no device in this environment.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { Control, HitSlop } from '../theme/designTokens';
import { IconHitTarget, IconSize } from '../theme/iconTokens';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const parseTable = (source: string, name: string, aliases: Record<string, number> = {}): Record<string, number> => {
  const key = `export const ${name} = {`;
  const start = source.indexOf(key);
  if (start < 0) throw new Error(`${name} could not be read from the theme`);
  const bodyStart = start + key.length;
  const bodyEnd = source.indexOf('} as const;', bodyStart);
  if (bodyEnd < 0) throw new Error(`${name} has no end`);
  const out: Record<string, number> = {};
  // Values are read as raw text first so a published alias resolves: the theme
  // owns glyph sizes in IconSize and Control names them as
  // `icon: IconSize.standard` — a reader that only takes numeric literals turns
  // the alias into NaN and the derivation below has nothing to check.
  for (const m of source.slice(bodyStart, bodyEnd).matchAll(/^\s*(\w+):\s*([^\s,]+)/gm)) {
    const alias = /^(?:IconSize|Control)\.(\w+)$/.exec(m[2]);
    out[m[1]] = alias ? (aliases[alias[1]] ?? Number(m[2])) : Number(m[2]);
  }
  return out;
};

const iconSource = readFileSync(path.join(SRC, 'theme/iconTokens.ts'), 'utf8');
const themeSource = readFileSync(path.join(SRC, 'theme/designTokens.ts'), 'utf8');
const iconSizes = parseTable(iconSource, 'IconSize');
const controls = parseTable(themeSource, 'Control', iconSizes);

const TARGET = IconHitTarget.preferred;
const expected = (drawnBox: number) => Math.max(0, Math.ceil((TARGET - drawnBox) / 2));

const resolveBox = (expression: string): number | null => {
  const token = /^(IconSize|Control)\.(\w+)$/.exec(expression.trim());
  if (token) return (token[1] === 'IconSize' ? iconSizes : controls)[token[2]] ?? null;
  const literal = Number(expression.trim());
  return Number.isFinite(literal) ? literal : null;
};

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full, acc); continue; }
    if (!/\.tsx$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name) || full.includes('__tests__')) continue;
    acc.push(full);
  }
  return acc;
};

type Site = {
  file: string;
  line: number;
  raw: string;
  kind: 'derived-all-sides' | 'derived-vertical-only' | 'equal-literal' | 'asymmetric-literal' | 'other-expression';
  drawnBox: number | null;
  smallestSide: number | null;
};

const collectSites = (): Site[] => {
  const sites: Site[] = [];
  for (const file of walk(SRC)) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('hitSlop')) continue;
    // One level of nesting is enough to read either shape the prop can take, and
    // this must also catch a prop that ends a JSX opening tag (`hitSlop={...}>`).
    for (const m of text.matchAll(/hitSlop=(\{(?:[^{}]|\{[^{}]*\})+\})/g)) {
      const raw = m[1];
      const line = text.slice(0, m.index).split(/\r?\n/).length;
      const derived = [...raw.matchAll(/HitSlop\.around\(([^)]+)\)/g)];
      const file_ = path.relative(SRC, file);

      if (derived.length) {
        const drawnBox = resolveBox(derived[0][1]);
        const sides = [...raw.matchAll(/(top|bottom|left|right):\s*([^,}]+)/g)];
        if (!sides.length) {
          sites.push({ file: file_, line, raw, kind: 'derived-all-sides', drawnBox, smallestSide: drawnBox === null ? null : expected(drawnBox) });
          continue;
        }
        const values = sides.map((s) => {
          const call = /^HitSlop\.around\(([^)]+)\)$/.exec(s[2].trim());
          if (call) { const box = resolveBox(call[1]); return box === null ? null : expected(box); }
          const literal = Number(s[2].trim());
          return Number.isFinite(literal) ? literal : null;
        });
        const smallest = values.every((v) => v !== null) ? Math.min(...(values as number[])) : null;
        sites.push({
          file: file_,
          line,
          raw,
          kind: derived.length === sides.length ? 'derived-all-sides' : 'derived-vertical-only',
          drawnBox,
          smallestSide: smallest,
        });
        continue;
      }

      const shorthand = /^\{(\d+(?:\.\d+)?)\}$/.exec(raw);
      const sides = [...raw.matchAll(/(top|bottom|left|right):\s*(\d+(?:\.\d+)?)/g)];
      if (shorthand) {
        sites.push({ file: file_, line, raw, kind: 'equal-literal', drawnBox: null, smallestSide: Number(shorthand[1]) });
        continue;
      }
      if (sides.length) {
        // Reader fix 2026-11-03: s[1] is the side name, s[2] is its value. Reading the
        // name made every four-side object 'asymmetric' no matter what it said, so four
        // equal-sided literals hid in the wrong register. Values, not names.
        const values = sides.map((s) => Number(s[2]));
        const equal = values.length === 4 && values.every((v) => v === values[0]);
        sites.push({ file: file_, line, raw, kind: equal ? 'equal-literal' : 'asymmetric-literal', drawnBox: null, smallestSide: Math.min(...values) });
        continue;
      }
      sites.push({ file: file_, line, raw: raw.slice(0, 80), kind: 'other-expression', drawnBox: null, smallestSide: null });
    }
  }
  return sites;
};

const sites = collectSites();
const byKind = (kind: Site['kind']) => sites.filter((s) => s.kind === kind);

/**
 * Recorded ceilings, measured with this file's own reader at the point the gate was
 * written (682 `hitSlop` props in total: 115 derived on every side, 125 derived
 * vertically, 142 equal-sided literals, 246 asymmetric literals, 54 other token
 * expressions). Each one is a class that is still open, with the reason it is open
 * and what would close it. A number going up means new debt was added; a number
 * going down is the point.
 *
 * Re-anchored 2026-11-03 (wave-35) with this reader against the current tree: 533
 * `hitSlop` props, 392 derived on every side, 54 derived vertically, 9 equal-sided,
 * 26 asymmetric, 52 other expressions. The same pass fixes this reader: it parsed a
 * side's NAME (`Number(s[1])`) instead of its value, so every four-side numeric
 * object filed itself as 'asymmetric' no matter what it said. Counts that crossed
 * that fix are marked where they moved.
 * Fresh basis, this run's own evidence, not carried over: in the aapt2-decoded
 * resource tables of all four reference APKs the named touch dimensions are boxes on
 * controls, and 48dp is the dominant box in the touch band — 41 named occurrences
 * across depok, eBay, Pinterest and Vinted (`abc_action_button_min_height_material`,
 * eBay `min_touch_target_unit`, Depop `click_area_height`, Vinted `unit_11`), with
 * 48/64/56 as the box ladder (.flagship/nov03-rea/CROSS-REFERENCE.md,
 * normalized-reference-tokens.json). The wave closed call sites by giving each
 * control the box it draws, which is the shape the references declare.
 */
const OPEN_CLASS_CEILINGS = {
  // No box is stated at the call site, so the control's size cannot be read from the
  // text next to it. Closing this means reading those files and giving the control a
  // box of its own - which is what the reference applications do.
  // 76 -> 9 measured 2026-11-03 (wave-35): 67 closed by deriving the slop from the box
  // the control draws (ledger .flagship/nov03-rea/hitarea-sweep-ledger.json; mapping
  // audited to preserve every replaced numeric box, .flagship/nov03-rea/attribution-audit.json).
  // The five sites whose file states a different box were re-derived from what they draw
  // (standard glyph -> IconSize.standard; a control declaring minHeight: Control.row ->
  // Control.row). Fifteen text controls that name no box keep the compact derivation as a
  // recorded floor guarantee — every text control is taller than the assumed glyph, so the
  // target only grew relative to the literal it replaced — and are listed open debt.
  // The 9 that remain: explicit `hitSlop={0}` states (a stated "no slop here") and sites
  // the ledger recorded as already at or above derivation.
  'equal-literal': 9, // measured 2026-11-03: 9
  // Clearance deliberately differs per side. Some of these are right; some are the
  // same defect in a shape that hides it. Each needs the file read, not a rule.
  // 44 -> 26 measured 2026-11-03: the wave closed 18 four-side-equal objects that the
  // buggy reader had filed here (under the fixed reader they would have been
  // equal-sided); the 26 left genuinely differ per side and stay open for per-file
  // reading.
  'asymmetric-literal': 26, // measured 2026-11-03: 26
  // Values taken from a token that is not a derivation (Control.hit / 2 and similar).
  // These are decisions about a box that has to be checked against that box.
  // 52 -> 52: wave-35 neither opened nor closed this class; each remains a decision
  // that needs the file read.
  'other-expression': 52, // measured 2026-11-03: 52, unchanged
  // Derived vertically, left alone horizontally: the control sits in a row, and the
  // honest fix there is a wider box, which needs a device before it can be verified.
  // 54 -> 54: unchanged by wave-35 (it rewrote boxes, not the horizontal decision);
  // this class closes only with device-verified row boxes.
  'derived-vertical-only': 54, // measured 2026-11-03: 54, unchanged
} as const;

describe('touch area is derived from the box a control draws', () => {
  it('the published presets are the derivation, not hand-written numbers', () => {
    expect(HitSlop.target).toBe(IconHitTarget.preferred);
    expect(HitSlop.floor).toBe(IconHitTarget.min);
    expect(HitSlop.chrome).toBe(expected(controls.chrome));
    expect(HitSlop.chromeCompact).toBe(expected(controls.chromeCompact));
    expect(HitSlop.icon).toBe(expected(controls.icon));
    expect(HitSlop.iconCompact).toBe(expected(controls.iconCompact));
    expect(HitSlop.glyphLg).toBe(expected(iconSizes.lg));
    expect(HitSlop.glyphSm).toBe(expected(iconSizes.sm));
    // The alias that already existed must not drift away from the derivation.
    expect(Control.glyphHitSlop).toBe(HitSlop.around(Control.iconCompact));
  });

  it('every call site that claims all four sides reaches the target it claims', () => {
    const claimed = byKind('derived-all-sides').filter((s) => s.drawnBox !== null && s.drawnBox < TARGET);
    expect(claimed.length).toBeGreaterThan(0);
    const short = claimed
      .filter((s) => s.drawnBox !== null && s.smallestSide !== null && s.drawnBox + 2 * s.smallestSide < TARGET)
      .map((s) => `${s.file}:${s.line} box ${s.drawnBox} + 2*${s.smallestSide} = ${s.drawnBox! + 2 * s.smallestSide!} < ${TARGET}  ${s.raw}`);
    expect(short).toEqual([]);
  });

  it('no hand-authored equal-sided slop survives outside the register', () => {
    const equal = byKind('equal-literal');
    const ceiling = OPEN_CLASS_CEILINGS['equal-literal'];
    // When the ceiling is exceeded, name the sites. "16 > 9" tells the next person a
    // number moved; it does not tell them which ones to read.
    const offenders = equal.map((s) => `${s.file}:${s.line} ${s.raw}`);
    expect(
      offenders.length,
      `hand-authored equal-sided slop sites (${offenders.length}, ceiling ${ceiling}):\n${offenders.join('\n')}`,
    ).toBeLessThanOrEqual(ceiling);
  });

  it('the open classes are recorded, and none of them grew', () => {
    const measured = {
      'equal-literal': byKind('equal-literal').length,
      'asymmetric-literal': byKind('asymmetric-literal').length,
      'other-expression': byKind('other-expression').length,
      'derived-vertical-only': byKind('derived-vertical-only').length,
    };
    // Printed rather than hidden: the point of a ratchet is that the next person can
    // see whether the number moved.
    console.log('[hit-area derivation] derived call sites:', byKind('derived-all-sides').length + byKind('derived-vertical-only').length, 'open classes:', JSON.stringify(measured));
    const grown = Object.entries(measured).filter(([kind, count]) => count > OPEN_CLASS_CEILINGS[kind as keyof typeof OPEN_CLASS_CEILINGS]);
    expect(grown).toEqual([]);
  });

  it('the theme still publishes the target the references ship', () => {
    expect(IconHitTarget.preferred).toBe(48);
    expect(IconHitTarget.min).toBe(44);
  });
});
