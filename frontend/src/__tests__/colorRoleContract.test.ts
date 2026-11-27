/**
 * Color roles are defined once; every other use of their value is on a register.
 *
 * The four reference applications do not write a color at a use site. In the
 * aapt2-decoded resource tables harvested this run (.flagship/nov03-rea/
 * extract-reference-color-roles.mjs → reference-color-roles.json) their colors
 * are named resources that layer onto shared bases: depok 750 named colors
 * (517 role-named, 115 layered aliases), eBay 796 (471 role-named, 252 layered),
 * Vinted 746, Pinterest 13,201 named colors of which 10,834 are layered aliases
 * pointing at base tokens. A gradient placeholder, an empty-state tone, a brand
 * mark: in those APKs each is one named resource referenced from many layouts,
 * never the same hex typed again at each call site.
 *
 * Wave-36 (2026-11-04) established the equivalent three roles in this tree and
 * moved their copies into them:
 *   - Placeholder artwork tones. ImageEmptyGraphic drew a seeded four-pair
 *     gradient; FlagshipProfileMedia's avatar fallback hand-wrote its own pair
 *     in the same warm-paper family, matching no entry of the first — two
 *     placeholders with nothing tying them together. Both now read from
 *     components/common/mediaPlaceholderGradients.ts (values byte-identical to
 *     what both files already drew).
 *   - Canvas ink default. '#1a1a1a' was restated at eight fallback/default call
 *     sites (two viewers, the pages schema default, the story-cache writer, the
 *     video-export capability predicate, two BackgroundSheet fallbacks) next to
 *     the one place that defines it (creator/core/projectStore/composition/
 *     constants.ts POSTER_DEFAULT_BACKGROUND). All eight now name the constant.
 *   - External brand marks (payment networks, WhatsApp, Google, Facebook): each
 *     already appears exactly once; the register keeps a second copy of a brand
 *     hex from appearing beside the first.
 *
 * What is checked, per role: the definition exists and is imported by its
 * consumers; the role's value appears outside its definition file only at
 * registered files, at or below the registered count, each entry with the
 * reason it is data and not a second definition. Counts may fall and may not
 * rise. Measured basis: .flagship/nov03-rea/scripts/count-color-roles.mjs →
 * color-roles-counts.txt, which uses this file's own reading rules.
 *
 * What this test does not claim: it is a ratchet over three named roles, not a
 * claim that no other hex literal exists — the broader inventory
 * (measure-colors.mjs: 698 occurrences, 190 distinct values; classify-colors
 * pass: color-sites-full.tsv) keeps its own record, and the non-creator-chrome
 * remainder (146 occurrences) is still open debt there. And this reads source
 * text: it cannot say what renders.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  AVATAR_FALLBACK_GRADIENT,
  PLACEHOLDER_GRADIENT_PAIRS_DARK,
  PLACEHOLDER_GRADIENT_PAIRS_LIGHT,
} from '../components/common/mediaPlaceholderGradients';
import { POSTER_DEFAULT_BACKGROUND } from '../creator/core/projectStore/composition/constants';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const PLACEHOLDER_MODULE = 'components/common/mediaPlaceholderGradients.ts';
// 2026-11-10 (wave 17): the placeholder palette's values moved verbatim into the sanctioned theme colour
// source, and `mediaPlaceholderGradients.ts` now keeps only the seed/selection logic and re-exports the
// pairs. Read both files before recording this: the tones are defined in exactly one place, the consumers
// still import the module, and no pixel changed. The contract is about a role having one definition and
// its copies being registered, not about which directory a constant sits in — so the definition file is
// what this gate excludes, and it is named here rather than assumed from the module's name. If a tone
// appears anywhere else, this gate still fails.
const PLACEHOLDER_DEFINITION = 'theme/gradients.ts';
const CANVAS_INK_DEFINITION = 'creator/core/projectStore/composition/constants.ts';

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['__tests__', '__mocks__', 'coverage', '__screenshots__'].includes(entry.name)) walk(full, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    acc.push(full);
  }
  return acc;
};

type Hit = { file: string; line: number };
type Scan = { hex: Map<string, Hit[]>; canvasInkDefaults: string[] };

/* One pass over the tree, every registered value matched in the same pass.
 * The first version of this gate asked for one value at a time: each `findHex`
 * walked `src` again, read every file again and built a `new RegExp` for every
 * line of every file — ~32 traversals for this file's own value list, ~24s, and
 * a test that timed out under a loaded suite while passing on its own. The
 * values are not the expensive part; re-reading the tree is. The registers below
 * are named here rather than passed in, so a value added to a register is
 * scanned without anyone remembering to extend a call list. */
const WATCHED = (): string[] => [
  ...PLACEHOLDER_LIGHT,
  ...Object.keys(PLACEHOLDER_DARK_SHARED),
  ...Object.keys(BRAND_MARKS),
  // The canvas ink. CANVAS_INK_REGISTER is keyed by file path, not by value, so
  // it contributes no value here — the one value it registers is named directly.
  '1A1A1A',
];

/* Occurrences of a hex as code, not comment. A trailing `//` comment is stripped;
 * a line that is only a comment is skipped; the match must be a full six-digit
 * hex not followed by another hex digit, so an #RRGGBBAA alpha variant is a
 * different token, not this one. Same rules as scripts/count-color-roles.mjs.
 * One shared regex serves every line: `matchAll` copies the regex rather than
 * advancing this one's `lastIndex`, so the per-line carry-over that made the
 * original build a fresh expression per line cannot happen here. */
const HEX_IN_CODE = /#([0-9a-fA-F]{6})(?![0-9a-f])/g;
const CANVAS_INK_FALLBACK = /(\?\?|\|\|)\s*['"]#1a1a1a['"]/i;

let scan: Scan | null = null;
const scanSources = (): Scan => {
  if (scan) return scan;
  const watched = new Set(WATCHED().map((v) => v.toUpperCase()));
  const hex = new Map<string, Hit[]>();
  const canvasInkDefaults: string[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file).replace(/\\/g, '/');
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (/^(\/\/|\*|\/\*|\*\/)/.test(trimmed)) continue;
      const code = lines[i].replace(/\/\/.*$/, '');
      // A `?? '#1a1a1a'` beside the definition is a second default being
      // invented at a call site; that is a different question from "where is
      // this hex written", so it is recorded beside the hit, not as one.
      if (rel !== CANVAS_INK_DEFINITION && CANVAS_INK_FALLBACK.test(code)) {
        canvasInkDefaults.push(`${rel}:${i + 1}  "${trimmed.slice(0, 80)}"`);
      }
      for (const m of code.matchAll(HEX_IN_CODE)) {
        const value = m[1].toUpperCase();
        if (!watched.has(value)) continue;
        const bucket = hex.get(value);
        if (bucket) bucket.push({ file: rel, line: i + 1 });
        else hex.set(value, [{ file: rel, line: i + 1 }]);
      }
    }
  }
  scan = { hex, canvasInkDefaults };
  return scan;
};

/** Occurrences of one upper-case hex outside its own definition file. */
const findHex = (value: string): Hit[] => scanSources().hex.get(value.toUpperCase()) ?? [];

const outside = (value: string, ...definitions: string[]) =>
  findHex(value).filter((h) => !definitions.includes(h.file));

/* ── placeholder artwork tones ───────────────────────────────────────
 * Light tones: unique to the placeholder module — nothing else in the tree
 * uses these seven values (measured 2026-11-04: zero outside the module).
 * Dark tones: deliberately *not* claimed unique. The dark placeholder pairs
 * sit on the same charcoal family the theme publishes as its surface ramp and
 * the creator finish presets draw from; they are tracked as ceilings outside
 * the module so a new stray copy of '#222222' in a random component fails,
 * while the theme's own ramp keeps its numbers. '#1A1A1A' is excluded from
 * the placeholder registry entirely: it is the canvas-ink role below, and the
 * placeholder borrowing the same starting ink is why the two placeholders
 * agree with the canvas they sit on.
 */
const PLACEHOLDER_LIGHT = PLACEHOLDER_GRADIENT_PAIRS_LIGHT.flat().map((v) => v.slice(1).toUpperCase());
const PLACEHOLDER_DARK_SHARED: Record<string, { ceiling: number; reason: string }> = {
  '141414': { ceiling: 4, reason: 'the theme surface ramp: constants/colors.ts (surface, row) and its generated-token mirror coreTokens.generated.ts' },
  '1F1F1F': { ceiling: 3, reason: 'constants/colors.ts surfaceRaised + generated mirror + finishPalette preset stop (creator content data)' },
  '181818': { ceiling: 1, reason: "ThemeContext.tsx high-contrast variant override of surface" },
  '1C1C1C': { ceiling: 2, reason: 'constants/colors.ts surfaceAlt + generated mirror' },
  '222222': { ceiling: 1, reason: 'ThemeContext.tsx high-contrast variant override of surfaceAlt' },
  '161616': { ceiling: 0, reason: 'unique to the definition file (avatar fallback + pair 3 endpoint)' },
  '1B1B1B': { ceiling: 0, reason: 'unique to the definition file (pair 4 endpoint)' },
};

/* ── canvas ink default ──────────────────────────────────────────────
 * POSTER_DEFAULT_BACKGROUND is the single definition of the default canvas.
 * Outside the definition file the value may appear only as data that *carries
 * a color choice*, never as a fallback that re-derives the default. A
 * `?? '#1a1a1a'` / `|| '#1a1a1a'` outside the definition is a second default
 * being invented at a call site — wave-36 closed eight of those; zero remain,
 * and this gate keeps them at zero.
 */
const CANVAS_INK_REGISTER: Record<string, { ceiling: number; reason: string }> = {
  // A placeholder tone that happens to start at the canvas ink: the dark
  // placeholder pair deliberately begins where the canvas does, so an empty
  // poster-frame placeholder is indistinguishable from the frame it fills.
  [PLACEHOLDER_DEFINITION]: { ceiling: 1, reason: 'dark placeholder pair 1 start endpoint — artwork tone sharing the ink by design; the pair is defined in theme/gradients.ts and re-exported by the placeholder module' },
  // The live theme palette (ThemeContext builds its colors from this table) and
  // its generated-token mirror publish *other roles* — input, rowPressed, a
  // deep-charcoal ramp entry — that happen to equal this value. They are those
  // roles' definitions, not copies of the canvas ink; the token pipeline
  // (packages/tokens → coreTokens.generated.ts) owns the mirrors.
  'constants/colors.ts': { ceiling: 3, reason: 'theme palette roles input/rowPressed + charcoal ramp entry — palette definitions of other roles, not a canvas default' },
  'theme/coreTokens.generated.ts': { ceiling: 2, reason: 'generated from packages/tokens/tokens.json — pipeline output' },
  // Authored template and option data: a template choosing an ink is a content
  // decision; changing these would change the templates, not the role.
  'creator/core/templates/posterTemplates.ts': { ceiling: 10, reason: 'authored poster template canvas/layer data' },
  'creator/core/templates/lookTemplates.ts': { ceiling: 9, reason: 'authored look template canvas/layer data' },
  'creator/surfaces/CreatorSettingsSheet.tsx': { ceiling: 2, reason: 'background option presets (the "Dark" swatch, the "Gold Fade" gradient start) — user-facing choices, offered explicitly' },
  'creator/surfaces/pickers/QuestionPicker.tsx': { ceiling: 1, reason: 'question-card swatch palette — documented content data' },
  'creator/surfaces/pickers/CountdownPicker.tsx': { ceiling: 1, reason: 'countdown-card swatch palette — documented content data' },
  'services/moodboardApi.ts': { ceiling: 1, reason: "demo theme data ('theme-noir') served as content" },
};

/* ── external brand marks ───────────────────────────────────────────
 * A brand color belongs to whoever owns it. Each of these appears exactly once
 * in this tree beside the mark it draws (payment network row glyphs, the
 * WhatsApp invite action, the Google/Facebook account rows). A second copy of
 * the same hex is how a brand goes stale when the owner rebrands; one copy is
 * the whole relationship.
 */
const BRAND_MARKS: Record<string, string> = {
  '1A1F71': 'Visa', 'EB001B': 'Mastercard', '2E77BC': 'American Express', 'FF6000': 'Discover',
  '25D366': 'WhatsApp', '4285F4': 'Google', '1877F2': 'Facebook',
};

describe('a color role is defined in one place and its uses are registered', () => {
  it('the canvas-ink default is one named constant, and no call site invents its own fallback to it', () => {
    expect(POSTER_DEFAULT_BACKGROUND).toBe('#1a1a1a');
    // Collected in the same pass as the occurrences above: "this hex appears
    // here" and "this hex appears here as a fallback someone re-derived" are two
    // questions about the same read of the tree.
    const fallbacks = scanSources().canvasInkDefaults;
    // Wave-36 closed eight such sites (PosterHighlightViewer, PosterViewer,
    // postersApi story cache, the pages schema default, the video-export
    // predicate, BackgroundSheet x2, PosterViewer's text-frame fallback). This
    // must stay empty; a new one is a second default.
    expect(fallbacks).toEqual([]);
  });

  it('the canvas ink appears outside its definition only at registered data files, within ceiling', () => {
    const hits = outside('1A1A1A', CANVAS_INK_DEFINITION);
    const counts = hits.reduce<Record<string, number>>((acc, h) => {
      acc[h.file] = (acc[h.file] ?? 0) + 1;
      return acc;
    }, {});
    const violations = Object.entries(counts)
      .filter(([file, count]) => count > (CANVAS_INK_REGISTER[file]?.ceiling ?? -1))
      .map(([file, count]) => `${file} ×${count} — ${CANVAS_INK_REGISTER[file] ? `ceiling ${CANVAS_INK_REGISTER[file].ceiling}` : 'not on the register'}`);
    console.log('[canvas ink] occurrences outside the definition:', hits.length, JSON.stringify(counts));
    expect(violations).toEqual([]);
  });

  it('placeholder light tones are unique to the placeholder definition', () => {
    const strays = PLACEHOLDER_LIGHT.flatMap((v) => outside(v, PLACEHOLDER_MODULE, PLACEHOLDER_DEFINITION).map((h) => `#${v} at ${h.file}:${h.line}`));
    expect(strays).toEqual([]);
  });

  it('placeholder dark tones outside the definition stay at the theme ramp and preset data', () => {
    const strays: string[] = [];
    for (const [value, { ceiling, reason }] of Object.entries(PLACEHOLDER_DARK_SHARED)) {
      const hits = outside(value, PLACEHOLDER_MODULE, PLACEHOLDER_DEFINITION);
      if (hits.length > ceiling) {
        strays.push(`#${value}: ${hits.length} outside the definition, ceiling ${ceiling} (${reason}) — ${hits.map((h) => `${h.file}:${h.line}`).join(', ')}`);
      }
    }
    expect(strays).toEqual([]);
  });

  it('both placeholder consumers read the shared module and define no tones of their own', () => {
    const consumers = ['components/ImageEmptyGraphic.tsx', 'components/flagship/FlagshipProfileMedia.tsx'];
    const tables = [...PLACEHOLDER_GRADIENT_PAIRS_LIGHT.flat(), ...PLACEHOLDER_GRADIENT_PAIRS_DARK.flat(),
      ...AVATAR_FALLBACK_GRADIENT.light, ...AVATAR_FALLBACK_GRADIENT.dark].map((v) => v.toUpperCase());
    const problems: string[] = [];
    for (const rel of consumers) {
      const text = readFileSync(path.join(SRC, rel), 'utf8');
      if (!text.includes('mediaPlaceholderGradients')) problems.push(`${rel}: does not import the placeholder module`);
      const lines = text.split(/\r?\n/);
      lines.forEach((ln, i) => {
        const trimmed = ln.trim();
        if (/^(\/\/|\*|\/\*|\*\/)/.test(trimmed)) return;
        const code = ln.replace(/\/\/.*$/, '');
        for (const m of code.matchAll(/#[0-9a-fA-F]{6}(?![0-9a-f])/g)) {
          if (tables.includes(m[0].toUpperCase())) problems.push(`${rel}:${i + 1} defines a placeholder tone inline: ${m[0]}`);
        }
      });
    }
    expect(problems).toEqual([]);
  });

  it('each external brand hex is used exactly where its mark is drawn', () => {
    const violations: string[] = [];
    for (const [value, brand] of Object.entries(BRAND_MARKS)) {
      const hits = findHex(value);
      if (hits.length > 1) violations.push(`#${value} (${brand}) appears ${hits.length}×: ${hits.map((h) => `${h.file}:${h.line}`).join(', ')}`);
    }
    // Printed even when clean: the point of the ratchet is visibility.
    console.log('[brand marks] single-sourced:', Object.keys(BRAND_MARKS).length - violations.length, 'of', Object.keys(BRAND_MARKS).length);
    expect(violations).toEqual([]);
  });
});
