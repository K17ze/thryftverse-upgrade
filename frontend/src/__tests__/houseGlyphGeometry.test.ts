/**
 * houseGlyphGeometry.test.ts — the geometry audit, made mechanical.
 *
 * houseNounGlyphs.test.tsx holds this layer to its grammar by rendering it;
 * this file holds the *path data itself* to the 24-grid charter by reading
 * the source, the same way web/scripts/oct12-mobile-noun-sizes.mjs does —
 * the size sheet and this test then measure the same artifact the app draws.
 *
 * What is asserted, per noun and per state:
 *   - every `d="…"` literal parses (M/L/H/V/C/S/Q/T/A/Z, absolute or relative)
 *     with the whole string consumed — a typo'd command or truncated argument
 *     list fails here instead of rendering wrong;
 *   - every coordinate the path names stays inside the grid (±0.01), because
 *     an anchor outside it is how icons clip at 12pt;
 *   - no zero-length draw segments — a segment that goes nowhere is leftover
 *     editing, and it still emits a cap dot;
 *   - in a filled state, every open path carries `fill="none"`. An open path
 *     inherits the Svg's fill, and the SVG fill rule closes it implicitly —
 *     without the override the active state silently gains a silhouette the
 *     outline state never drew (the trending wedge this audit removed);
 *   - a mark stroked in the knockout ink carries `strokeWidth={DETAIL_STROKE}` —
 *     the charter's rule that a hole cut in an inked mass must be heavier than
 *     the line that can surround it;
 *   - no `d` repeats inside one state — a shape drawn twice is a paste error.
 *
 * Arc bounds are checked conservatively: an A segment's true reach is bounded
 * by the box of its two endpoints expanded by twice its radius (the arc's
 * centre lies within r of both ends), which is honest for "did it leave the
 * grid" and never false-passes at the radii this layer uses.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../components/common/HouseGlyphs.tsx',
);
const text = readFileSync(SOURCE, 'utf8');

const GRID = Number(text.match(/const GRID = (\d+)/)![1]);
const TOLERANCE = 0.01;

const NOUNS = [
  'auction',
  'box',
  'offer',
  'trending',
  'analytics',
  'inventory',
  'verified',
  'trade',
  'deposit',
  'withdraw',
];
const STATES = ['outline', 'filled'] as const;

/** The same extraction the size sheet performs: one noun's one state's JSX. */
function glyphBlock(name: string, state: (typeof STATES)[number]): string {
  const start = text.indexOf(`const ${name}: Drawn = {`);
  if (start < 0) throw new Error(`no drawing found for ${name}`);
  const block = text.slice(start, text.indexOf('\n};', start));
  const from = block.indexOf(`${state}: [`);
  if (from < 0) throw new Error(`${name} has no ${state} state`);
  return block.slice(from, block.indexOf('],', from));
}

const NUMBER = /-?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/y;
const ARITY: Record<string, number> = {
  M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0,
};

interface Segment {
  cmd: string;
  rel: boolean;
  args: number[];
}

/** Tokenise and group a path string into segments; throws on anything that is
 *  not a command letter, a number, or separator — so the source failing to
 *  parse is a test failure, not a silent skip. */
function parsePath(d: string): Segment[] {
  const segments: Segment[] = [];
  let i = 0;
  let cmd: string | null = null;
  const skipSeparators = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  while (i < d.length) {
    skipSeparators();
    if (i >= d.length) break;
    if (/[AaCcHhLlMmQqSsTtVvZz]/.test(d[i])) {
      cmd = d[i];
      i++;
      const up = cmd.toUpperCase();
      if (ARITY[up] === 0) {
        segments.push({ cmd: up, rel: cmd !== up, args: [] });
        cmd = null;
      }
      continue;
    }
    if (cmd === null) throw new Error(`arguments with no command at ${i}: ${d}`);
    const up = cmd.toUpperCase();
    const args: number[] = [];
    for (let n = 0; n < ARITY[up]; n++) {
      skipSeparators();
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(d);
      if (!m || m.index !== i) throw new Error(`truncated ${cmd} at ${i}: ${d}`);
      args.push(Number(m[0]));
      i = NUMBER.lastIndex;
      skipSeparators();
    }
    segments.push({ cmd: up, rel: cmd !== cmd.toUpperCase(), args });
    if (up === 'M') cmd = cmd === 'M' ? 'L' : 'l';
  }
  return segments;
}

interface Walk {
  /** Every point the path names: anchors, controls, arc endpoints, plus the
   *  conservative arc reach (see the file comment). */
  points: [number, number][];
  zeroLength: string[];
}

function walk(segments: Segment[], d: string): Walk {
  const points: [number, number][] = [];
  const zeroLength: string[] = [];
  let x = 0, y = 0, sx = 0, sy = 0;
  const push = (px: number, py: number) => points.push([px, py]);
  for (const s of segments) {
    const a = s.args;
    const ax = (v: number) => (s.rel ? x + v : v);
    const ay = (v: number) => (s.rel ? y + v : v);
    const end = (ex: number, ey: number) => {
      if (ex === x && ey === y) zeroLength.push(`${s.cmd}${a.join(' ')} in ${d}`);
      x = ex;
      y = ey;
      push(x, y);
    };
    switch (s.cmd) {
      case 'M': x = ax(a[0]); y = ay(a[1]); sx = x; sy = y; push(x, y); break;
      case 'L': end(ax(a[0]), ay(a[1])); break;
      case 'H': end(ax(a[0]), y); break;
      case 'V': end(x, ay(a[0])); break;
      case 'C':
        push(ax(a[0]), ay(a[1]));
        push(ax(a[2]), ay(a[3]));
        end(ax(a[4]), ay(a[5]));
        break;
      case 'S': push(ax(a[0]), ay(a[1])); end(ax(a[2]), ay(a[3])); break;
      case 'Q': push(ax(a[0]), ay(a[1])); end(ax(a[2]), ay(a[3])); break;
      case 'T': end(ax(a[0]), ay(a[1])); break;
      case 'A': {
        const reach = 2 * Math.max(Math.abs(a[0]), Math.abs(a[1]));
        push(Math.min(x, ax(a[5])) - reach, Math.min(y, ay(a[6])) - reach);
        push(Math.max(x, ax(a[5])) + reach, Math.max(y, ay(a[6])) + reach);
        end(ax(a[5]), ay(a[6]));
        break;
      }
      case 'Z': x = sx; y = sy; break;
      default: throw new Error(`unhandled ${s.cmd}`);
    }
  }
  return { points, zeroLength };
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/(\w+)=(?:\{([^}]*)\}|"([^"]*)")/g)) {
    out[m[1]] = m[2] ?? m[3];
  }
  return out;
}

/** `d="…"` is the norm; `d={NAME}` references a shared const in the same file
 *  (the funding pair's common tray). Resolve it so the audit parses the same
 *  string the app draws — an unresolvable identifier is a failure, not a skip. */
function resolvePathValue(d: string): string {
  if (/^\s*[Mm]/.test(d)) return d;
  const decl = new RegExp(`const\\s+${d}\\s*=\\s*'([^']+)'`).exec(text);
  if (!decl) throw new Error(`d={${d}} resolves to no path literal`);
  return decl[1];
}

describe('house glyph path data honours the 24-grid charter', () => {
  it('reads its grid from the file, not from a restated constant', () => {
    expect(GRID).toBe(24);
  });

  it('every path parses, stays in bounds, and draws no zero-length segments', () => {
    for (const name of NOUNS) {
      for (const state of STATES) {
        const block = glyphBlock(name, state);
        const paths = [...block.matchAll(/<Path\b([\s\S]*?)\/>/g)];
        expect(paths.length, `${name}.${state} drew no paths`).toBeGreaterThan(0);
        const seen = new Set<string>();
        for (const m of paths) {
          const raw = attrs(m[1]).d;
          expect(raw, `${name}.${state} has a Path with no d`).toBeTruthy();
          const d = resolvePathValue(raw);
          const normalised = d.replace(/\s+/g, ' ').trim();
          expect(seen.has(normalised), `${name}.${state} draws "${normalised}" twice`).toBe(false);
          seen.add(normalised);
          const { points, zeroLength } = walk(parsePath(d), d);
          expect(zeroLength, `${name}.${state}`).toEqual([]);
          for (const [px, py] of points) {
            expect(px, `${name}.${state} x in ${d}`).toBeGreaterThanOrEqual(-TOLERANCE);
            expect(px, `${name}.${state} x in ${d}`).toBeLessThanOrEqual(GRID + TOLERANCE);
            expect(py, `${name}.${state} y in ${d}`).toBeGreaterThanOrEqual(-TOLERANCE);
            expect(py, `${name}.${state} y in ${d}`).toBeLessThanOrEqual(GRID + TOLERANCE);
          }
        }
      }
    }
  });

  it('every Rect and Circle stays in bounds', () => {
    for (const name of NOUNS) {
      for (const state of STATES) {
        const block = glyphBlock(name, state);
        for (const m of block.matchAll(/<Rect\b([\s\S]*?)\/>/g)) {
          const p = attrs(m[1]);
          const [x, y, w, h] = [p.x, p.y, p.width, p.height].map(Number);
          expect(x, `${name}.${state} rect`).toBeGreaterThanOrEqual(-TOLERANCE);
          expect(y).toBeGreaterThanOrEqual(-TOLERANCE);
          expect(x + w, `${name}.${state} rect right edge`).toBeLessThanOrEqual(GRID + TOLERANCE);
          expect(y + h).toBeLessThanOrEqual(GRID + TOLERANCE);
        }
        for (const m of block.matchAll(/<Circle\b([\s\S]*?)\/>/g)) {
          const p = attrs(m[1]);
          const [cx, cy, r] = [p.cx, p.cy, p.r].map(Number);
          expect(cx - r, `${name}.${state} circle`).toBeGreaterThanOrEqual(-TOLERANCE);
          expect(cy - r).toBeGreaterThanOrEqual(-TOLERANCE);
          expect(cx + r, `${name}.${state} circle right edge`).toBeLessThanOrEqual(GRID + TOLERANCE);
          expect(cy + r).toBeLessThanOrEqual(GRID + TOLERANCE);
        }
      }
    }
  });

  it('keeps every open path in a filled state from inheriting the ink fill', () => {
    for (const name of NOUNS) {
      const block = glyphBlock(name, 'filled');
      for (const m of block.matchAll(/<Path\b([\s\S]*?)\/>/g)) {
        const p = attrs(m[1]);
        const open = !/[zZ]\s*$/.test(resolvePathValue(p.d).trim());
        if (open) {
          expect(p.fill, `${name}.filled open path "${resolvePathValue(p.d)}" fills by implicit close`).toBe('none');
        }
      }
    }
  });

  it('cuts every knockout mark at DETAIL_STROKE, heavier than any base line', () => {
    for (const name of NOUNS) {
      const block = glyphBlock(name, 'filled');
      for (const m of block.matchAll(/<Path\b([\s\S]*?)\/>/g)) {
        const p = attrs(m[1]);
        if (p.stroke === 'KNOCKOUT') {
          expect(p.strokeWidth, `${name}.filled knockout mark "${p.d}"`).toBe('DETAIL_STROKE');
        }
      }
    }
  });
});
