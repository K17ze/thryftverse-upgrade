/**
 * houseNounGlyphs.test.tsx — the rules the mobile house layer is held to.
 *
 * Why these particular assertions:
 *   - The drawn list is checked as a set. A layer like this grows by accretion
 *     until it is drawing chevrons and info-circles and has become its own
 *     generic library; the nouns are the ones that name a thing this product
 *     has: the original census of seven, the three funding/exchange verbs task
 *     I4 audited in (`.flagship/icon-milestone/task-I4-report.md`), and the three
 *     trust nouns — `case` (a message or claim under review), `dispatch` (the
 *     hand-off to a courier), `protection` (what a purchase safeguard is) — added
 *     when the item-detail, order and conversation trust rows were moved off
 *     borrowed marks. Naming them here is the point of the assertion: an added
 *     noun is a deliberate act, and it then has to pass every grammar rule below
 *     like the rest of the layer.
 *   - The geometry is compared against `AppGlyph`'s licensed coolicons set. The
 *     failure this layer exists to fix is a noun drawn from somebody else's
 *     library, so "not copied from the library" is the load-bearing assertion.
 *   - One drawing grammar for the whole layer: grid, stroke, butt caps, miter
 *     joins. A system reads as designed when its line rules are identical
 *     everywhere, and as generated when they drift glyph by glyph.
 *   - A selected state must be the same picture at a different weight. New
 *     geometry in a selected state is how an icon set turns into two icon sets.
 *   - The façade is tested through both doors it offers (`concept` and `name`),
 *     because the app uses both, and a noun that only resolves through one door
 *     is a noun that will be drawn two ways.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

vi.mock('react-native-svg', () => {
  const MockSvg = ({ children, ...props }: any) => React.createElement('Svg', props, children);
  const MockPath = (props: any) => React.createElement('Path', props);
  const MockG = ({ children, ...props }: any) => React.createElement('G', props, children);
  const MockCircle = (props: any) => React.createElement('Circle', props);
  const MockRect = (props: any) => React.createElement('Rect', props);
  return {
    Svg: MockSvg,
    Path: MockPath,
    G: MockG,
    Circle: MockCircle,
    Rect: MockRect,
    default: MockSvg,
  };
});

vi.mock('@expo/vector-icons', () => ({
  Ionicons: (props: any) => React.createElement('Ionicons', props),
}));

const PALETTE = {
  textPrimary: '#16130f',
  textInverse: '#fbf9f6',
  background: '#fbf9f6',
  surface: '#ffffff',
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: PALETTE }),
}));
import {
  HOUSE_GLYPHS,
  HOUSE_GLYPH_NAMES,
  HOUSE_GLYPH_GRAMMAR,
  isHouseGlyphName,
} from '../components/common/HouseGlyphs';
import { APP_GLYPH_REGISTRY } from '../components/common/AppGlyph';
import { AppIcon } from '../components/common/AppIcon';

const NOUNS = [
  'analytics',
  'auction',
  'bag',
  'bell',
  'bookmark',
  'box',
  'card',
  'case',
  'deposit',
  'dispatch',
  'explore',
  'follower',
  'heart',
  'home',
  'inventory',
  'megaphone',
  'message',
  'offer',
  'protection',
  'search',
  'send',
  'share',
  'trade',
  'trending',
  'verified',
  'withdraw',
];

function renderPair(name: string, variant: 'outline' | 'filled') {
  const glyph = (HOUSE_GLYPHS as Record<string, any>)[name][variant]({
    size: 24,
    color: PALETTE.textPrimary,
    knockout: PALETTE.textInverse,
  });
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(glyph as any);
  });
  const svg = renderer.root.findByType('Svg' as any);
  const shapes = renderer.root.findAll(
    (node: any) => node.type === 'Path' || node.type === 'Rect' || node.type === 'Circle',
  );
  return { svg, shapes, props: svg.props as Record<string, unknown> };
}

function renderPairAt(name: string, size: number) {
  const glyph = (HOUSE_GLYPHS as Record<string, any>)[name].outline({
    size,
    color: PALETTE.textPrimary,
    knockout: PALETTE.textInverse,
  });
  let renderer: any;
  act(() => {
    renderer = TestRenderer.create(glyph as any);
  });
  return { props: renderer.root.findByType('Svg' as any).props as Record<string, unknown> };
}

/** A shape identity that does not depend on colour or weight: what is drawn, not
 *  how heavily it is drawn. A selected state exists to change weight — the web
 *  layer thickens its line and enlarges its dot — so radius is deliberately left
 *  out of the identity while position and geometry are not. */
function geometryOf(shapes: any[]): string[] {
  return shapes.map((shape: any) => {
    const p = shape.props as Record<string, unknown>;
    if (shape.type === 'Path') return `path:${p.d}`;
    if (shape.type === 'Rect') return `rect:${[p.x, p.y, p.width, p.height].join(',')}`;
    return `circle:${[p.cx, p.cy].join(',')}`;
  });
}

describe('the house layer: nouns this product owns, drawn here', () => {
  it('draws exactly the owned nouns, and no universal idea', () => {
    expect([...HOUSE_GLYPH_NAMES].sort()).toEqual(NOUNS);
    // The census said the busiest requests in these surfaces are forward, info,
    // warning, alert, lock, close, check. Drawing any of them here would be the
    // same mistake as borrowing them.
    for (const universal of ['forward', 'back', 'info', 'warning', 'alert', 'close', 'lock', 'check']) {
      expect(isHouseGlyphName(universal)).toBe(false);
    }
  });

  it('draws each noun as its own geometry, not as a copy from the licensed library', () => {
    const libraryPaths = new Set<string>();
    for (const paths of Object.values(APP_GLYPH_REGISTRY as unknown as Record<string, readonly string[]>)) {
      for (const d of paths) libraryPaths.add(d.trim());
    }
    expect(libraryPaths.size).toBeGreaterThan(0);

    for (const name of NOUNS) {
      const { shapes } = renderPair(name, 'outline');
      const drawn = shapes
        .map((shape: any) => (shape.props as Record<string, unknown>).d)
        .filter((d: unknown): d is string => typeof d === 'string')
        .map((d: string) => d.trim());
      expect(drawn.length).toBeGreaterThan(0);
      for (const d of drawn) {
        expect(libraryPaths.has(d)).toBe(false);
      }
    }
  });

  it('carries the published weight rule across the size bands the app asks for', () => {
    // A stroke is a line of a width on a screen, not a number of grid units. The
    // measured ink of the marks these nouns sit beside (web/scripts/
    // oct12-icon-weight-*.mjs|py) is ~1.5px at 16px and ~2.25px at 18px. The
    // base stroke is now a constant 2.0 units on the 24 grid, which is 8.33% of
    // nominal at every size — the same optical ratio the reference icon set
    // holds — instead of the previous 1.6 units (6.67%), which read as the
    // quieter, thinner mark than the glyphs it sits beside.
    for (const size of [12, 14, 16, 18, 20, 22, 24, 32]) {
      const { props } = renderPairAt('offer', size);
      const stroke = Number(props.strokeWidth);
      const rendered = (stroke * size) / 24;
      // The floor is honoured across the band the app actually asks these nouns
      // to work in — 16px and up, where they sit in a notification row or a
      // seller rail beside borrowed marks. Below that the grid cap binds first,
      // which is deliberate: at 12–14px a 1.35px line fills a noun's own gaps
      // and the drawing becomes a blob. The answer there is fewer features, not
      // a heavier line, and that is recorded rather than hidden by this test.
      if (size >= 16) {
        expect(rendered).toBeGreaterThanOrEqual(1.34);
      }
      expect(stroke).toBeLessThanOrEqual(2.1);
      expect(stroke).toBeGreaterThanOrEqual(1.6);
      // Above 22 the grid cap stops binding and the base stroke is what ships.
      // That base is 2.0 units on a 24 grid — 8.33% of nominal, the same optical
      // weight the reference icon set holds at every size — so the drawn line is
      // the intentional 2.0, not the previous 1.6.
      if (size >= 22) expect(stroke).toBe(2.0);
    }
  });

  it('holds one drawing grammar across every noun and both states', () => {
    expect(HOUSE_GLYPH_GRAMMAR).toMatchObject({ grid: 24, stroke: 2.0, linecap: 'butt', linejoin: 'miter' });

    for (const name of NOUNS) {
      for (const variant of ['outline', 'filled'] as const) {
        const { props } = renderPair(name, variant);
        expect(props.viewBox).toBe('0 0 24 24');
        expect(props.strokeWidth).toBe(2);
        expect(props.strokeLinecap).toBe('butt');
        expect(props.strokeLinejoin).toBe('miter');
        expect(props.stroke).toBe(PALETTE.textPrimary);
        // Resting is a drawing made of lines; active is the same drawing with
        // its masses inked.
        expect(props.fill).toBe(variant === 'outline' ? 'none' : PALETTE.textPrimary);
      }
    }
  });

  it('makes a selected state the same drawing at a different weight', () => {
    for (const name of NOUNS) {
      const resting = new Set(geometryOf(renderPair(name, 'outline').shapes));
      const active = geometryOf(renderPair(name, 'filled').shapes);
      expect(active.length).toBeGreaterThan(0);
      // A selected state may drop a shape that a filled mass swallows (the
      // gavel's bands); it may not add, move or replace one.
      expect(active.length).toBeLessThanOrEqual(resting.size);
      for (const shape of active) {
        if (!resting.has(shape)) {
          throw new Error(
            `the selected state of ${name} invented ${shape}; the resting drawing was ${[...resting].join(' | ')}`,
          );
        }
      }
    }
  });

  it('prints the mark on an inked mass in the inverse ink', () => {
    const { shapes } = renderPair('verified', 'filled');
    const mark = shapes.find(
      (shape: any) => (shape.props as Record<string, unknown>).d === 'm8.4 11.3 2.7 2.8 4.5-5.5',
    );
    expect(mark).toBeTruthy();
    expect((mark!.props as Record<string, unknown>).stroke).toBe(PALETTE.textInverse);
    expect((mark!.props as Record<string, unknown>).fill).toBe('none');
  });
});

describe('AppIcon routes a drawn noun through the house layer', () => {
  function render(element: React.ReactElement) {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(element);
    });
    const house = renderer.root.findAll(
      (node: any) => typeof node.type === 'string' && String(node.props?.testID ?? '').startsWith('house-glyph-'),
    );
    const borrowed = renderer.root.findAll((node: any) => node.type === 'Ionicons');
    return { house, borrowed };
  }

  it('answers the name door with the house drawing', () => {
    for (const name of NOUNS) {
      const { house, borrowed } = render(<AppIcon name={name as any} size={20} />);
      expect(house.length).toBe(1);
      expect(house[0].props.testID).toBe(`house-glyph-${name}`);
      expect(borrowed.length).toBe(0);
    }
  });

  it('answers the concept door with the same house drawing', () => {
    // Both doors have to land on the same noun, or the noun gets drawn two
    // ways depending on how a surface happened to ask.
    for (const concept of ['offer', 'verified', 'trending', 'analytics', 'inventory'] as const) {
      const { house, borrowed } = render(<AppIcon concept={concept} size={20} />);
      expect(house.length).toBe(1);
      expect(house[0].props.testID).toBe(`house-glyph-${concept}`);
      expect(borrowed.length).toBe(0);
    }
  });

  it('leaves a universal idea with the shared family', () => {
    for (const name of ['info', 'close', 'lock', 'forward'] as const) {
      const { house, borrowed } = render(<AppIcon name={name} size={20} />);
      expect(house.length).toBe(0);
      expect(borrowed.length).toBe(1);
    }
  });

  it('sizes the drawing from the same size token as everything else', () => {
    let renderer: any;
    act(() => {
      renderer = TestRenderer.create(<AppIcon name="auction" size="lg" />);
    });
    const house = renderer.root.findAll(
      (node: any) => typeof node.type === 'string' && String(node.props?.testID ?? '').startsWith('house-glyph-'),
    );
    // IconSize.lg is 24pt; the borrowed path would have honoured it too, and a
    // house noun that ignored the scale would be the same defect in a new place.
    expect((house[0].props as Record<string, unknown>).width).toBe(24);
    expect((house[0].props as Record<string, unknown>).height).toBe(24);
  });
});
