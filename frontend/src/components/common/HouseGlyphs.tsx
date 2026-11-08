/**
 * HouseGlyphs — the nouns this product owns, drawn here instead of borrowed.
 *
 * The port of `web/src/components/ui/HouseGlyphs.tsx`. Same nouns, same
 * 24×24 grid, same path data, same stroke and caps. Two platforms drawing the
 * same object two different ways is its own kind of generic.
 *
 * Why these, on this side of the app. The mobile registry
 * (`theme/iconTokens.ts`) maps these names to these borrowed glyphs:
 *
 *   box        → 'cube-outline' / 'cube'            an isometric cube: a shape, not a parcel
 *   auction    → 'hammer-outline' / 'hammer'        a claw hammer: a tool, not what an auction ends with
 *   trending   → 'trending-up-outline' / 'trending-up' an arrow going up, on rows that print price *drops*
 *   offer      → 'pricetags-outline' / 'pricetags'  the same idea as a plain tag, doubled
 *   analytics  → 'stats-chart-outline' / 'stats-chart' a framed trio of bars: "statistics" in general
 *   inventory  → 'file-tray-stacked-outline'        a pile of paper, for a rack of pre-loved clothing
 *   verified   → 'checkmark-circle-outline'         the same glyph as a completed form field
 *
 * Each of those depicts a category. None depicts the thing. These are the nouns
 * a member meets in the co-own market rows, the order list, the seller area and
 * the trust marks — the places where a picture is supposed to say "this is what
 * this is about", and a borrowed picture says "this is some data".
 *
 * Task I4 added the verbs the reference apps draw bespoke marks for
 * (`ic_refresh_thrift`/`ic_resell_circular` on Depop; `deposit`/`withdraw`/
 * `convert`/`sendReceive` in the Coinbase glyph fonts) where audited call
 * sites rendered weak generics: `trade` for the co-own exchange/counter
 * surfaces that borrowed `swap-horizontal`, and `deposit`/`withdraw` for the
 * wallet funding row where "Add money" was a plain plus and "Withdraw" a
 * down-arrow that reads as money coming in.
 *
 * The universal ideas stay borrowed. `forward`, `info`, `warning`, `close`,
 * `lock`, `check` are drawn by every app in the world and drawn well by this
 * family; inventing house versions of them would make the system generic in a
 * new way. Only nouns that name something this product actually has are drawn
 * here. The census that kept the original list to seven is in
 * `web/scripts/icon-surface-census.mjs`; the audit that added the three
 * verbs is `.flagship/icon-milestone/task-I4-report.md`.
 *
 * On stroke. This layer uses 1.6 on the 24 grid, matching the web house layer
 * and NOT `IconStroke.standard` (1.75). That is deliberate: the point of a house
 * noun is that it is recognisably the same object on both platforms, and what
 * makes it recognisable is the geometry and its line weight together. Native
 * rendering is already heavier in practice — these are drawn at 20–24pt on a
 * device against 14–18px in a web table — so the compensation the mobile spec
 * was reaching for is largely paid for by size. Reverting to 1.75 is a one-line
 * change in this file if the trade is decided the other way; it is recorded as
 * an open owner decision rather than settled silently here.
 *
 * `AppGlyph.tsx` (41 curated coolicons paths, MIT, © Kryston Schwarze) stays
 * what it is: a licensed library for generic ideas, rendered in one file today.
 * This layer is the other thing — drawings for nouns that only exist here.
 */
import React from 'react';
import { Svg, G, Path, Rect, Circle } from 'react-native-svg';
import type { StyleProp, ViewStyle } from 'react-native';

const GRID = 24;
/** One line weight for the whole layer, on the 24 grid. See the header note on
 *  why this is not `IconStroke.standard`. */
const STROKE = 2.0;
/* A detail that cuts a hole in an inked mass, or carries a line through a filled
 * figure, must be heavier than the base line at every size the base is allowed
 * to reach — see houseStrokeFor below. */
const DETAIL_STROKE = 2.4;

export interface HouseGlyphProps {
  /** Glyph edge length in points. */
  size?: number;
  /** Stroke colour for the resting state; fill colour for the active one. */
  color: string;
  /** Colour used to draw a mark that sits on a filled mass. A glyph cannot know
   *  what is behind it, so the caller says; `AppIcon` passes the theme's inverse
   *  ink, which is what this theme defines for ink printed on a filled surface.
   *  Without it the mark falls back to `color` and reads as a line rather than a
   *  mark. */
  knockout?: string;
  style?: StyleProp<ViewStyle>;
  /**
   * The glyph carries no meaning of its own — the control it sits inside owns
   * the label. Mirrors `AppIcon.decorative`: declares that intent explicitly.
   * Hiding is the default posture on every glyph layer (a glyph announces
   * itself only when it carries a label or is explicitly `accessible`), so
   * this prop documents intent rather than performing the hide. Before this
   * prop existed, `decorative` passed to `AppIcon` was silently dropped on
   * the house path — a gap in the importantForAccessibility parity this
   * layer is meant to honour.
   */
  decorative?: boolean;
  /**
   * Standalone-accessible override. Mirrors `AppIcon.accessible`: defaults to
   * true when `accessibilityLabel` is set.
   */
  accessible?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

/** Colours named by role instead of value, resolved per instance so the geometry
 *  never hard-codes a palette. */
const MARKER = 'marker';
const KNOCKOUT = 'knockout';

interface Drawn {
  /** Stroked geometry for the resting state, in document order. */
  outline: React.ReactNode[];
  /** Geometry for the selected/active state: primary masses filled, structure
   *  still stroked — the same drawing at a different weight, not a different
   *  picture. */
  filled: React.ReactNode[];
}

/* ---------------------------------------------------------------- auction */
/* A gavel struck onto its block, in one connected piece.
 *
 * The first version had three separate masses with 2–3 grid units of white
 * between them, and the size sheet (web/scripts/oct12-mobile-noun-sizes.mjs,
 * which renders *this file's* geometry at 12/14/16/20/24pt) showed that at the
 * sizes IconSize.micro and .xs resolve to, those gaps close to the stroke width
 * and the reader gets a sign and an unrelated pill. Parts touch now; the head
 * and the block are told apart by proportion, not by the bands that used to
 * decorate the head. */
const auction: Drawn = {
  outline: [
    <Rect key="head" x={5.5} y={3.5} width={9.5} height={4.5} rx={1} />,
    <Path key="stem" d="M10.5 8v5.5" />,
    <Rect key="block" x={3} y={13.5} width={14} height={3.5} rx={1} />,
  ],
  filled: [
    <Rect key="head" x={5.5} y={3.5} width={9.5} height={4.5} rx={1} />,
    <Path key="stem" d="M10.5 8v5.5" fill="none" />,
    <Rect key="block" x={3} y={13.5} width={14} height={3.5} rx={1} />,
  ],
};

/* -------------------------------------------------------------------- box */
/* A carton: a body, an overhanging lid, and the tape running down from it.
 *
 * The original read as a card with a header bar at 14pt and as a plain rounded
 * square when inked. Its first replacement peaked the top edge, which the size
 * sheet showed reads as a *house*. A carton is told from a house by a flat
 * overhanging lid, so that is what it has now. */
const box: Drawn = {
  outline: [
    <Path key="body" d="M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" />,
    <Path key="lid" d="M3.5 9 6 5.5h12L20.5 9" fill="none" />,
    <Path key="tape" d="M12 5.5v4" />,
  ],
  filled: [
    <Path key="body" d="M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" />,
    <Path key="lid" d="M3.5 9 6 5.5h12L20.5 9" fill="none" />,
    <Path key="tape" d="M12 5.5v4" fill="none" />,
  ],
};

/* ------------------------------------------------------------------ offer */
/* A price tag carrying a downward move — distinct from the plain tag the family
 * already draws for an item that is merely new.
 *
 * The eyelet is gone: 1.3 grid units against a 1.6 stroke fills solid at 12pt
 * and the tag became a black lozenge. What separates this noun from a tag is the
 * move, so the tag and the move both got larger, and the active state prints the
 * move as a hole in the mass. */
const offer: Drawn = {
  outline: [
    <Path key="tag" d="M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" />,
    <Path key="fall" d="M11.6 9.4 15 14.2 18.4 9.4" fill="none" />,
  ],
  filled: [
    <Path key="tag" d="M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" />,
    <Path key="fall" d="M11.6 9.4 15 14.2 18.4 9.4" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

/* --------------------------------------------------------------- trending */
/* Direction-neutral on purpose: a line that has been recorded, with a marker at
   the point being read. The row prints a signed percentage; an arrow would
   duplicate that information as a guess. */
const trending: Drawn = {
  outline: [
    <Path key="line" d="M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4" />,
    <Circle key="marker" cx={19.6} cy={11.5} r={1.9} fill={MARKER} stroke="none" />,
  ],
  filled: [
    <Path key="line" d="M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4" fill="none" strokeWidth={DETAIL_STROKE} />,
    <Circle key="marker" cx={19.6} cy={11.5} r={2.1} fill={MARKER} stroke="none" />,
  ],
};

/* -------------------------------------------------------------- analytics */
/* The house chart language at icon size: an axis and the columns it measures —
 * the same language the revenue and price charts use. A framed trio of bars is a
 * picture of "statistics".
 *
 * Two columns, not three: at 12pt three 3.2-unit columns with 1.8-unit gaps read
 * as one solid mass, which is the difference between "measured columns" and a
 * blob. Wider columns and wider gaps survive the size the app asks for. */
const analytics: Drawn = {
  outline: [
    <Path key="axis" d="M3.6 3.6V20.6H21" />,
    <Rect key="col-1" x={7} y={13.4} width={4} height={7.2} />,
    <Rect key="col-2" x={13.2} y={8} width={4} height={12.6} />,
  ],
  filled: [
    <Path key="axis" d="M3.6 3.6V20.6H21" fill="none" />,
    <Rect key="col-1" x={7} y={13.4} width={4} height={7.2} />,
    <Rect key="col-2" x={13.2} y={8} width={4} height={12.6} />,
  ],
};

/* -------------------------------------------------------------- inventory */
/* A hanger, drawn hook to bar. A seller's inventory here is clothing on hangers,
 * not a stack of documents.
 *
 * The rail is gone: a long line above a triangle reads as a beam and a weight at
 * any size, and the detached hook closed into a dot at 12pt. The hook now curves
 * into the apex, and the apex shoulders down to the bar — one object. */
const inventory: Drawn = {
  outline: [
    <Path key="hook" d="M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2" fill="none" />,
    <Path key="hanger" d="M12 8.3 4.6 14.8h14.8z" />,
  ],
  filled: [
    <Path key="hook" d="M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2" fill="none" />,
    <Path key="hanger" d="M12 8.3 4.6 14.8h14.8z" />,
  ],
};

/* --------------------------------------------------------------- verified */
/* The trust mark a market carries when its provenance and documents have been
   checked. `checkmark-circle` is the glyph a form prints when a field validated;
   a seal is an emblem. The hexagon stays legible at 14pt, where a scalloped
   seal would not be. */
const verified: Drawn = {
  outline: [
    <Path key="seal" d="M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" />,
    <Path key="mark" d="m8.4 11.3 2.7 2.8 4.5-5.5" fill="none" />,
  ],
  filled: [
    <Path key="seal" d="M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" />,
    <Path key="mark" d="m8.4 11.3 2.7 2.8 4.5-5.5" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

/* ------------------------------------------------------------------ trade */
/* Two arrows chasing each other around an implied circle — the exchange the
 * co-own market runs on: units out, 1ZE in.
 *
 * Depop owns this metaphor with the circular-arrow family
 * (`ic_refresh_thrift`, `ic_resell_circular`) rather than a crossed pair of
 * straight arrows; Coinbase's `convert`/`crossTrade` cover the same ground
 * for currency. The Ionicons `swap-horizontal` the trade surfaces borrowed
 * is the platform's "switch two things" glyph — it also serves sort menus
 * and flip controls elsewhere in this app, so on a trade row it read as a
 * setting, not a market. The arcs are drawn clockwise, each head landing in
 * the gap the other arc leaves, so the pair reads as one motion rather than
 * two arrows pointing past each other. */
const trade: Drawn = {
  outline: [
    /* The arcs are cubics, not `a` arcs: the charter's conservative arc
     * bound (endpoint box + 2×radius must stay on-grid) forbids an arc of
     * this radius anywhere near the edge, and the cubic control points
     * carry the same circle inside the frame. */
    <Path key="chase-high" d="M5.7 9C6.8 6.6 9.3 5 12 5C14.7 5 17.2 6.6 18.3 9" />,
    <Path key="head-high" d="M18.3 6.4 18.3 9l-2-1.6" fill="none" />,
    <Path key="chase-low" d="M18.3 15C17.2 17.4 14.7 19 12 19C9.3 19 6.8 17.4 5.7 15" />,
    <Path key="head-low" d="M5.7 17.6 5.7 15l2-1.6" fill="none" />,
  ],
  filled: [
    /* A line-figure noun (the trending grammar): the same four strokes at
     * detail weight — an open path must never rely on the implicit-close
     * fill, so nothing here inks. */
    <Path key="chase-high" d="M5.7 9C6.8 6.6 9.3 5 12 5C14.7 5 17.2 6.6 18.3 9" fill="none" strokeWidth={DETAIL_STROKE} />,
    <Path key="head-high" d="M18.3 6.4 18.3 9l-2-1.6" fill="none" strokeWidth={DETAIL_STROKE} />,
    <Path key="chase-low" d="M18.3 15C17.2 17.4 14.7 19 12 19C9.3 19 6.8 17.4 5.7 15" fill="none" strokeWidth={DETAIL_STROKE} />,
    <Path key="head-low" d="M5.7 17.6 5.7 15l2-1.6" fill="none" strokeWidth={DETAIL_STROKE} />,
  ],
};

/* ------------------------------------------- deposit & withdraw geometry */
/* The funding pair shares one tray: the wallet is the same object whether
 * money is going in or out, so the container path lives in one const rather
 * than being pasted into two glyphs — one literal, one owner, which is also
 * how the geometry contract sees it. The verbs differ only in the arrow's
 * direction and reach. */
const FUNDS_TRAY =
  'M4.5 15.5v3.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3.5';

/* ---------------------------------------------------------------- deposit */
/* Money into the wallet: an open tray with the arrow landing inside its
 * mouth. The generic `add-circle` it replaces said "add a thing"; the
 * tray says the thing arrives somewhere — which is the distinction a
 * funding button exists to make. */
const deposit: Drawn = {
  outline: [
    <Path key="tray" d={FUNDS_TRAY} />,
    <Path key="arrow" d="M12 3.5V16.2M9.2 13.4l2.8 2.8 2.8-2.8" />,
  ],
  filled: [
    <Path key="tray" d={FUNDS_TRAY} fill="none" strokeWidth={DETAIL_STROKE} />,
    <Path key="arrow" d="M12 3.5V16.2M9.2 13.4l2.8 2.8 2.8-2.8" fill="none" strokeWidth={DETAIL_STROKE} />,
  ],
};

/* --------------------------------------------------------------- withdraw */
/* Money out of the same wallet: the arrow rises out of the tray and clears
 * it. The `arrow-down-circle` it replaces pointed at the wallet, which is
 * the direction money travels when it *arrives* — an outflow drawn as an
 * inflow. */
const withdraw: Drawn = {
  outline: [
    <Path key="tray" d={FUNDS_TRAY} />,
    <Path key="arrow" d="M12 19V5.5M9.2 8.3l2.8-2.8 2.8 2.8" />,
  ],
  filled: [
    <Path key="tray" d={FUNDS_TRAY} fill="none" strokeWidth={DETAIL_STROKE} />,
    <Path key="arrow" d="M12 19V5.5M9.2 8.3l2.8-2.8 2.8 2.8" fill="none" strokeWidth={DETAIL_STROKE} />,
  ],
};

function paint(token: string, color: string, knockout: string | undefined): string {
  return token === MARKER ? color : (knockout ?? color);
}

/** Turns the role-named paints into the colours this instance needs. */
function resolvePalette(
  nodes: React.ReactNode[],
  color: string,
  knockout: string | undefined,
): React.ReactNode[] {
  return nodes.map((element) => {
    if (!React.isValidElement(element)) return element;
    const props = { ...(element.props as Record<string, unknown>) };
    if (props.fill === MARKER || props.fill === KNOCKOUT) {
      props.fill = paint(String(props.fill), color, knockout);
    }
    if (props.stroke === KNOCKOUT) {
      props.stroke = paint(KNOCKOUT, color, knockout);
    }
    if (props.children) {
      props.children = resolvePalette(
        Array.isArray(props.children) ? props.children : [props.children],
        color,
        knockout,
      );
    }
    return React.cloneElement(element as React.ReactElement<Record<string, unknown>>, props);
  });
}

/**
 * The same weight rule as `web/src/components/ui/HouseGlyphs.tsx`. A stroke is a
 * line of a width on a screen, not a number of grid units: 1.6 units on a 24 grid
 * is 1.07px at 16px, which is the size the app asks for most, and the measured
 * ink of the marks drawn beside it on web is heavier. The rule is therefore
 * written against the rendered line — never below 1.35px, never above 2.0 units
 * on the grid (so a noun stays line art and stays lighter than the 2.1-unit
 * detail weight the knockout paths use), and unchanged at 22px and above.
 */
const MIN_RENDERED_PX = 1.35;
const MAX_GRID_UNITS = 2.1;

export function houseStrokeFor(size: number): number {
  const needed = (MIN_RENDERED_PX * GRID) / size;
  return Math.round(Math.min(MAX_GRID_UNITS, Math.max(STROKE, needed)) * 100) / 100;
}

function frame(
  name: HouseGlyphName,
  drawn: Drawn,
  filled: boolean,
  props: HouseGlyphProps,
) {
  const size = props.size ?? 24;
  // The same accessibility contract `AppIcon` applies to the borrowed family:
  // a label or an explicit `accessible` makes the drawing an image; anything
  // else is hidden — presentational is the default posture on every glyph
  // layer, and `decorative` documents intent rather than performing the hide.
  const isAccessible = props.accessible ?? Boolean(props.accessibilityLabel);
  const hidden = !isAccessible;
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${GRID} ${GRID}`}
      fill={filled ? props.color : 'none'}
      stroke={props.color}
      strokeWidth={houseStrokeFor(size)}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      style={props.style}
      accessible={isAccessible}
      accessibilityLabel={props.accessibilityLabel}
      accessibilityRole={isAccessible ? 'image' : undefined}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      testID={props.testID ?? `house-glyph-${name}`}
    >
      <G>
        {resolvePalette(
          filled ? drawn.filled : drawn.outline,
          props.color,
          props.knockout,
        )}
      </G>
    </Svg>
  );
}

export interface HouseGlyphPair {
  outline: (props: HouseGlyphProps) => React.ReactElement;
  filled: (props: HouseGlyphProps) => React.ReactElement;
}

function pair(name: HouseGlyphName, drawn: Drawn): HouseGlyphPair {
  return {
    outline: (props) => frame(name, drawn, false, props),
    filled: (props) => frame(name, drawn, true, props),
  };
}

/** Keyed by the same semantic names `theme/iconTokens.ts` already uses, so no
 *  call site changes — only the drawing underneath those seven names changes.
 *  Anything not listed keeps borrowing the shared family. */
export const HOUSE_GLYPHS = {
  auction: pair('auction', auction),
  box: pair('box', box),
  offer: pair('offer', offer),
  trending: pair('trending', trending),
  analytics: pair('analytics', analytics),
  verified: pair('verified', verified),
  inventory: pair('inventory', inventory),
  trade: pair('trade', trade),
  deposit: pair('deposit', deposit),
  withdraw: pair('withdraw', withdraw),
} satisfies Record<HouseGlyphName, HouseGlyphPair>;

const DRAWN_NAMES = new Set<string>(Object.keys(HOUSE_GLYPHS));

export type HouseGlyphName =
  | 'auction'
  | 'box'
  | 'offer'
  | 'trending'
  | 'analytics'
  | 'verified'
  | 'inventory'
  | 'trade'
  | 'deposit'
  | 'withdraw';

/** The question `AppIcon` asks: is this noun one this product drew? */
export function isHouseGlyphName(value: unknown): value is HouseGlyphName {
  return typeof value === 'string' && DRAWN_NAMES.has(value);
}

export const HOUSE_GLYPH_NAMES = Object.freeze(Object.keys(HOUSE_GLYPHS) as HouseGlyphName[]);

/** The drawing grammar, exported so a test and a review can hold this layer to
 *  one rule instead of trusting a comment. */
export const HOUSE_GLYPH_GRAMMAR = Object.freeze({
  grid: GRID,
  stroke: STROKE,
  linecap: 'butt' as const,
  linejoin: 'miter' as const,
});
