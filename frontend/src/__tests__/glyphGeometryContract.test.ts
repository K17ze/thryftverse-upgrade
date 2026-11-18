/**
 * Glyph geometry contract — the icon grammar, held by source instead of trust.
 *
 * Three places draw glyphs in this app:
 *
 *   components/common/AppGlyph.tsx      41 curated coolicons paths (MIT,
 *                                       © Kryston Schwarze); one stroke system
 *                                       applied uniformly at render.
 *   components/common/HouseGlyphs.tsx   the seven nouns this product owns —
 *                                       outline + filled states of one drawing.
 *   creator/controls/glyphs/*.tsx       the CreatorGlyph tool set — outline and
 *                                       selected variants of each tool.
 *
 * All three document the same grammar: a 24 grid, every coordinate inside it,
 * and one declared line weight per file. Each of those promises used to live in
 * a comment. This test is the ratchet that keeps them true: it walks every
 * glyph-defining module it can resolve and holds every `d="..."`/registry path
 * literal to four rules —
 *
 * Discovery counts drawings, not file names: a module is in scope when it is a known
 * module or known directory, when its path says glyph and it carries path data, or when
 * it defines a `<Something>Glyph` component with path data in it. The third clause was
 * added after `.flagship/scripts/glyph-module-inventory.mjs` found exactly one glyph set
 * the first two clauses could not see — three chart-type marks drawn inside the co-own
 * candle chart on a private 16-unit grid. They now live in `components/charts/` on the
 * 24 grid; the clause is what stops the next one being drawn inside a feature.
 *
 *   1. it parses as strict SVG path data (M/L/C/A/Q/Z/H/V/S/T and their
 *      relative forms, resolved to absolute coordinates);
 *   2. every declared coordinate lands inside the file's grid plus a
 *      half-unit bleed for stroke overshoot;
 *   3. stroke-width literals belong to the file's declared set (its
 *      STROKE/STROKE_WIDTH/DETAIL_STROKE constants or the shared
 *      ./glyphShared grammar), and every <Path> declares its paint unless
 *      the file paints inherited stroke at the <Svg> level — the two
 *      conventions these files document;
 *   4. no path is registered under two names — the same silhouette sold
 *      twice is how a registry quietly fills with aliases.
 *
 * What is deliberately not a violation is named below, with the reason. Like
 * the KNOWN_DRIFT list in typeFloorContract: when the offender is removed the
 * exception must be removed too — the test fails until both are gone.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
/** Stroke overshoot allowed past the declared grid edge. */
const BLEED = 0.5;
/** Every glyph grammar documents 24; files only say so via GRID/VIEWBOX/viewBox. */
const DEFAULT_GRID = 24;

/** Same walk as typeFloorContract.test.ts — every product source file. */
const collectSourceFiles = (): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(entry.name) && !/__tests__|\.test\.|\.spec\./.test(entry.name)) out.push(p);
    }
  };
  walk(SRC);
  return out;
};

// ── Module discovery ─────────────────────────────────────────────────

const KNOWN_MODULES = [
  'components/common/AppGlyph.tsx',
  'components/common/HouseGlyphs.tsx',
];
const KNOWN_DIRS = ['creator/controls/glyphs'];

const STRING_RE = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g;
/** Path data starts with a moveto: M or m followed by a number/sign/space. */
const PATH_LIKE = /^\s*[Mm](?=[\s\-+.0-9])/;
const D_ATTR_RE = /\bd\s*=\s*(["'])([^"'\n]*)\1/g;
/** A component named `<Something>Glyph` — a drawing, whatever file it lives in. */
const GLYPH_COMPONENT_RE = /(function|const)\s+[A-Z][A-Za-z0-9_]*Glyph[A-Za-z0-9_]*\s*[=(]/;

const isGlyphModule = (abs: string): boolean => {
  const rel = relative(SRC, abs).replace(/\\/g, '/');
  if (KNOWN_MODULES.includes(rel)) return true;
  if (KNOWN_DIRS.some((dir) => rel.startsWith(`${dir}/`))) return true;
  const text = readFileSync(abs, 'utf8');
  const carriesPathData = () => {
    for (const m of text.matchAll(STRING_RE)) if (PATH_LIKE.test(m[1] ?? m[2])) return true;
    return false;
  };
  // Future glyph modules get swept in: a *glyph* file carrying path data is a
  // glyph-defining module whether it was known when this test was written or not.
  if (/glyph/i.test(rel) && carriesPathData()) return true;
  // …and a file that does not have the word glyph in its name but draws one.
  // Measured 2026-11-10: `components/coown/CoOwnCandleChart.tsx` carried three
  // chart-type marks on a private 16-unit grid with its own stroke weights, and this
  // walk could not see them because it was looking for glyph files, not glyphs. A
  // grammar is only as wide as the walk that enforces it, so the drawing counts, not
  // the filename. (`.flagship/scripts/glyph-module-inventory.mjs` reports the same
  // measurement outside the test.)
  if (carriesPathData() && GLYPH_COMPONENT_RE.test(text)) return true;
  return false;
};

// ── Strict path-data parser ──────────────────────────────────────────
// A tokenizer + segment walker. Every command's arity is enforced, implicit
// repetition and post-moveto implicit lineto follow the SVG grammar, lowercase
// commands resolve against the running point, and arc flags must be 0 or 1.
// Anything left over — a stray letter, a truncated run, a missing argument —
// throws. Returns every absolute coordinate the data declares (control points
// included; arc radii/rotation/flags are not coordinates).

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const IS_COMMAND = /[AaCcHhLlMmQqSsTtVvZz]/;
const NUMBER_RE = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

const parsePathData = (d: string): { coords: Array<[number, number]> } => {
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let sawMove = false;
  const coords: Array<[number, number]> = [];
  const skipSep = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i += 1;
  };
  const readNum = (): number => {
    skipSep();
    NUMBER_RE.lastIndex = i;
    const m = NUMBER_RE.exec(d);
    if (!m) throw new Error(`expected a number at offset ${i}`);
    i += m[0].length;
    return Number(m[0]);
  };
  const readPair = (rel: boolean): [number, number] => {
    const x = readNum();
    const y = readNum();
    return [rel ? x + cx : x, rel ? y + cy : y];
  };
  while (true) {
    skipSep();
    if (i >= d.length) break;
    const c = d[i];
    if (!IS_COMMAND.test(c)) throw new Error(`expected a command at offset ${i} ("${d.slice(i, i + 16)}")`);
    i += 1;
    const upper = c.toUpperCase();
    const rel = c !== upper;
    if (upper === 'Z') {
      cx = sx;
      cy = sy;
      continue;
    }
    if (!sawMove && upper !== 'M') throw new Error('path data must open with a moveto');
    let groups = 0;
    let eff = upper;
    while (true) {
      skipSep();
      if (i >= d.length || IS_COMMAND.test(d[i])) break;
      if (eff === 'M' && groups > 0) eff = 'L'; // implicit lineto after the first moveto pair
      if (eff === 'M') {
        [cx, cy] = readPair(rel);
        sx = cx;
        sy = cy;
        sawMove = true;
        coords.push([cx, cy]);
      } else if (eff === 'L' || eff === 'T') {
        [cx, cy] = readPair(rel);
        coords.push([cx, cy]);
      } else if (eff === 'H') {
        cx = readNum() + (rel ? cx : 0);
        coords.push([cx, cy]);
      } else if (eff === 'V') {
        cy = readNum() + (rel ? cy : 0);
        coords.push([cx, cy]);
      } else if (eff === 'C') {
        const [x1, y1] = readPair(rel);
        const [x2, y2] = readPair(rel);
        [cx, cy] = readPair(rel);
        coords.push([x1, y1], [x2, y2], [cx, cy]);
      } else if (eff === 'S' || eff === 'Q') {
        const [x1, y1] = readPair(rel);
        [cx, cy] = readPair(rel);
        coords.push([x1, y1], [cx, cy]);
      } else if (eff === 'A') {
        readNum(); // rx — a radius, not a coordinate
        readNum(); // ry
        readNum(); // rotation — degrees, not a coordinate
        const laf = readNum();
        const sf = readNum();
        if ((laf !== 0 && laf !== 1) || (sf !== 0 && sf !== 1))
          throw new Error(`arc flags must be 0 or 1, got ${laf},${sf}`);
        cx = readNum() + (rel ? cx : 0);
        cy = readNum() + (rel ? cy : 0);
        coords.push([cx, cy]);
      }
      groups += 1;
    }
    if (groups === 0) throw new Error(`command "${c}" takes ${ARITY[upper]} numbers, got none`);
  }
  if (!sawMove) throw new Error('path data with no moveto draws nothing');
  return { coords };
};

// ── Per-module analysis ──────────────────────────────────────────────

const OWNER_RE = /^(?:export\s+)?function\s+(\w+)|^const\s+(\w+)|^\s*'([^'\n]+)'\s*:/gm;
const STROKE_CONST_RE = /const\s+\w*STROKE\w*\s*=\s*([\d.]+)/g;
const GRID_CONST_RE = /const\s+(?:GRID|VIEWBOX|GRID_SIZE)\s*=\s*([\d.]+)/;
const STROKE_LITERAL_RE = /strokeWidth\s*=\s*(?:"([\d.]+)"|\{\s*(-?[\d.]+)\s*\})/g;
const SHAPE_RE = /<(Rect|Circle|Ellipse|Line)\b[^>]*>/g;
const NUM_ATTR_RE = /(\w+)\s*=\s*(?:"(-?[\d.]+)"|\{\s*(-?[\d.]+)\s*\})/g;
const ANY_ELEMENT_RE = /<([A-Z][A-Za-z]*)\b/g;
/** Elements this contract models for geometry. */
const KNOWN_ELEMENTS = new Set(['Path', 'Rect', 'Circle', 'Ellipse', 'Line', 'G', 'Svg']);
/** The SVG vocabulary a glyph module could draw with. Any of these outside
 *  KNOWN_ELEMENTS carries geometry the audit cannot see, so it gets named —
 *  model it or remove it. (Generic type params like <Record> are not in the
 *  vocabulary and are ignored.) */
const SVG_VOCAB = new Set([
  ...KNOWN_ELEMENTS,
  'Polyline',
  'Polygon',
  'Defs',
  'ClipPath',
  'Mask',
  'Pattern',
  'Image',
  'Text',
  'TSpan',
  'TextPath',
  'Use',
  'Symbol',
  'Marker',
  'LinearGradient',
  'RadialGradient',
  'Stop',
  'ForeignObject',
]);

interface PathEntry {
  raw: string;
  owner: string;
  index: number;
}

interface GlyphModule {
  rel: string;
  text: string;
  grid: number;
  declaredStrokes: Set<number>;
  paths: PathEntry[];
  /** strokeWidth="N" / strokeWidth={N} bare numeric literals. */
  strokeLiterals: Array<{ value: number; index: number }>;
  /** Coordinates derived from literal-attr shape elements (Rect/Circle/Line/Ellipse). */
  shapeCoords: Array<{ value: number; label: string; index: number }>;
  /** d="..." attributes whose content is empty or not path data. */
  corruptDAttrs: string[];
  /** 'key' entries inside an APP_GLYPH_REGISTRY-style block, and non-path values. */
  registryKeys: string[];
  corruptRegistryValues: string[];
  /** <Element> names the contract does not model. */
  unmodelledElements: string[];
  /** true when <Svg> carries stroke — the inherited-paint convention. */
  svgPaints: boolean;
  /** <Path ...> tags declaring neither stroke= nor fill=. */
  unpaintedPaths: number;
}

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;

const analyseModule = (abs: string): GlyphModule => {
  const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
  const rel = relative(SRC, abs).replace(/\\/g, '/');

  // Owners: the nearest preceding declaration — an exported Glyph function,
  // a top-level const (HouseGlyphs' Drawn records), or a 'key': registry label.
  const owners: Array<{ index: number; name: string }> = [];
  for (const m of text.matchAll(OWNER_RE)) owners.push({ index: m.index, name: m[1] ?? m[2] ?? m[3] });
  owners.sort((a, b) => a.index - b.index);
  const ownerOf = (index: number) => {
    let name = rel;
    for (const o of owners) {
      if (o.index > index) break;
      name = o.name;
    }
    return name;
  };

  const grid = Number(GRID_CONST_RE.exec(text)?.[1] ?? DEFAULT_GRID);
  const declaredStrokes = new Set<number>();
  for (const m of text.matchAll(STROKE_CONST_RE)) declaredStrokes.add(Number(m[1]));
  if (/from\s+['"]\.\/glyphShared['"]/.test(text)) {
    const shared = readFileSync(join(dirname(abs), 'glyphShared.ts'), 'utf8');
    for (const m of shared.matchAll(STROKE_CONST_RE)) declaredStrokes.add(Number(m[1]));
  }

  const paths: PathEntry[] = [];
  for (const m of text.matchAll(STRING_RE)) {
    const raw = m[1] ?? m[2];
    if (PATH_LIKE.test(raw)) paths.push({ raw, index: m.index, owner: ownerOf(m.index) });
  }

  const corruptDAttrs: string[] = [];
  for (const m of text.matchAll(D_ATTR_RE)) {
    if (!PATH_LIKE.test(m[2])) corruptDAttrs.push(`line ${lineOf(text, m.index)}: d="${m[2].slice(0, 48)}"`);
  }

  // A 'NAME': [...] registry block (APP_GLYPH_REGISTRY) — keys must be unique
  // and every value literal must be path data.
  const registryKeys: string[] = [];
  const corruptRegistryValues: string[] = [];
  const regStart = /\w*REGISTRY\s*=\s*\{/.exec(text);
  if (regStart) {
    let depth = 0;
    let end = text.length;
    for (let k = regStart.index + regStart[0].length - 1; k < text.length; k += 1) {
      if (text[k] === '{') depth += 1;
      else if (text[k] === '}' && (depth -= 1) === 0) {
        end = k;
        break;
      }
    }
    for (const m of text.matchAll(STRING_RE)) {
      if (m.index < regStart.index || m.index > end) continue;
      const raw = m[1] ?? m[2];
      if (/^\s*:/.test(text.slice(m.index + m[0].length))) registryKeys.push(raw);
      else if (!PATH_LIKE.test(raw))
        corruptRegistryValues.push(`line ${lineOf(text, m.index)}: "${raw.slice(0, 48)}"`);
    }
  }

  const strokeLiterals: GlyphModule['strokeLiterals'] = [];
  for (const m of text.matchAll(STROKE_LITERAL_RE)) {
    strokeLiterals.push({ value: Number(m[1] ?? m[2]), index: m.index });
  }

  const shapeCoords: GlyphModule['shapeCoords'] = [];
  for (const m of text.matchAll(SHAPE_RE)) {
    const attrs = new Map<string, number>();
    for (const a of m[0].matchAll(NUM_ATTR_RE)) attrs.set(a[1], Number(a[2] ?? a[3]));
    const push = (value: number | undefined, label: string) => {
      if (value !== undefined) shapeCoords.push({ value, label: `${m[1]} ${label}`, index: m.index });
    };
    if (m[1] === 'Rect') {
      push(attrs.get('x'), 'x');
      push(attrs.get('y'), 'y');
      push(attrs.has('x') && attrs.has('width') ? attrs.get('x')! + attrs.get('width')! : undefined, 'x+width');
      push(attrs.has('y') && attrs.has('height') ? attrs.get('y')! + attrs.get('height')! : undefined, 'y+height');
    } else if (m[1] === 'Circle') {
      push(attrs.has('cx') && attrs.has('r') ? attrs.get('cx')! - attrs.get('r')! : undefined, 'cx-r');
      push(attrs.has('cx') && attrs.has('r') ? attrs.get('cx')! + attrs.get('r')! : undefined, 'cx+r');
      push(attrs.has('cy') && attrs.has('r') ? attrs.get('cy')! - attrs.get('r')! : undefined, 'cy-r');
      push(attrs.has('cy') && attrs.has('r') ? attrs.get('cy')! + attrs.get('r')! : undefined, 'cy+r');
    } else if (m[1] === 'Ellipse') {
      push(attrs.has('cx') && attrs.has('rx') ? attrs.get('cx')! - attrs.get('rx')! : undefined, 'cx-rx');
      push(attrs.has('cx') && attrs.has('rx') ? attrs.get('cx')! + attrs.get('rx')! : undefined, 'cx+rx');
      push(attrs.has('cy') && attrs.has('ry') ? attrs.get('cy')! - attrs.get('ry')! : undefined, 'cy-ry');
      push(attrs.has('cy') && attrs.has('ry') ? attrs.get('cy')! + attrs.get('ry')! : undefined, 'cy+ry');
    } else {
      for (const k of ['x1', 'y1', 'x2', 'y2']) push(attrs.get(k), k);
    }
  }

  const unmodelledElements = [
    ...new Set([...text.matchAll(ANY_ELEMENT_RE)].map((m) => m[1]).filter((el) => SVG_VOCAB.has(el) && !KNOWN_ELEMENTS.has(el))),
  ];
  const svgPaints = /<Svg\b[^>]*\bstroke=/.test(text);
  const unpaintedPaths = svgPaints
    ? 0
    : [...text.matchAll(/<Path\b[^>]*>/g)].filter((m) => !/\bstroke=/.test(m[0]) && !/\bfill=/.test(m[0])).length;

  return {
    rel,
    text,
    grid,
    declaredStrokes,
    paths,
    strokeLiterals,
    shapeCoords,
    corruptDAttrs,
    registryKeys,
    corruptRegistryValues,
    unmodelledElements,
    svgPaints,
    unpaintedPaths,
  };
};

const normalizePath = (raw: string) => raw.trim().replace(/[\s,]+/g, ' ');

// ── Named exceptions, measured at write time ─────────────────────────
// Each entry must remain true: if the offender is fixed, deleting the entry is
// the same edit. That is the ratchet — exceptions shrink, they do not grow.

/** Stroke-width literals outside the file's declared set, and why they are not
 *  a violation. */
const STROKE_LITERAL_ALLOWLIST = new Map<string, { values: Set<number>; reason: string }>([
]);

/** One silhouette intentionally shared across owners, and why. */
const SHARED_MOTIFS = new Map<string, { file: string; owners: [string, string]; reason: string }>([
  [
    'M3.5 9v6h4l5.5 4.4V4.6L7.5 9H3.5z',
    {
      file: 'creator/controls/glyphs/toolGlyphs.tsx',
      owners: ['AudioGlyph', 'AudioMutedGlyph'],
      reason: 'the muted state of the audio tool is the same speaker body under a cross',
    },
  ],
]);

/** Files that draw SVG but are not glyph modules — each must say what class of
 *  vector it is. GAP-ICO-06: every owned vector is classified glyph or non-glyph;
 *  an unlisted svg-drawing file is an unclassified vector and fails. Measured
 *  2026-11-17: 22 svg-drawing files app-wide — 8 inside this contract's glyph
 *  walk, the rest named below with their class. */
const NON_GLYPH_VECTOR_REGISTER = new Map<string, string>([
  [
    'components/primitives/AppCheckbox.tsx',
    'the check mark is part of the checkbox control\'s own drawing — a functional primitive, not an icon and not artwork',
  ],
  [
    'components/coown/CoOwnPriceChart.tsx',
    'data visualization — the co-own price/ candle chart surface',
  ],
  [
    'components/coown/CoOwnPortfolioAllocation.tsx',
    'data visualization — portfolio allocation chart',
  ],
  [
    'components/listing/UploadProgressRing.tsx',
    'data visualization — upload progress ring',
  ],
  [
    'components/flagship/FlagshipProfileMedia.tsx',
    'media frame treatment — gradient/typography overlay on profile media, not a glyph',
  ],
  [
    'components/sellerfulfilment/DropoffCode.tsx',
    'scannable code graphic for courier drop-off — content artwork, not an icon',
  ],
  [
    'creator/controls/CreatorGlyph.tsx',
    'glyph-layer plumbing — renders the registered creator glyph modules; draws no vector of its own',
  ],
  [
    'creator/canvas/layers/TextLayerContent.tsx',
    'canvas text rendering — draws the text layer\'s glyphs onto the composition surface',
  ],
  [
    'creator/capture/camera/FocusReticle.tsx',
    'camera focus overlay — functional viewfinder chrome',
  ],
  [
    'creator/capture/camera/RecordingRing.tsx',
    'recording-state ring — functional capture chrome',
  ],
  [
    'creator/shared/emojiArtworkIcon.tsx',
    'emoji artwork fallback — colored-emoji presentation, not a line glyph',
  ],
  [
    'creator/tools/text/textEditorPreview.tsx',
    'text-editing preview surface — renders the edited text treatment',
  ],
]);

// ── The contract ─────────────────────────────────────────────────────

describe('glyph geometry contract', () => {
  const modules = collectSourceFiles().filter(isGlyphModule).map(analyseModule);
  const paths = modules.flatMap((m) =>
    m.paths.map((p) => ({ ...p, file: m.rel, line: lineOf(m.text, p.index) })),
  );

  it('resolves every glyph-defining module it claims to audit', () => {
    const missing = KNOWN_MODULES.filter((rel) => !modules.some((m) => m.rel === rel));
    expect(missing, `glyph modules named in the contract but not found: ${missing.join(', ')}`).toEqual([]);
    const creatorModules = modules.filter((m) => m.rel.startsWith('creator/controls/glyphs/'));
    expect(
      creatorModules.length,
      `creator glyph modules resolved: ${creatorModules.map((m) => m.rel).join(', ')}`,
    ).toBeGreaterThanOrEqual(6);
    // AppGlyph documents "41 glyphs curated" — a new curation raises this
    // deliberately; a drop means the registry lost entries.
    const appGlyph = modules.find((m) => m.rel === 'components/common/AppGlyph.tsx');
    expect(appGlyph?.registryKeys.length ?? 0, `AppGlyph registry entries: ${appGlyph?.registryKeys.length}`).toBeGreaterThanOrEqual(41);
    // Coverage floor: measured at write time — 204 path literals across 8
    // modules. Fewer than this means the walk stopped seeing geometry it is
    // meant to hold; more is always allowed.
    expect(paths.length, `${paths.length} path literals resolved; the measured baseline is 204`).toBeGreaterThanOrEqual(200);
  });

  it('parses every path literal as strict SVG path data', () => {
    const offenders: string[] = [];
    for (const p of paths) {
      try {
        parsePathData(p.raw);
      } catch (e) {
        offenders.push(`${p.file}:${p.line} ${p.owner} — ${(e as Error).message}`);
      }
    }
    for (const m of modules) {
      for (const bad of m.corruptDAttrs) offenders.push(`${m.rel} ${bad} is not valid path data`);
      for (const bad of m.corruptRegistryValues) offenders.push(`${m.rel} ${bad} sits in the registry but is not path data`);
    }
    expect(offenders, `unparseable or corrupt path data:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps every declared coordinate inside its file grid', () => {
    const offenders: string[] = [];
    for (const m of modules) {
      const lo = -BLEED;
      const hi = m.grid + BLEED;
      const check = (value: number, label: string, index: number) => {
        if (value < lo || value > hi)
          offenders.push(`${m.rel}:${lineOf(m.text, index)} ${label} = ${value}, outside [${lo}, ${hi}] of grid ${m.grid}`);
      };
      for (const p of m.paths) {
        let parsed: { coords: Array<[number, number]> } | null = null;
        try {
          parsed = parsePathData(p.raw);
        } catch {
          continue; // the parse rule names it
        }
        for (const [x, y] of parsed.coords) {
          check(x, `${p.owner} x`, p.index);
          check(y, `${p.owner} y`, p.index);
        }
      }
      for (const s of m.shapeCoords) check(s.value, s.label, s.index);
      for (const el of m.unmodelledElements)
        offenders.push(`${m.rel} <${el}> carries geometry this contract cannot see — model it or remove it`);
    }
    expect(offenders, `coordinates outside the declared grid:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps stroke discipline per each file’s declared convention', () => {
    const offenders: string[] = [];
    for (const m of modules) {
      const allowed = STROKE_LITERAL_ALLOWLIST.get(m.rel)?.values ?? new Set<number>();
      for (const lit of m.strokeLiterals) {
        if (!m.declaredStrokes.has(lit.value) && !allowed.has(lit.value))
          offenders.push(
            `${m.rel}:${lineOf(m.text, lit.index)} strokeWidth ${lit.value} is not in the file's declared set {${[
              ...m.declaredStrokes,
            ].join(', ')}}`,
          );
      }
      if (m.unpaintedPaths > 0)
        offenders.push(
          `${m.rel}: ${m.unpaintedPaths} <Path> element(s) declare neither stroke nor fill and the file's <Svg> does not paint inherited stroke`,
        );
    }
    // Ratchet side of the allowlist: an exception that no longer occurs is a
    // stale claim — remove the entry with the offender.
    for (const [rel, entry] of STROKE_LITERAL_ALLOWLIST) {
      const m = modules.find((mod) => mod.rel === rel);
      for (const value of entry.values)
        expect(
          m?.strokeLiterals.some((lit) => lit.value === value) ?? false,
          `${rel} no longer uses strokeWidth ${value} (${entry.reason}) — delete it from STROKE_LITERAL_ALLOWLIST`,
        ).toBe(true);
    }
    expect(offenders, `stroke discipline violations:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('registers no silhouette under two names', () => {
    const offenders: string[] = [];
    const seenMotifs = new Map<string, Set<string>>();
    for (const m of modules) {
      const byPath = new Map<string, Set<string>>();
      for (const p of m.paths) {
        const norm = normalizePath(p.raw);
        if (!byPath.has(norm)) byPath.set(norm, new Set());
        byPath.get(norm)!.add(p.owner);
      }
      for (const [norm, owners] of byPath) {
        if (owners.size < 2) continue;
        const motif = SHARED_MOTIFS.get(norm);
        if (motif && motif.file === m.rel) {
          seenMotifs.set(norm, owners);
          continue;
        }
        offenders.push(`${m.rel}: same path under ${[...owners].join(' + ')} — "${norm.slice(0, 56)}"`);
      }
      const keyCounts = new Map<string, number>();
      for (const k of m.registryKeys) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
      for (const [k, n] of keyCounts) if (n > 1) offenders.push(`${m.rel}: registry name '${k}' declared ${n} times`);
    }
    for (const [norm, motif] of SHARED_MOTIFS) {
      const owners = seenMotifs.get(norm);
      expect(
        owners && owners.size === motif.owners.length && motif.owners.every((o) => owners.has(o)),
        `shared motif "${norm.slice(0, 48)}" in ${motif.file} no longer spans exactly ${motif.owners.join(' + ')} (${motif.reason}) — update SHARED_MOTIFS`,
      ).toBe(true);
    }
    expect(offenders, `silhouettes registered under two names:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('classifies every owned vector — no svg drawing outside the glyph walk or the register', () => {
    // GAP-ICO-06's acceptance test: the scanner classifies every owned vector, 0
    // ambiguous. The walk above only sees glyph modules; this clause is the
    // other half — a file that draws SVG and is not a glyph module must be named
    // in NON_GLYPH_VECTOR_REGISTER with its class. "Draws SVG" means a
    // react-native-svg import or an <Svg> element; a bare path-*like* string
    // (postcodeLookup's "M1 2AB" is a Manchester postcode) is data, not a vector.
    const glyphModuleRels = new Set(modules.map((m) => m.rel));
    const drawsSvg = (text: string) =>
      /from\s+['"]react-native-svg['"]/.test(text) || /<Svg[\s>]/.test(text);
    const offenders: string[] = [];
    for (const abs of collectSourceFiles()) {
      const rel = relative(SRC, abs).replace(/\\/g, '/');
      if (glyphModuleRels.has(rel) || NON_GLYPH_VECTOR_REGISTER.has(rel)) continue;
      if (drawsSvg(readFileSync(abs, 'utf8')))
        offenders.push(`${rel} draws SVG but is neither a glyph module nor in NON_GLYPH_VECTOR_REGISTER — classify it`);
    }
    // Ratchet side: a register entry that no longer draws SVG is stale.
    for (const rel of NON_GLYPH_VECTOR_REGISTER.keys()) {
      expect(
        drawsSvg(readFileSync(join(SRC, rel), 'utf8')),
        `${rel} no longer draws SVG — remove it from NON_GLYPH_VECTOR_REGISTER`,
      ).toBe(true);
    }
    expect(offenders, `unclassified vectors:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('keeps drawn nouns off the borrowed family’s variant names', () => {
    // A noun this product drew is answered by the house layer when it is asked
    // for by its own name — but `name="analytics-outline"` asks the borrowed
    // family for ITS bar-chart mark and bypasses the house drawing entirely.
    // Measured once in CoOwnPriceChart, where the same file's chart-mode
    // toggle already asked `concept="analytics"`: one component, two drawings
    // of one noun. The noun list is parsed out of HouseGlyphs' own type union
    // so a noun added tomorrow is covered the day it is declared.
    const houseSrc = readFileSync(join(SRC, 'components/common/HouseGlyphs.tsx'), 'utf8');
    const union = /export type HouseGlyphName\s*=\s*([\s\S]*?);/.exec(houseSrc);
    expect(union, 'HouseGlyphName union not found in HouseGlyphs.tsx').not.toBeNull();
    const nouns = [...union![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(nouns.length, `house nouns parsed: ${nouns.join(', ')}`).toBeGreaterThanOrEqual(13);

    const offenders: string[] = [];
    for (const abs of collectSourceFiles()) {
      const text = readFileSync(abs, 'utf8');
      for (const m of text.matchAll(/\bname\s*=\s*["']([^"'\n]+)["']/g)) {
        const stem = /^(.*)-(?:outline|sharp)$/.exec(m[1]);
        if (stem && nouns.includes(stem[1]))
          offenders.push(
            `${relative(SRC, abs).replace(/\\/g, '/')}:${lineOf(text, m.index)} name="${m[1]}" — '${stem[1]}' is a drawn house noun; ask for it by its own name so AppIcon routes it to the house layer`,
          );
      }
    }
    expect(offenders, `borrowed-variant leaks of drawn nouns:\n${offenders.join('\n')}`).toEqual([]);
  });
});
