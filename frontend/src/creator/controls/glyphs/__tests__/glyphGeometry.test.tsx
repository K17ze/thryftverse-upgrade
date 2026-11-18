import React from 'react';
import { describe, it, expect } from 'vitest';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { STROKE_WIDTH, DASH_LINECAP } from '../glyphShared';
import * as arrangementGlyphs from '../arrangementGlyphs';
import * as editingGlyphs from '../editingGlyphs';
import * as styleGlyphs from '../styleGlyphs';
import * as textGlyphs from '../textGlyphs';
import * as toolGlyphs from '../toolGlyphs';

/**
 * Walks every exported CreatorGlyph renderer in both states and asserts the
 * shared optical grammar holds on the emitted geometry itself:
 *   - every `d` parses as strict SVG path data (no dead commands)
 *   - all coordinates including half-stroke stay inside the [1,23] live area
 *   - every stroked element uses the shared weight (or a documented exception)
 *   - open stroked subpaths declare a cap; dashed guides declare DASH_LINECAP
 *     (round caps fuse the family's 2–3-unit dashes into a solid line)
 *   - container-size rects (≥16 wide) carry the shared radius (rx ≥ 4.5)
 *   - paired glyphs actually render differently when selected, and glyphs
 *     flagged as carrying interior detail keep it as evenodd knockouts
 */

const LIVE_MIN = 1;
const LIVE_MAX = 23;
const GRID_TOLERANCE = 0.05;

const MODULES: Record<string, Record<string, unknown>> = {
  arrangementGlyphs,
  editingGlyphs,
  styleGlyphs,
  textGlyphs,
  toolGlyphs,
};

// Deliberate weight exceptions: the "stroke" glyph depicts stroke weight, so
// its subject line is heavier and its guide lines lighter than the band.
const STROKE_WIDTH_EXCEPTIONS: Record<string, number[]> = {
  StrokeGlyph: [3.5, STROKE_WIDTH * 0.6],
};

// Stroke-only glyphs with no meaningful filled variant — the control chrome
// carries their selected emphasis (grammar: filled "where meaningful").
const SINGLE_STATE_GLYPHS = new Set([
  'AlignLeftGlyph',
  'AlignCenterGlyph',
  'AlignRightGlyph',
  'BoldGlyph',
  'ItalicGlyph',
  'UnderlineGlyph',
  'UndoGlyph',
  'RedoGlyph',
  // Stroke-only nouns — a filled chain link or hash mark loses the open
  // silhouette that carries the metaphor; selected rides on the backplate.
  'LinkGlyph',
  'HashtagGlyph',
]);

// ── strict-ish SVG path parser ──────────────────────────────────────────

interface ParsedPath {
  /** Points sampled on the curve (segments, arc sweeps, bezier subdivisions). */
  points: Array<[number, number]>;
  /** True when at least one subpath is not closed with Z. */
  hasOpenSubpath: boolean;
}

function parsePath(d: string): ParsedPath {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:[eE][+-]?\d+)?/g) ?? [];
  if (tokens.join('').replace(/\s+/g, '').length !== d.replace(/\s+/g, '').length) {
    throw new Error(`unparseable path data: ${d}`);
  }
  const points: Array<[number, number]> = [];
  let i = 0;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let subpathOpen = false;
  let hasOpenSubpath = false;
  const num = (): number => {
    const t = tokens[i++];
    const n = Number(t);
    if (t === undefined || /[a-zA-Z]/.test(t) || !Number.isFinite(n)) {
      throw new Error(`expected number in path: ${d}`);
    }
    return n;
  };
  let cmd = '';
  const closeSubpathIfOpen = () => {
    if (subpathOpen) hasOpenSubpath = true;
    subpathOpen = false;
  };

  const sampleArc = (rx: number, ry: number, rot: number, laf: number, sf: number, x2: number, y2: number) => {
    const phi = (rot * Math.PI) / 180;
    const dx = (x - x2) / 2;
    const dy = (y - y2) / 2;
    const x1p = Math.cos(phi) * dx + Math.sin(phi) * dy;
    const y1p = -Math.sin(phi) * dx + Math.cos(phi) * dy;
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lam > 1) {
      rx *= Math.sqrt(lam);
      ry *= Math.sqrt(lam);
    }
    const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let co = Math.sqrt(Math.max(0, num2 / den));
    if (laf === sf) co = -co;
    const cxp = (co * rx * y1p) / ry;
    const cyp = (-co * ry * x1p) / rx;
    const cx = Math.cos(phi) * cxp - Math.sin(phi) * cyp + (x + x2) / 2;
    const cy = Math.sin(phi) * cxp + Math.cos(phi) * cyp + (y + y2) / 2;
    const angle = (ux: number, uy: number, vx: number, vy: number) => {
      const a = Math.acos(
        Math.min(1, Math.max(-1, (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy)))),
      );
      return ux * vy - uy * vx < 0 ? -a : a;
    };
    const t1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
    let dt = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sf && dt > 0) dt -= 2 * Math.PI;
    if (sf && dt < 0) dt += 2 * Math.PI;
    const steps = Math.max(8, Math.ceil(Math.abs(dt) / (Math.PI / 16)));
    for (let k = 0; k <= steps; k += 1) {
      const t = t1 + (dt * k) / steps;
      points.push([
        cx + rx * Math.cos(t) * Math.cos(phi) - ry * Math.sin(t) * Math.sin(phi),
        cy + rx * Math.cos(t) * Math.sin(phi) + ry * Math.sin(t) * Math.cos(phi),
      ]);
    }
    x = x2;
    y = y2;
  };

  while (i < tokens.length) {
    const t = tokens[i];
    if (/[a-zA-Z]/.test(t)) {
      cmd = t;
      i += 1;
      if (cmd.toUpperCase() !== 'Z' && !'MLHVCSQTA'.includes(cmd.toUpperCase())) {
        throw new Error(`unknown command "${cmd}" in path: ${d}`);
      }
    }
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case 'M': {
        closeSubpathIfOpen();
        let nx = num();
        let ny = num();
        if (rel) {
          nx += x;
          ny += y;
        }
        x = nx;
        y = ny;
        sx = nx;
        sy = ny;
        points.push([x, y]);
        subpathOpen = true;
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L': {
        let nx = num();
        let ny = num();
        if (rel) {
          nx += x;
          ny += y;
        }
        x = nx;
        y = ny;
        points.push([x, y]);
        break;
      }
      case 'H': {
        let nx = num();
        if (rel) nx += x;
        x = nx;
        points.push([x, y]);
        break;
      }
      case 'V': {
        let ny = num();
        if (rel) ny += y;
        y = ny;
        points.push([x, y]);
        break;
      }
      case 'C': {
        const [c1x, c1y, c2x, c2y, ex, ey] = [num(), num(), num(), num(), num(), num()];
        const [ax, ay, bx, by, fx, fy] = rel
          ? [c1x + x, c1y + y, c2x + x, c2y + y, ex + x, ey + y]
          : [c1x, c1y, c2x, c2y, ex, ey];
        for (let k = 0; k <= 16; k += 1) {
          const tt = k / 16;
          const mt = 1 - tt;
          points.push([
            mt ** 3 * x + 3 * mt * mt * tt * ax + 3 * mt * tt * tt * bx + tt ** 3 * fx,
            mt ** 3 * y + 3 * mt * mt * tt * ay + 3 * mt * tt * tt * by + tt ** 3 * fy,
          ]);
        }
        x = fx;
        y = fy;
        break;
      }
      case 'S': {
        const [c2x, c2y, ex, ey] = [num(), num(), num(), num()];
        const [bx, by, fx, fy] = rel ? [c2x + x, c2y + y, ex + x, ey + y] : [c2x, c2y, ex, ey];
        for (let k = 0; k <= 16; k += 1) {
          const tt = k / 16;
          const mt = 1 - tt;
          points.push([
            mt ** 3 * x + 3 * mt * mt * tt * x + 3 * mt * tt * tt * bx + tt ** 3 * fx,
            mt ** 3 * y + 3 * mt * mt * tt * y + 3 * mt * tt * tt * by + tt ** 3 * fy,
          ]);
        }
        x = fx;
        y = fy;
        break;
      }
      case 'Q': {
        const [c1x, c1y, ex, ey] = [num(), num(), num(), num()];
        const [ax, ay, fx, fy] = rel ? [c1x + x, c1y + y, ex + x, ey + y] : [c1x, c1y, ex, ey];
        for (let k = 0; k <= 16; k += 1) {
          const tt = k / 16;
          const mt = 1 - tt;
          points.push([mt * mt * x + 2 * mt * tt * ax + tt * tt * fx, mt * mt * y + 2 * mt * tt * ay + tt * tt * fy]);
        }
        x = fx;
        y = fy;
        break;
      }
      case 'T': {
        let nx = num();
        let ny = num();
        if (rel) {
          nx += x;
          ny += y;
        }
        x = nx;
        y = ny;
        points.push([x, y]);
        break;
      }
      case 'A': {
        const [rx, ry, rot, laf, sf, ex, ey] = [num(), num(), num(), num(), num(), num(), num()];
        sampleArc(rx, ry, rot, laf, sf, rel ? ex + x : ex, rel ? ey + y : ey);
        break;
      }
      case 'Z': {
        x = sx;
        y = sy;
        subpathOpen = false;
        points.push([x, y]);
        break;
      }
      default:
        throw new Error(`unhandled command "${cmd}" in path: ${d}`);
    }
  }
  closeSubpathIfOpen();
  if (points.length === 0) throw new Error(`empty path: ${d}`);
  return { points, hasOpenSubpath };
}

// ── render helpers ──────────────────────────────────────────────────────

interface RenderedElement {
  type: string;
  props: Record<string, unknown>;
}

const renderGlyph = (
  Glyph: (props: { selected: boolean }) => React.ReactElement,
  selected: boolean,
): RenderedElement[] => {
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Glyph selected={selected} />);
  });
  // Host-element lookups are cast `as never`: react-test-renderer types that
  // parameter as a component ElementType, not as a string tag name.
  return ['Path', 'Rect', 'Circle', 'Line', 'Ellipse', 'Polygon', 'Polyline'].flatMap((type) =>
    renderer.root.findAllByType(type as never).map((el) => ({ type, props: el.props })),
  );
};

const num = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`non-numeric coordinate: ${String(v)}`);
  return n;
};

const elementPoints = (el: RenderedElement): Array<[number, number]> => {
  const p = el.props;
  switch (el.type) {
    case 'Path':
      return parsePath(String(p.d)).points;
    case 'Rect': {
      const [rx, ry, w, h] = [num(p.x ?? 0), num(p.y ?? 0), num(p.width ?? 0), num(p.height ?? 0)];
      return [
        [rx, ry],
        [rx + w, ry + h],
      ];
    }
    case 'Circle':
    case 'Ellipse': {
      const [cx, cy] = [num(p.cx ?? 0), num(p.cy ?? 0)];
      const rx = num(p.r ?? p.rx ?? 0);
      const ry = num(p.r ?? p.ry ?? 0);
      return [
        [cx - rx, cy - ry],
        [cx + rx, cy + ry],
      ];
    }
    case 'Line':
      return [
        [num(p.x1 ?? 0), num(p.y1 ?? 0)],
        [num(p.x2 ?? 0), num(p.y2 ?? 0)],
      ];
    case 'Polygon':
    case 'Polyline':
      return String(p.points ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .reduce<Array<[number, number]>>((acc, v, idx, all) => {
          if (idx % 2 === 0) acc.push([v, all[idx + 1]]);
          return acc;
        }, []);
    default:
      return [];
  }
};

const glyphEntries = Object.entries(MODULES).flatMap(([moduleName, mod]) =>
  Object.entries(mod)
    .filter(
      ([name, value]) => name.endsWith('Glyph') && typeof value === 'function',
    )
    .map(([name, value]) => ({
      moduleName,
      name,
      Glyph: value as (props: { selected: boolean }) => React.ReactElement,
    })),
);

// ── the walk ────────────────────────────────────────────────────────────

describe('CreatorGlyph geometry — every export walks the shared grammar', () => {
  it('walks the full five-family glyph set', () => {
    expect(glyphEntries.length).toBe(72);
  });

  describe.each(glyphEntries.map((g) => [g.moduleName, g.name, g.Glyph] as const))(
    '%s / %s',
    (_module, name, Glyph) => {
      const states = [false, true].map((selected) => ({
        selected,
        elements: renderGlyph(Glyph, selected),
      }));

      it('renders geometry in both states', () => {
        for (const { elements } of states) expect(elements.length).toBeGreaterThan(0);
      });

      it('keeps every coordinate inside the [1,23] live area incl. half-stroke', () => {
        for (const { elements } of states) {
          for (const el of elements) {
            const half = el.props.strokeWidth !== undefined ? num(el.props.strokeWidth) / 2 : 0;
            for (const [px, py] of elementPoints(el)) {
              expect(
                px - half >= LIVE_MIN - GRID_TOLERANCE && px + half <= LIVE_MAX + GRID_TOLERANCE &&
                py - half >= LIVE_MIN - GRID_TOLERANCE && py + half <= LIVE_MAX + GRID_TOLERANCE,
                `${name} ${el.type} point (${px},${py})±${half} leaves the live area: ${String(el.props.d ?? '')}`,
              ).toBe(true);
            }
          }
        }
      });

      it('uses only allowed stroke weights on stroked elements', () => {
        const allowed = [STROKE_WIDTH, ...(STROKE_WIDTH_EXCEPTIONS[name] ?? [])];
        for (const { elements } of states) {
          for (const el of elements) {
            if (el.props.stroke === undefined || el.props.stroke === 'none') continue;
            expect(
              allowed.some((w) => Math.abs(num(el.props.strokeWidth) - w) < 1e-6),
              `${name} strokeWidth=${String(el.props.strokeWidth)} not in [${allowed}]`,
            ).toBe(true);
          }
        }
      });

      it('declares a cap on open stroked paths and DASH_LINECAP on dashes', () => {
        for (const { elements } of states) {
          for (const el of elements) {
            const stroked = el.props.stroke !== undefined && el.props.stroke !== 'none';
            if (!stroked) continue;
            if (el.props.strokeDasharray !== undefined) {
              expect(
                el.props.strokeLinecap,
                `${name} dashed ${el.type} must use square dash ends`,
              ).toBe(DASH_LINECAP);
              continue;
            }
            if (el.type === 'Path' && parsePath(String(el.props.d)).hasOpenSubpath) {
              expect(
                el.props.strokeLinecap,
                `${name} open path "${String(el.props.d).slice(0, 40)}" has no cap`,
              ).toBeDefined();
            }
          }
        }
      });

      it('paints only with currentColor', () => {
        for (const { elements } of states) {
          for (const el of elements) {
            for (const paint of [el.props.fill, el.props.stroke]) {
              expect(
                paint === undefined || paint === 'none' || paint === 'currentColor',
                `${name} literal paint ${String(paint)}`,
              ).toBe(true);
            }
          }
        }
      });

      it('container-size rects use the shared corner radius', () => {
        for (const { elements } of states) {
          for (const el of elements) {
            if (el.type !== 'Rect') continue;
            const w = num(el.props.width ?? 0);
            if (w < 16) continue;
            expect(
              num(el.props.rx ?? 0) >= 4.5,
              `${name} Rect w=${w} rx=${String(el.props.rx)} under the shared radius`,
            ).toBe(true);
          }
        }
      });

      it('selected variants keep interior meaning as knockouts', () => {
        if (!INTERIOR_DETAIL_GLYPHS.has(name)) return;
        const selected = states[1].elements;
        const hasEvenOdd = selected.some(
          (el) => el.type === 'Path' && el.props.fillRule === 'evenodd' && el.props.fill !== 'none',
        );
        expect(hasEvenOdd, `${name} selected state lost its interior detail`).toBe(true);
      });

      it('selected state has no hairline knockout strokes', () => {
        // Knockout/Mask detail must be at least the house weight (2.0); the
        // contract floor is 1.5 to allow deliberate exceptions.
        for (const el of states[1].elements) {
          if (el.props.stroke === undefined || el.props.stroke === 'none') continue;
          expect(
            num(el.props.strokeWidth ?? STROKE_WIDTH) >= 1.5,
            `${name} selected strokes a knockout at ${String(el.props.strokeWidth)}`,
          ).toBe(true);
        }
      });

      it('checkerboard-prone glyphs avoid overlapping evenodd fills in selected', () => {
        // Overlapping subpaths XOR each other under evenodd — these glyphs
        // keep their meaning as separate nonzero shapes instead.
        if (!NON_EVENODD_SELECTED.has(name)) return;
        for (const el of states[1].elements) {
          expect(el.props.fillRule).not.toBe('evenodd');
        }
      });

      it('renders a distinct selected variant where the pair is meaningful', () => {
        if (SINGLE_STATE_GLYPHS.has(name)) return;
        const signature = (els: RenderedElement[]) =>
          els.map((el) => `${el.type}${JSON.stringify(el.props)}`).sort();
        expect(signature(states[0].elements)).not.toEqual(signature(states[1].elements));
      });
    },
  );
});

// Glyphs whose interior detail is the meaning — their selected state must
// keep it visible, built as a single evenodd silhouette (or a Mask).
const NON_EVENODD_SELECTED = new Set([
  'CropGlyph',
  'AlignHCenterGlyph',
  'AlignVCenterGlyph',
]);

const INTERIOR_DETAIL_GLYPHS = new Set([
  'TrimGlyph', 'BringForwardGlyph', 'BringBackGlyph', 'CaptionGlyph',
  'FreezeFrameGlyph', 'GradientGlyph', 'TextBackgroundGlyph', 'CutoutGlyph',
  'TimerGlyph', 'OpacityGlyph', 'PaletteGlyph', 'WaveformGlyph',
  'TimelineGlyph', 'ProductTagGlyph', 'StrokeGlyph', 'SafeZoneGlyph',
  'LayersGlyph', 'TransitionGlyph',
  'StickerGlyph', 'VoiceoverGlyph', 'PreviewGlyph', 'DraftsGlyph',
  'SettingsGlyph', 'KeyframeGlyph',
  'DistributeHGlyph', 'DistributeVGlyph', 'DuplicateGlyph', 'CopyGlyph',
  'PasteGlyph', 'ReplaceGlyph', 'AddFrameGlyph', 'AddPhotoGlyph', 'GifGlyph',
  'ShapeGlyph', 'DeleteGlyph', 'MoodboardGlyph', 'TextGlyph', 'FontGlyph',
  'SplitGlyph', 'AdjustGlyph', 'FilterGlyph', 'EnhanceGlyph',
  'EyedropperGlyph', 'DrawingGlyph', 'EditGlyph', 'EraserGlyph',
]);
