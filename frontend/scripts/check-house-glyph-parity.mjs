#!/usr/bin/env node
/**
 * check-house-glyph-parity.mjs — the rule the two house glyph layers describe.
 *
 * `web/src/components/ui/HouseGlyphs.tsx` is the original of this layer and
 * `frontend/src/components/common/HouseGlyphs.tsx` says, in its own first lines, that it is a port of it.
 * The reason both files give for keeping them in step is the same sentence: a house noun has to be
 * recognisably the same object on both platforms, and what makes it recognisable is *the geometry and its line
 * weight together*. The native layer goes further and publishes `HOUSE_GLYPH_GRAMMAR` "so a test and a review can
 * hold this layer to one rule instead of trusting a comment" — but until now nothing compared the two files. The
 * comparison existed only as a script in `.flagship/scripts/`, and `Design.md` said so out loud: "No gate enforces
 * this rule." This is the gate.
 *
 * What it requires. The two layers are *not* one layer, and the rule does not pretend they are: the native base is
 * 2.0 grid units and the web base is 1.6, and both files document why. What the gate holds them to is the
 * relationship between them —
 *
 *  1. shared-constant-drift      — everything the two files share must stay shared: the grid, the detail weight,
 *                                  the rendered-pixel floor, the grid clamp. A shared number drifting on one side is
 *                                  drift, not a decision.
 *  2. resolution-shape-drift     — the size ladder is one function, written twice: floor from MIN_RENDERED_PX × GRID
 *                                  ÷ size, clamped low by the base and high by the clamp, rounded to hundredths. If
 *                                  one side's function stops looking like that, the two trees no longer resolve sizes
 *                                  the same way and a noun stops being the same mark at the same size.
 *  3. ladder-order               — on each side, base < clamp < detail. A detail line thinner than the line it cuts
 *                                  is not a hole; a base heavier than the clamp turns line art into a filled blob.
 *  4. noun-geometry-drift        — for every noun drawn on both sides, in both states, the drawing primitives must
 *                                  match: the same paths, the same boxes, the same radii, in the same order. This is
 *                                  the half of "recognisably the same object" that a weight comparison cannot see.
 *  5. noun-registration-drift    — a noun registered with no drawing, or a drawing declared and never registered.
 *  6. noun-set-undisclosed       — a noun drawn on one side only is allowed (the native layer draws cases the web
 *                                  surface does not have), but it must be named in that file's own comments. An
 *                                  asymmetry a reader cannot see is an asymmetry nobody decided.
 *  7. prose-weight-claim         — a weight claim written in prose must equal the constant its wording names. This
 *                                  is the defect this layer actually had: both files described their clamp and their
 *                                  detail weight as 2.0 and 2.1 in comments while the constants were 2.1 and 2.4, and
 *                                  the port copied the wrong numbers along with the right ones.
 *  8. noun-count-claim           — a comment introducing the registry must not state a number of nouns that the
 *                                  registry does not have.
 *  9. cross-base-disclosure      — where the two bases differ, each file's own comments must state the other side's
 *                                  value. An intentional difference is a difference both sides can read. (AGENTS.md
 *                                  §29: an optical exception is documented, never implied.)
 * 10. detail-weight-drift        — in an inked state, a knockout or a mark drawn over a filled mass must ask for the
 *                                  same weight on both sides. Two files may draw one noun's outline identically and
 *                                  still print two different objects when it is selected, and a path that carries no
 *                                  explicit weight inherits the base.
 *
 * What it deliberately does not do.
 *   - It does not require the two files to be equal. It requires the difference between them to be the documented
 *     one. The numeric grammar values are read out of the two files; none is hard-coded here, so changing a
 *     constant on one side fails the shared-constant or disclosure rule rather than failing a copy of the old value.
 *   - It does not judge which base is *correct*. That is a device question the files themselves record as open.
 *   - It does not compare how a colour is spelled or what a React `key` says. Those differ legitimately between a
 *     theme-variable layer and a CSS-custom-property layer, and a rule that could not tell them from a real
 *     difference would be noise.
 *   - Numeric grammar is read with regular expressions, the way `houseGlyphGeometry.test.ts` already reads it. A
 *     value written some other way is missed, and `--self-check` exists so that "no findings" means a clean tree
 *     rather than an inert scan.
 *
 * `.flagship/scripts/house-glyph-grammar-parity.cjs` stays: it measures (the per-size ladder with context, and
 * which app surfaces draw each noun — the list a device check has to look at). This gate asserts. They are
 * different jobs and they read the same sources.
 *
 * Usage:
 *   node frontend/scripts/check-house-glyph-parity.mjs            report + findings; exit 1 on any finding
 *   node frontend/scripts/check-house-glyph-parity.mjs --self-check
 *   npm run check:house-glyphs
 */

import fs from 'fs';
import path from 'path';

const FRONTEND = path.resolve(import.meta.dirname, '..');
const ROOT = path.resolve(FRONTEND, '..');
const NATIVE_REL = 'frontend/src/components/common/HouseGlyphs.tsx';
const WEB_REL = 'web/src/components/ui/HouseGlyphs.tsx';
const TOKENS_REL = 'frontend/src/theme/iconTokens.ts';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const findings = [];
const add = (rule, rel, line, detail) => findings.push({ rule, level: 'warn', file: rel, line, detail });

// ── reading one file ───────────────────────────────────────────────────

/** `const NAME = 1.6;` — the shape every one of these files uses. */
function numberConstant(src, name) {
  const m = src.match(new RegExp(`const ${name} = (-?\\d+(?:\\.\\d+)?)`));
  return m ? Number(m[1]) : null;
}

/** The body of houseStrokeFor, reduced to what it binds and what it clamps. */
function resolutionShape(src) {
  const body = src.match(/function houseStrokeFor\([\s\S]*?\{[\s\S]*?\n\}/);
  if (!body) return null;
  const text = body[0];
  return {
    clampsLow: /Math\.max\(\s*STROKE\s*,\s*needed\s*\)/.test(text),
    clampsHigh: /Math\.min\(\s*MAX_GRID_UNITS\s*,/.test(text),
    neededFromFloor: /\(MIN_RENDERED_PX \* GRID\) \/ size/.test(text),
    roundsToHundredths: /\* 100\) \/ 100/.test(text),
  };
}

/** Runs of consecutive comment lines, joined into one text and anchored at their first line. A claim is a
 *  sentence, and a sentence wraps: deciding disclosure or a count claim line by line would make a file pass or
 *  fail depending on where somebody broke a line. Continuation lines of a block comment start with `*`, which
 *  is how a block is recognised without a parser. */
function commentBlocks(src) {
  const out = [];
  const lines = src.split(/\r?\n/);
  let current = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(\/\*|\*|\/\/)/.test(lines[i])) {
      if (!current) current = { line: i + 1, text: '' };
      current.text += (current.text ? ' ' : '') + lines[i].trim().replace(/^\/?\*+\/?|^\/\//, '').trim();
      continue;
    }
    if (current) out.push(current);
    current = null;
  }
  if (current) out.push(current);
  return out;
}

/** A noun's drawing variable, from the registry the file publishes: `noun: pair('noun', variable)`.
 *  The native layer names the `case` glyph `caseFile`, because `case` is a reserved word: an
 *  extractor that assumes the variable is called the noun silently loses a glyph. */
function nounRegistry(src) {
  const out = new Map();
  for (const m of src.matchAll(/^\s*([a-z]+):\s*pair\('([a-z]+)',\s*([A-Za-z_][A-Za-z0-9_]*)\)/gm)) {
    out.set(m[1], { noun: m[1], variable: m[3] });
  }
  return out;
}

/** Each registered noun's `const <variable>: Drawn = { … }` block, up to the next such declaration. */
function nounBlocks(src) {
  const registry = nounRegistry(src);
  const decls = [...src.matchAll(/^const ([A-Za-z_][A-Za-z0-9_]*): Drawn = \{/gm)].map((m) => ({
    variable: m[1],
    start: m.index,
  }));
  const blocks = new Map();
  const unregistered = decls.filter(
    (d) => ![...registry.values()].some((v) => v.variable === d.variable),
  ).map((d) => d.variable);
  for (const { noun, variable } of registry.values()) {
    const at = decls.findIndex((d) => d.variable === variable);
    if (at < 0) continue;
    const end = at + 1 < decls.length ? decls[at + 1].start : src.length;
    blocks.set(noun, src.slice(decls[at].start, end));
  }
  return {
    registry,
    blocks,
    missingDrawing: [...registry.keys()].filter((n) => !blocks.has(n)),
    unregisteredDrawings: unregistered,
  };
}

/** One noun block split into its two drawing states, at the `outline:` / `filled:` keys. */
function drawingStates(block) {
  const out = {};
  for (const key of ['outline', 'filled']) {
    const at = block.search(new RegExp(`^  ${key}:`, 'm'));
    if (at < 0) {
      out[key] = null;
      continue;
    }
    const others = ['outline', 'filled'].filter((k) => k !== key)
      .map((k) => block.search(new RegExp(`^  ${k}:`, 'm')))
      .filter((n) => n > at);
    out[key] = block.slice(at, others.length ? Math.min(...others) : block.length);
  }
  return out;
}

/** The geometry a state draws, in the order the file writes it: path data, rect boxes, circle radii.
 *  Colours, React keys and token names are not geometry and are kept out of the comparison. */
function geometry(stateText) {
  if (stateText === null) return null;
  const items = [];
  for (const m of stateText.matchAll(/<(?:Path|path)\b([^>]*?)\/>/g)) {
    const d = m[1].match(/\bd="([^"]*)"/);
    items.push({ kind: 'path', d: d ? d[1] : null });
  }
  for (const m of stateText.matchAll(/<(?:Rect|rect)\b([^>]*?)\/>/g)) {
    const num = (k) => (m[1].match(new RegExp(`\\b${k}=\\{?(-?\\d+(?:\\.\\d+)?)\\}?`)) || [])[1] ?? null;
    items.push({ kind: 'rect', x: num('x'), y: num('y'), width: num('width'), height: num('height'), rx: num('rx') });
  }
  for (const m of stateText.matchAll(/<(?:Circle|circle)\b([^>]*?)\/>/g)) {
    const num = (k) => (m[1].match(new RegExp(`\\b${k}=\\{?(-?\\d+(?:\\.\\d+)?)\\}?`)) || [])[1] ?? null;
    items.push({ kind: 'circle', cx: num('cx'), cy: num('cy'), r: num('r') });
  }
  return items;
}

/** Numeric stroke weights a state asks for, as the file names them: a literal, or DETAIL_STROKE / STROKE.
 *  A knockout drawn at the inherited base weight rather than the detail weight is a different mark, so this
 *  is compared. Colour spellings and React keys are not: they differ legitimately between the two trees. */
function statedStrokeWeights(stateText) {
  if (stateText === null) return [];
  return [...stateText.matchAll(/\bstrokeWidth=\{([^}]*)\}/g)].map((m) => m[1].trim());
}

const geometryKey = (items) =>
  items === null
    ? 'state not declared'
    : JSON.stringify(
        items.map((it) =>
          it.kind === 'path'
            ? `path:${it.d}`
            : `${it.kind}:${[it.x, it.y, it.width, it.height, it.rx, it.cx, it.cy, it.r].filter((v) => v !== null).join(',')}`,
        ),
      );

/** A weight claim written in prose, bound to the constant its wording names. Binding it is what makes
 *  the check exact instead of "a number that happens to appear somewhere in the file". Matched
 *  case-insensitively because a claim is as likely to open a sentence as to sit in the middle of one —
 *  a fixture caught that this scan could only read claims written mid-sentence. */
const PROSE_WEIGHT_PATTERNS = [
  [/\buses (\d+\.\d+) on the \d+ grid/gi, 'stroke'],
  [/\b(?:never|stays) (?:above|heavier than|over) (\d+\.\d+) units/gi, 'maxGridUnits'],
  [/\bagainst a (\d+\.\d+) stroke/gi, 'stroke'],
  [/\ba constant (\d+\.\d+)-unit stroke/gi, 'stroke'],
  [/\bconstant (\d+\.\d+) units on the \d+ grid/gi, 'stroke'],
  [/\bthe previous (\d+\.\d+)/gi, 'stroke'],
];
const HISTORICAL = /\bprevious\b|\bwas\b|\bused to\b/i;

function grammar(src) {
  return {
    grid: numberConstant(src, 'GRID'),
    stroke: numberConstant(src, 'STROKE'),
    detail: numberConstant(src, 'DETAIL_STROKE'),
    minRenderedPx: numberConstant(src, 'MIN_RENDERED_PX'),
    maxGridUnits: numberConstant(src, 'MAX_GRID_UNITS'),
    resolution: resolutionShape(src),
  };
}

// ── the assertions ─────────────────────────────────────────────────────

/** @param {{rel: string, src: string, side: string, other: string}} layer one file, and the other side's base. */
function checkFile(layer) {
  const { rel, src, side } = layer;
  const g = grammar(src);
  const nouns = nounBlocks(src);

  for (const key of ['grid', 'stroke', 'detail', 'minRenderedPx', 'maxGridUnits']) {
    if (g[key] === null) add('shared-constant-drift', rel, 0, `no ${key} constant could be read from this file`);
  }

  if (!g.resolution) {
    add('resolution-shape-drift', rel, 0, 'no houseStrokeFor function found; a house layer without a size ladder is not the same mechanism as one with it');
  } else {
    for (const [k, ok] of Object.entries(g.resolution)) {
      if (!ok) add('resolution-shape-drift', rel, 0, `houseStrokeFor no longer ${k.replace(/([A-Z])/g, ' $1').toLowerCase()}`);
    }
  }

  if (g.stroke !== null && g.maxGridUnits !== null && g.detail !== null) {
    if (!(g.stroke < g.maxGridUnits)) {
      add('ladder-order', rel, 0, `base ${g.stroke} is not lighter than the clamp ${g.maxGridUnits}: at small sizes a noun becomes a filled mass`);
    }
    if (!(g.maxGridUnits < g.detail)) {
      add('ladder-order', rel, 0, `clamp ${g.maxGridUnits} is not lighter than the detail weight ${g.detail}: a detail line cannot be heavier than the line it is allowed to reach`);
    }
  }

  for (const noun of nouns.missingDrawing) {
    add('noun-registration-drift', rel, 0, `${noun} is registered as a drawn noun with no drawing declaration behind it`);
  }
  for (const variable of nouns.unregisteredDrawings) {
    add('noun-registration-drift', rel, 0, `a noun drawing is declared as ${variable} and never registered, so nothing can ask for it`);
  }

  const comments = commentBlocks(src);

  for (const line of comments) {
    for (const [re, binds] of PROSE_WEIGHT_PATTERNS) {
      let m;
      while ((m = re.exec(line.text)) !== null) {
        if (HISTORICAL.test(line.text)) continue;
        if (Number(m[1]) !== g[binds]) {
          add('prose-weight-claim', rel, line.line, `comment says ${m[1]} where ${binds} = ${g[binds]} — ${line.text.slice(0, 100)}`);
        }
      }
    }
  }

  const COUNT_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15 };
  const declared = nouns.registry.size;
  for (const line of comments) {
    // Only a claim pointing at *this* file's registry is a claim this file can be held to: a count of
    // the other side's nouns is not measurable from here, and a gate should not guess at it.
    const m = line.text.match(
      new RegExp(
        `\\bthe\\s+(?:file's\\s+|layer's\\s+|app's\\s+)?(${Object.keys(COUNT_WORDS).join('|')}|\\d{1,2})\\s+(?:of the\\s+)?(?:existing\\s+)?(?:drawn\\s+)?nouns\\b`,
        'i',
      ),
    );
    if (!m) continue;
    const said = COUNT_WORDS[m[1].toLowerCase()] ?? Number(m[1]);
    if (said !== declared) {
      add('noun-count-claim', rel, line.line, `comment introduces "${said}" nouns; the registry declares ${declared} — ${line.text.slice(0, 90)}`);
    }
  }

  return { g, nouns, comments };
}

/** The two files together: the geometry they must share, and the difference they must disclose. */
function checkPair(nativeLayer, webLayer) {
  const n = checkFile(nativeLayer);
  const w = checkFile(webLayer);

  const shared = [
    ['grid', 'the 24-unit grid both layers draw on'],
    ['detail', 'the detail weight a knockout is drawn with'],
    ['minRenderedPx', 'the rendered-pixel floor'],
    ['maxGridUnits', 'the grid clamp'],
  ];
  for (const [key, why] of shared) {
    if (n.g[key] !== null && w.g[key] !== null && n.g[key] !== w.g[key]) {
      add('shared-constant-drift', WEB_REL, 0, `${key} is ${n.g[key]} on the native side and ${w.g[key]} on the web side: ${why}`);
    }
  }

  if (n.g.resolution && w.g.resolution) {
    for (const key of Object.keys(n.g.resolution)) {
      if (n.g.resolution[key] !== w.g.resolution[key]) {
        add('resolution-shape-drift', WEB_REL, 0, `houseStrokeFor differs between the two trees in ${key}; the same size now resolves to different line weights by construction, not by decision`);
      }
    }
  }

  // Geometry, noun by noun and state by state.
  const both = [...n.nouns.blocks.keys()].filter((noun) => w.nouns.blocks.has(noun)).sort();
  const nativeOnly = [...n.nouns.blocks.keys()].filter((noun) => !w.nouns.blocks.has(noun)).sort();
  const webOnly = [...w.nouns.blocks.keys()].filter((noun) => !n.nouns.blocks.has(noun)).sort();
  let identical = 0;
  const geometryReport = [];
  for (const noun of both) {
    const ns = drawingStates(n.nouns.blocks.get(noun));
    const ws = drawingStates(w.nouns.blocks.get(noun));
    const row = { noun, states: [] };
    for (const state of ['outline', 'filled']) {
      const a = geometry(ns[state]);
      const b = geometry(ws[state]);
      const same = geometryKey(a) === geometryKey(b);
      if (same) identical += 1;
      else {
        add('noun-geometry-drift', NATIVE_REL, 0, `${noun}.${state} is not the same drawing on both sides — native ${geometryKey(a)} vs web ${geometryKey(b)}`);
      }
      const wa = statedStrokeWeights(ns[state]).sort().join(', ');
      const wb = statedStrokeWeights(ws[state]).sort().join(', ');
      if (wa !== wb) {
        add(
          'detail-weight-drift',
          WEB_REL,
          0,
          `${noun}.${state} draws its marks at [${wa || 'the inherited base weight'}] on the native side and [${wb || 'the inherited base weight'}] on the web side: the inked state of one noun is not the same mark on the two platforms`,
        );
      }
      row.states.push({ state, primitives: a ? a.length : 0, same, strokes: [wa, wb] });
    }
    geometryReport.push(row);
  }

  // A noun on one side only is a decision; a decision has to be written down where the reader is.
  for (const [noun, side] of [...nativeOnly.map((x) => [x, 'native']), ...webOnly.map((x) => [x, 'web'])]) {
    const layer = side === 'native' ? { rel: NATIVE_REL, comments: n.comments } : { rel: WEB_REL, comments: w.comments };
    const disclosed = layer.comments.some(
      (c) => new RegExp(`\\b${noun}\\b`).test(c.text) && /\b(web|native|frontend|port|ported)\b/i.test(c.text),
    );
    if (!disclosed) {
      add('noun-set-undisclosed', layer.rel, 0, `${noun} is drawn on the ${side} side and not on the other, and neither comment says so`);
    }
  }

  // The documented difference: each side must be able to read the other's number.
  if (n.g.stroke !== null && w.g.stroke !== null && n.g.stroke !== w.g.stroke) {
    const mentions = (comments, value) =>
      comments.some((c) => new RegExp(`\\b${String(value).replace('.', '\\.')}\\b`).test(c.text) && /\b(web|native|frontend|port|other tree|mobile parity)\b/i.test(c.text));
    if (!mentions(n.comments, w.g.stroke)) {
      add('cross-base-disclosure', NATIVE_REL, 0, `this layer draws ${n.g.stroke} units and the web layer draws ${w.g.stroke}; this file's comments never state the value it differs from`);
    }
    if (!mentions(w.comments, n.g.stroke)) {
      add('cross-base-disclosure', WEB_REL, 0, `this layer draws ${w.g.stroke} units and the native layer draws ${n.g.stroke}; this file's comments never state the value it differs from`);
    }
  }

  return { n, w, both, nativeOnly, webOnly, identical, geometryReport };
}

// ── the report ─────────────────────────────────────────────────────────

function sizeRungs(src) {
  const block = src.match(/export const IconSize = \{([\s\S]*?)\n\};/);
  if (!block) return {};
  const out = {};
  for (const m of block[1].matchAll(/^\s*([a-z]+):\s*(\d+)/gm)) out[m[1]] = Number(m[2]);
  return out;
}

function report(nativeSrc, webSrc) {
  const nativeLayer = { rel: NATIVE_REL, src: nativeSrc, side: 'native' };
  const webLayer = { rel: WEB_REL, src: webSrc, side: 'web' };
  const r = checkPair(nativeLayer, webLayer);

  const gOf = (g) => `grid ${g.grid}, base ${g.stroke}, detail ${g.detail}, floor ${g.minRenderedPx}px, clamp ${g.maxGridUnits}`;
  console.log('A. what each house layer declares');
  console.log(`   native  ${NATIVE_REL}\n       ${gOf(r.n.g)}`);
  console.log(`   web     ${WEB_REL}\n       ${gOf(r.w.g)}`);
  console.log(
    `   base delta: native ${r.n.g.stroke} vs web ${r.w.g.stroke} units = ` +
      `${(((r.n.g.stroke / r.w.g.stroke) - 1) * 100).toFixed(1)}% heavier on the native side at the same grid, ` +
      `${((r.n.g.stroke / r.n.g.grid) * 100).toFixed(2)}% vs ${((r.w.g.stroke / r.w.g.grid) * 100).toFixed(2)}% of nominal`,
  );
  console.log(`   shared grammar compared: ${['grid', 'detail', 'minRenderedPx', 'maxGridUnits'].join(', ')}`);

  const rungs = sizeRungs(read(TOKENS_REL));
  const sizes = [...new Set(Object.values(rungs))].sort((a, b) => a - b);
  const strokeAt = (g, size) =>
    Math.round(Math.min(g.maxGridUnits, Math.max(g.stroke, (g.minRenderedPx * g.grid) / size)) * 100) / 100;
  console.log('\nB. the line each size receives (px = units × size ÷ 24). Not a finding: this is the documented difference.');
  console.log(`   ${'size'.padStart(5)}  ${'native u'.padStart(9)}  ${'native px'.padStart(10)}  ${'web u'.padStart(6)}  ${'web px'.padStart(8)}  delta`);
  for (const size of sizes) {
    const nu = strokeAt(r.n.g, size);
    const wu = strokeAt(r.w.g, size);
    const np = (nu * size) / r.n.g.grid;
    const wp = (wu * size) / r.w.g.grid;
    const d = np - wp;
    console.log(
      `   ${String(size).padStart(5)}  ${nu.toFixed(2).padStart(9)}  ${np.toFixed(2).padStart(10)}  ${wu.toFixed(2).padStart(6)}  ` +
        `${wp.toFixed(2).padStart(8)}  ${Math.abs(d) < 0.005 ? 'same' : `${d > 0 ? '+' : ''}${d.toFixed(2)}px native`}`,
    );
  }

  console.log('\nC. the geometry the two layers share');
  console.log(
    `   nouns drawn on both sides: ${r.both.length} (${r.both.join(', ')});  ` +
      `state comparisons identical: ${r.identical} of ${r.both.length * 2}`,
  );
  for (const row of r.geometryReport) {
    console.log(
      `   ${row.noun.padEnd(11)} ${row.states.map((s) => `${s.state} ${s.same ? 'identical' : 'DIFFERS'} (${s.primitives} primitives)`).join('  |  ')}`,
    );
  }
  console.log(`   drawn on the native side only: ${r.nativeOnly.join(', ') || 'none'}`);
  console.log(`   drawn on the web side only:    ${r.webOnly.join(', ') || 'none'}`);
  const undisclosed = findings.filter((f) => f.rule === 'noun-set-undisclosed').map((f) => f.detail.split(' ')[0]);
  console.log(
    `   one-sided nouns named in that file's own comments: ${
      [...r.nativeOnly, ...r.webOnly].filter((x) => !undisclosed.includes(x)).join(', ') || 'none'
    }`,
  );

  return r;
}

// ── self-check: is this gate able to report what it claims to report? ──

const WORDS = {
  clean: {
    native: `/** A port of web/src/components/ui/HouseGlyphs.tsx. This layer draws 2.0 units; the web layer
 * still draws 1.6, and that divergence is recorded rather than resolved. The noun case is drawn here
 * and is not drawn on the web side. */
const GRID = 24;
const STROKE = 2.0;
const DETAIL_STROKE = 2.4;
const KNOCKOUT = 'var(--inverse)';
const box: Drawn = {
  outline: [
    <Path key="body" d="M3.5 9h17v9.5z" />,
    <Path key="lid" d="M3.5 9 6 5.5h12L20.5 9" fill="none" />,
  ],
  filled: [
    <Path key="body" d="M3.5 9h17v9.5z" />,
    <Path key="lid" d="M3.5 9 6 5.5h12L20.5 9" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};
const caseFile: Drawn = {
  outline: [<Path key="body" d="M4 8h16v11H4z" />],
  filled: [<Path key="body" d="M4 8h16v11H4z" />],
};
const MIN_RENDERED_PX = 1.35;
const MAX_GRID_UNITS = 2.1;
export function houseStrokeFor(size: number): number {
  const needed = (MIN_RENDERED_PX * GRID) / size;
  return Math.round(Math.min(MAX_GRID_UNITS, Math.max(STROKE, needed)) * 100) / 100;
}
export const HOUSE_GLYPHS = {
  box: pair('box', box),
  case: pair('case', caseFile),
};
`,
    web: `/** The original of this layer. The native port draws 2.0 units against this file's 1.6. */
const GRID = 24;
const STROKE = 1.6;
const DETAIL_STROKE = 2.4;
const MIN_RENDERED_PX = 1.35;
const MAX_GRID_UNITS = 2.1;
export function houseStrokeFor(size: number): number {
  const needed = (MIN_RENDERED_PX * GRID) / size;
  return Math.round(Math.min(MAX_GRID_UNITS, Math.max(STROKE, needed)) * 100) / 100;
}
const box: Drawn = {
  outline: (
    <g>
      <path d="M3.5 9h17v9.5z" />
      <path d="M3.5 9 6 5.5h12L20.5 9" fill="none" />
    </g>
  ),
  filled: (
    <g>
      <path d="M3.5 9h17v9.5z" />
      <path d="M3.5 9 6 5.5h12L20.5 9" fill="none" strokeWidth={DETAIL_STROKE} stroke="var(--inverse)" />
    </g>
  ),
};
/** The drawn nouns. */
export const HOUSE_GLYPHS = {
  box: pair('box', box),
};
`,
  },
};

/** A fixture is a pair of files plus the rule it is meant to trip. */
const FIXTURES = [
  { name: 'two layers that differ only where both files say they differ', expect: [] },
  {
    name: 'a shared constant moved on one side',
    expect: ['shared-constant-drift'],
    web: (src) => src.replace('const MAX_GRID_UNITS = 2.1;', 'const MAX_GRID_UNITS = 2.2;'),
  },
  {
    name: 'a shared noun is redrawn on one side',
    expect: ['noun-geometry-drift'],
    native: (src) => src.replace('d="M3.5 9h17v9.5z"', 'd="M3.5 9h16v9.5z"'),
  },
  {
    name: 'an inked knockout inherits the base weight on one side only',
    expect: ['detail-weight-drift'],
    web: (src) => src.replace('strokeWidth={DETAIL_STROKE} stroke="var(--inverse)"', 'stroke="var(--inverse)"'),
  },
  {
    name: 'a comment describes a clamp the constants do not have',
    expect: ['prose-weight-claim'],
    web: (src) => src.replace(
      '/** The original of this layer.',
      '/** Never heavier than 2.3 units on the grid.\n * The original of this layer.',
    ),
  },
  {
    name: 'a noun is registered with nothing behind it',
    expect: ['noun-registration-drift'],
    native: (src) => src.replace('  case: pair(\'case\', caseFile),', '  case: pair(\'case\', caseFile),\n  warranty: pair(\'warranty\', warrantyDrawing),'),
  },
  {
    name: 'the registry comment miscounts the nouns',
    expect: ['noun-count-claim'],
    web: (src) => src.replace('/** The drawn nouns. */', '/** The two drawn nouns. */'),
  },
  {
    name: 'the bases differ and neither file names the other value',
    expect: ['cross-base-disclosure'],
    native: (src) => src.replace('the web layer\n * still draws 1.6, and', 'and the divergence is recorded'),
    web: (src) => src.replace("/** The original of this layer. The native port draws 2.0 units against this file's 1.6. */", '/** The original of this layer. */'),
  },
  {
    name: 'a noun exists on one side and no comment says so',
    expect: ['noun-set-undisclosed'],
    native: (src) => src.replace(' The noun case is drawn here\n * and is not drawn on the web side.', ''),
  },
  {
    name: 'the base is heavier than the clamp — and the other file was not told',
    expect: ['ladder-order', 'cross-base-disclosure'],
    native: (src) => src.replace('const STROKE = 2.0;', 'const STROKE = 2.2;'),
  },
];

function selfCheck() {
  const dir = path.join(FRONTEND, 'scripts', '__house-glyph-fixtures__');
  const baseNative = WORDS.clean.native;
  const baseWeb = WORDS.clean.web;
  fs.mkdirSync(dir, { recursive: true });
  let failures = 0;
  console.log('self-check: each fixture is a pair of files run through the same assertions as the real ones\n');
  for (const fixture of FIXTURES) {
    const nativeText = fixture.native ? fixture.native(baseNative) : baseNative;
    const webText = fixture.web ? fixture.web(baseWeb) : baseWeb;
    fs.writeFileSync(path.join(dir, 'native.tsx'), nativeText);
    fs.writeFileSync(path.join(dir, 'web.tsx'), webText);
    findings.length = 0;
    checkPair(
      { rel: 'native.tsx', src: nativeText, side: 'native' },
      { rel: 'web.tsx', src: webText, side: 'web' },
    );
    const tripped = [...new Set(findings.map((f) => f.rule))];
    const wanted = fixture.expect;
    const missing = wanted.filter((r) => !tripped.includes(r));
    const extra = tripped.filter((r) => !wanted.includes(r));
    const ok = missing.length === 0 && extra.length === 0;
    if (!ok) failures += 1;
    console.log(
      `  ${ok ? 'ok  ' : 'FAIL'}  ${fixture.name}\n        expects: ${wanted.join(', ') || 'no finding'}\n        got:     ${tripped.join(', ') || 'no finding'}` +
        (missing.length ? `\n        missing: ${missing.join(', ')}` : '') +
        (extra.length ? `\n        unexpected: ${extra.join(', ')}` : ''),
    );
    for (const f of findings) console.log(`          [${f.level}] ${f.rule} ${f.file}  ${f.detail}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(
    failures === 0
      ? `\nself-check passed: ${FIXTURES.length} fixtures behaved as asserted, and the clean pair produced no finding.`
      : `\nself-check FAILED: ${failures} of ${FIXTURES.length} fixtures did not behave as asserted.`,
  );
  return failures === 0 ? 0 : 1;
}

// ── entry ──────────────────────────────────────────────────────────────

function main() {
  if (process.argv.includes('--self-check')) process.exit(selfCheck());
  const nativeSrc = read(NATIVE_REL);
  const webSrc = read(WEB_REL);
  report(nativeSrc, webSrc);
  console.log('\nfindings');
  if (findings.length === 0) {
    console.log('   none — the two layers share what they share, and differ only where both of them say they differ');
  } else {
    for (const f of findings) console.log(`   [${f.level}] ${f.rule}  ${f.file}${f.line ? `:${f.line}` : ''}  ${f.detail}`);
  }
  console.log(`\nhouse-glyph-parity: ${findings.length} finding(s) over 2 files`);
  process.exit(findings.length ? 1 : 0);
}

main();
