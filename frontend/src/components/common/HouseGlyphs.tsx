/**
 * HouseGlyphs — the nouns this product owns, drawn here instead of borrowed.
 *
 * The port of `web/src/components/ui/HouseGlyphs.tsx`: the same 24×24 grid, and the same path data for
 * every noun both trees draw. It is not the same *set* of nouns, and this header used to claim that it
 * was. This side draws marks the web layer does not — `case`, `deposit`, `dispatch`, `protection`,
 * `trade` and `withdraw` — because they name product states this app has and the web tree has no surface
 * for. A noun that exists on one side only is a decision the other side cannot see unless the side that
 * has it writes it down, so it is written down here: `frontend/scripts/check-house-glyph-parity.mjs`
 * fails when a one-sided noun is not named in the file that draws it.
 * The line weight is not the same either: this side draws on a 2.0-unit base and the web layer still
 * draws on 1.6. That divergence is described under "On stroke" below and held by
 * `houseNounGlyphs.test.tsx` and by that gate, because two platforms drawing the same object two
 * different ways is its own kind of generic — and a difference nobody wrote down is a difference someone
 * will "fix" by accident.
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
 * Task I5 drew the trust mark. `shieldCheck` is a semantic name that means a shield and
 * resolves to `checkmark-circle` (`theme/iconTokens.ts:348`) — the identical picture
 * `check` prints when a form field validates. 30 audited call sites across 20 files ask
 * for "protected" and receive "field completed"; `protection` gives the covered-purchase
 * state its own emblem, and the state those rows carried by picking a different glyph is
 * now carried by `variant`/`focused`. Its silhouette was chosen from a size sheet at
 * 12/14/16/20/24 px rather than from taste; the rejected first attempt is recorded under
 * the drawing itself.
 *
 * The universal ideas stay borrowed. `forward`, `info`, `warning`, `close`,
 * `lock`, `check` are drawn by every app in the world and drawn well by this
 * family; inventing house versions of them would make the system generic in a
 * new way. Only nouns that name something this product actually has are drawn
 * here. The census that kept the original list to seven is in
 * `web/scripts/icon-surface-census.mjs`; the audit that added the three
 * verbs is `.flagship/icon-milestone/task-I4-report.md`.
 *
 * On stroke. This layer draws at 2.0 units on the 24 grid — 8.33% of nominal, the
 * ratio `oct12-icon-weight-measure.py` measured the reference icon set as holding
 * at every size. It is not the app's retired absolute "standard" weight (1.75pt,
 * removed 2026-11-13), and it is not the web house layer, which still draws at
 * 1.6 (6.67%). The two trees share the nouns, the grid, the geometry and the
 * caps; they do not share the line weight, and at 20pt and 24pt — the sizes the
 * app actually asks these nouns for — the line this side lays down is 1.67px and
 * 2.00px against 1.35px and 1.60px on web.
 *
 * Below 16px this layer draws thinner than its own floor says it should, and the
 * two bounds cannot both be honoured there. Holding the 1.35px floor at 12pt needs
 * 2.7 grid units, which is above the 2.4-unit detail weight the knockout marks are
 * built on; holding the detail lighter than the base needs the floor to give. The
 * ceiling gives, so 12pt receives 1.05px, 14pt 1.23px and 15px 1.31px — under
 * 1.35px for this layer, and under the 1.25pt minimum `theme/iconTokens.ts` states
 * for glyphs. The floor only begins binding at ~15.4px: at 16px it asks for 2.025
 * units, which the ceiling still permits, so from there upward the two bounds stop
 * contradicting each other and the base stands above that.
 *
 * This is a live condition, not a theoretical one: twenty call sites ask these
 * nouns at 12pt and 14pt, and they are trust marks — `verified` and `protection`
 * on order rows, live-stream chrome, co-own cards, product-detail seller rows,
 * checkout — plus `case` and `analytics`. Whether 1.05px reads correctly at 12pt,
 * or whether the ceiling should give way to the floor and lift the detail weight
 * with it, is a device question and is recorded as one.
 * `.flagship/scripts/glyph-family-grammar.cjs` prints the arithmetic and lists the
 * call sites.
 *
 * Why 2.0 replaced 1.6. The instrument measured the ink the web surfaces receive
 * against the ink of the borrowed outlines drawn beside them (~1.5px at 16px,
 * ~2.25px at 18px); a 1.6-unit base delivered 1.07px and 1.2px there, so every
 * house noun was the quieter mark in its own row. The base was raised to hold the
 * borrowed weight rather than sit under it. That measurement is not repeatable
 * from this tree: the script survives, its captures and its capture script do not.
 * The reason is recorded here and asserted in `houseNounGlyphs.test.tsx`, which is
 * the honest form of "measured once", and it is why the number may not be changed
 * from a comment.
 *
 * Open decision, deliberately left open. The web layer has never been measured
 * against the outlines it sits beside at 14–18px, and a one-line change in that
 * file would bring the two trees to one weight. The choice belongs to whoever can
 * look at both surfaces, not to an audit. The comparison lives in
 * `.flagship/scripts/house-glyph-grammar-parity.cjs`, which prints both grammars
 * and the line every `IconSize` rung receives on each side.
 *
 * `AppGlyph.tsx` (41 curated coolicons paths, MIT, © Kryston Schwarze) stays what
 * it is: a licensed library for generic ideas. Measured 2026-11-13 it is reached by
 * one product component, `SettingsRow.tsx`, through 20 row call sites in four
 * files. This layer is the other thing — drawings for nouns that only exist here,
 * reached by 55 resolvable call sites. The two are not one grammar: that family
 * draws round caps and round joins and takes its weight from the token function;
 * this one draws butt caps and miter joins and resolves its own weight privately.
 * Both are defensible on their own. The settings region is where they meet, row
 * next to row, and that is recorded in the wave-29 audit rather than fixed from a
 * comment. The grammar above belongs to this layer alone.
 */
import React from 'react';
import { Svg, G, Path, Rect, Circle } from 'react-native-svg';
import type { StyleProp, ViewStyle } from 'react-native';

const GRID = 24;
/** One line weight for the whole layer, on the 24 grid. It is the base, not the
 *  drawn result: `houseStrokeFor` raises it where a size would otherwise print
 *  under 1.35px — which it cannot do at 15px and below, where the ceiling binds
 *  first (the header note carries the arithmetic). Why it is 2.0 and not 1.6, and
 *  not the app's retired 1.75pt "standard", is in the header note above;
 *  `houseNounGlyphs.test.tsx` asserts this number, and
 *  `.flagship/scripts/house-glyph-grammar-parity.cjs` compares it against the web
 *  layer's. */
const STROKE = 2.0;
/* A detail that cuts a hole in an inked mass, or carries a line through a filled
 * figure, must be heavier than the base line at every size the base is allowed
 * to reach — which is why it sits above MAX_GRID_UNITS, not above STROKE. */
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
 * The eyelet is gone: 1.3 grid units against the 2.1-unit line this layer is
 * forced to draw at 12pt fills solid and the tag became a black lozenge. What
 * separates this noun from a tag is the move, so the tag and the move both got
 * larger, and the active state prints the move as a hole in the mass. */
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

/* ------------------------------------------------------------ protection */
/* The mark the trust surfaces render when a purchase is covered: the buyer
 * protection strip, the checkout trust cluster, the co-own recourse panel, a
 * return case, an inspection banner, a reserve on an auction.
 *
 * What this replaces is a collision, not a style preference. The semantic name
 * `shieldCheck` resolves to `checkmark-circle` (theme/iconTokens.ts:348), which is the
 * same picture `check` prints when a form field validates — 30 audited call sites
 * across 20 files ask for "protected" and receive "field completed", and Design.md:978
 * asks this surface for a trust emblem with a hairline accent, which a generic circle
 * cannot carry. The noun is drawn here because the product names the thing: a protected
 * purchase is a state this app has, in the same class as `verified` and `inventory`.
 *
 * The silhouette was drawn against the size sheet, not against taste. The first attempt
 * put the apex at the top (a crest with shouldered sides); at 12pt and 14pt it read as a
 * map pin, which is the same failure the hanger and the gavel hit. Flat top, straight
 * sides, pointed base holds as a shield at every size IconSize resolves to — checked at
 * 12/14/16/20/24 px under `houseStrokeFor`, and unmistakably separate from `verified`'s
 * hexagon-and-check at all five. Straight segments and miter joins only, so the mark is
 * the same drawing on both platforms and carries no arc to reinterpret. */
const protection: Drawn = {
  outline: [
    <Path key="shield" d="M4.8 4.2H19.2v7.2L12 20.6 4.8 11.4z" />,
  ],
  filled: [
    /* The same outline, inked: the emblem state of one mark rather than a second
     * drawing. State in the trust rows is carried by `variant`/`focused`, not by
     * reaching for a different glyph family. */
    <Path key="shield" d="M4.8 4.2H19.2v7.2L12 20.6 4.8 11.4z" />,
  ],
};

/* ---------------------------------------------------------------- dispatch */
/* A parcel that has left. The order rows use this for dispatched, in transit and
 * out for delivery, and for a parcel that arrived damaged.
 *
 * The reference evidence is blunt about this: Depop ships 2,876 drawables and one
 * shipping mark (`ic_shipping_notification`); the journey stages are told apart by
 * their copy and colour, not by a new picture. Our notification rows used a car, an
 * aeroplane and a bicycle for the three stages of one parcel, which reads as three
 * different delivery services rather than one order moving.
 *
 * The arrow leaves through the box rather than standing beside it. Drawn at 12pt
 * under `houseStrokeFor` a two-unit gap between a box and a separate shaft closes to
 * about a pixel and the pair reads as one unclear blob — the same lesson the
 * `analytics` note records for three columns becoming one mass — so the two figures
 * are joined into one object and the knocked-out arrow carries the reading. */
const dispatch: Drawn = {
  outline: [
    <Rect key="parcel" x={4.2} y={7.2} width={9} height={9} />,
    <Path key="route" d="M8.4 11.7H20.6" fill="none" />,
    <Path key="head" d="M17.6 8.7 20.6 11.7 17.6 14.7" fill="none" />,
  ],
  filled: [
    <Rect key="parcel" x={4.2} y={7.2} width={9} height={9} />,
    /* The route and its head are drawn in the knockout: over an inked parcel a line
     * in the parcel's own ink disappears, and the mark that says "leaving" is the
     * part that must survive. */
    <Path key="route" d="M8.4 11.7H20.6" fill="none" stroke={KNOCKOUT} strokeWidth={DETAIL_STROKE} />,
    <Path key="head" d="M17.6 8.7 20.6 11.7 17.6 14.7" fill="none" stroke={KNOCKOUT} strokeWidth={DETAIL_STROKE} />,
  ],
};

/* ------------------------------------------------------------------- case */
/* A case file: opened, in review, resolved. A support case, a dispute, an
 * inspection request. The noun the row is about, not a life-ring standing in for
 * "someone needs help".
 *
 * Named `caseFile` because `case` is a keyword here; the registry key stays `case`,
 * which is the name call sites ask for. The handle is stroked in the base ink in
 * both states — it sits outside the body, so it is not a mark carried on an inked
 * mass and must not be knocked out. */
const caseFile: Drawn = {
  outline: [
    <Rect key="body" x={4.2} y={8.4} width={15.6} height={11} rx={1} />,
    <Path key="handle" d="M9.4 8.4V6.2h5.2v2.2" fill="none" />,
  ],
  filled: [
    <Rect key="body" x={4.2} y={8.4} width={15.6} height={11} rx={1} />,
    <Path key="handle" d="M9.4 8.4V6.2h5.2v2.2" fill="none" />,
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
 * The same weight rule as `web/src/components/ui/HouseGlyphs.tsx` in shape and not
 * in outcome: the same floor, the same ceiling, a different base. A stroke is a
 * line of a width on a screen, not a number of grid units, so the rule is written
 * against the rendered line:
 *   • never lighter than 1.35px at any size the app asks for. This is the bound
 *     meant to hold there, and it holds only in the band 15.4px to 16px: below
 *     ~15.4px the ceiling binds first, so 12px draws 1.05px, 14px 1.23px and 15px
 *     1.31px on both trees — under this floor, and under the 1.25pt minimum
 *     `theme/iconTokens.ts` states for glyphs. Honouring the floor at 12px would
 *     need 2.7 units, which breaks the next bullet, so one of the two has to give
 *     and today the ceiling does;
 *   • never heavier than MAX_GRID_UNITS (2.1) on the grid, so a noun stays line
 *     art rather than a filled blob at 12px, and stays lighter than the 2.4-unit
 *     detail weight the knockout paths use — a hole cut by a line thinner than the
 *     line it cuts is not a hole;
 *   • between those, the base stands. At 2.0 units it binds from just above 16px
 *     upward: 20pt draws 1.67px and 24pt draws 2.00px. The web file's 1.6 base
 *     binds only from just above 20px upward and draws 1.35px and 1.60px there.
 *
 * The band this leaves is worth naming: with a 2.0 base the ceiling is 0.1 units
 * away, where the web layer leaves 0.5. This ladder is one step, not three, and a
 * change to any of the three numbers has to be read against the other two.
 *
 * Units, stated once, because two files have been unclear about them: GRID, STROKE,
 * DETAIL_STROKE, MIN_RENDERED_PX and MAX_GRID_UNITS are all in the same units as
 * the `size` prop — React Native logical points, which is the dp an Android vector
 * drawable is authored in. MIN_RENDERED_PX is a line width in points, not device
 * pixels: the name predates this note and the parity gate reads it by name, so the
 * name stands and the meaning is written here.
 *
 * What the references stroke with, measured 2026-11-15 out of their own compiled
 * vector drawables — `.flagship/scripts/reference-vector-weights.mjs`: 7 294 vector
 * drawables across eight apps, 7 236 of them declaring a width in dp, 156 status nouns
 * read from their resource names. Where a stroke weight is readable at all — 1 042
 * drawables, 8 092 path elements — and ignoring the clusters at 0.02%–0.19% of grid,
 * weights too thin to read as a line at any size whatever produced them, the common
 * weight is 8.33% of the glyph's own grid: 2.0 units on 24, the weight this ladder's
 * base carries, recurring 155 times, and the most common weight among status nouns
 * specifically (4 of the 23 there that carry one). The other 133 status nouns carry no
 * readable stroke, and for 129 of them the paint itself sits in a value form this
 * reader does not decode — what was measured is "no line this instrument can see", not
 * "a solid shape". Whether the references draw trust marks filled or outlined is not
 * answered by this sweep and is not claimed here. Only the stroked ones are evidence
 * about weight; and this ladder governs every variant this file draws, filled included,
 * because `frame()` carries a stroke even when the shape is filled.
 *
 * The sizes they author those marks at: 21–24dp 77, above 24dp 38, 16dp 25,
 * 18–20dp 7, 12dp 4, 14dp 1, under 12dp 4. A trust mark is not drawn small. Set
 * against this ladder, 16pt is where the guessing stops: at 16pt floor and ceiling
 * meet, the layer draws 2.03 units — 8.45% of the box, the line the references draw
 * at every size — and the three glyph families in this product agree to 0.02pt.
 * Below 16pt the ceiling caps the relative weight *under* the reference weight while
 * the drawn line falls under this file's own floor. That is why MAX_GRID_UNITS was
 * not raised: a larger ceiling buys a heavier small glyph and still never reaches the
 * reference weight at the sizes the references use these marks at. The size is the
 * defect, so the size is what gets fixed — see HOUSE_STATUS_NOUNS below and
 * ICON_STATUS_MIN_SIZE in `theme/iconTokens.ts`.
 */
const MIN_RENDERED_PX = 1.35;
const MAX_GRID_UNITS = 2.1;

/**
 * The nouns whose whole job is a status claim about an object or a person — the
 * trust marks. The rest of the registry pictures a thing (a case, a lot, a ladder);
 * these two are read as "this is covered" and "this is genuine", which is why they
 * carry a size rule the others do not: a claim the user cannot read is not a claim,
 * and the references author exactly these nouns at 16dp and above.
 */
export const HOUSE_STATUS_NOUNS: readonly HouseGlyphName[] = Object.freeze([
  'verified',
  'protection',
] as const satisfies readonly HouseGlyphName[]);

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

/* ------------------------------------------------------------ navigation
 * The nouns the primary chrome and the notification surfaces ask for,
 * drawn in the same grammar as the commerce nouns above: one line weight from
 * `houseStrokeFor`, butt caps, miter joins, and a filled state that is the same
 * drawing inked heavier — mass filled, structure still stroked, interior detail
 * cut as knockout — never a second picture.
 *
 * Parity disclosure: `home`, `explore`, `message`, `bell`, `follower`, `heart`
 * and `megaphone` are drawn on the native side only. The mobile primary chrome
 * and notification surfaces are where these nouns are asked for today; the web
 * tree does not request them yet. If web ever draws one of these nouns, this
 * file's geometry is the origin it must match, under the same grammar rule the
 * commerce nouns above are held to. */

/* -------------------------------------------------------------------- home */
/* A house, told by roof pitch over walls and a door — not by a chimney or a
 * window, which close to stroke width at tab size. The filled state inks the
 * whole mass and cuts the door as a hole. */
const home: Drawn = {
  outline: [
    <Path key="roof" d="M3.5 11.5 12 4.5l8.5 7" fill="none" />,
    <Path key="body" d="M5.5 10.2V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8.8" fill="none" />,
    <Rect key="door" x={10} y={14.5} width={4} height={5.5} fill="none" />,
  ],
  filled: [
    <Path key="roof" d="M3.5 11.5 12 4.5l8.5 7" />,
    <Path key="body" d="M5.5 10.2V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8.8" />,
    <Rect key="door" x={10} y={14.5} width={4} height={5.5} fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

/* ----------------------------------------------------------------- explore */
/* A compass dial with a turned needle. Discovery reads as direction, not as a
 * search bar; the needle is the only mass, so the filled state inks the dial
 * and cuts the needle as a knockout line. */
const explore: Drawn = {
  outline: [
    <Circle key="dial" cx={12} cy={12} r={8.5} fill="none" />,
    <Path key="needle" d="M15.6 8.4l-2.3 5-5 2.3 2.3-5z" />,
  ],
  filled: [
    <Circle key="dial" cx={12} cy={12} r={8.5} />,
    <Path key="needle" d="M15.6 8.4l-2.3 5-5 2.3 2.3-5z" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

/* ---------------------------------------------------------------- message */
/* A squared bubble with a tail at the leading corner and three dots cut as
 * holes in the filled state — the dots are the reason the mass is not just a
 * card. Angular on purpose: round bubbles at 20pt read as speech, square ones
 * read as conversation. */
const message: Drawn = {
  outline: [
    <Path key="bubble" d="M4.5 5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9.6L6 19.4V16H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
    <Circle key="dot1" cx={8.6} cy={10.5} r={1.05} fill={MARKER} stroke="none" />,
    <Circle key="dot2" cx={12} cy={10.5} r={1.05} fill={MARKER} stroke="none" />,
    <Circle key="dot3" cx={15.4} cy={10.5} r={1.05} fill={MARKER} stroke="none" />,
  ],
  filled: [
    <Path key="bubble" d="M4.5 5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9.6L6 19.4V16H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />,
    <Circle key="dot1" cx={8.6} cy={10.5} r={1.05} fill={KNOCKOUT} stroke="none" />,
    <Circle key="dot2" cx={12} cy={10.5} r={1.05} fill={KNOCKOUT} stroke="none" />,
    <Circle key="dot3" cx={15.4} cy={10.5} r={1.05} fill={KNOCKOUT} stroke="none" />,
  ],
};

/* -------------------------------------------------------------------- bell */
/* A bell: dome over a flared brim, clapper below the rim. The clapper stays
 * stroked in both states — it is structure, not mass. */
const bell: Drawn = {
  outline: [
    <Path key="dome" d="M12 4.5A5.5 5.5 0 0 0 6.5 10v3.6L5 16.2h14l-1.5-2.6V10A5.5 5.5 0 0 0 12 4.5z" />,
    <Path key="clapper" d="M10 18.6a2 2 0 0 0 4 0" fill="none" />,
  ],
  filled: [
    <Path key="dome" d="M12 4.5A5.5 5.5 0 0 0 6.5 10v3.6L5 16.2h14l-1.5-2.6V10A5.5 5.5 0 0 0 12 4.5z" />,
    <Path key="clapper" d="M10 18.6a2 2 0 0 0 4 0" fill="none" />,
  ],
};

/* --------------------------------------------------------------- follower */
/* A person with a plus at the trailing shoulder — the addition is the noun,
 * so the plus survives the filled state as a stroked mark beside the mass,
 * never cut into it. */
const follower: Drawn = {
  outline: [
    <Circle key="head" cx={10} cy={8.5} r={3.5} fill="none" />,
    <Path key="body" d="M4.5 19.5a5.5 5.5 0 0 1 11 0" fill="none" />,
    <Path key="plus" d="M18 6.5v6M15 9.5h6" fill="none" />,
  ],
  filled: [
    <Circle key="head" cx={10} cy={8.5} r={3.5} />,
    <Path key="body" d="M4.5 19.5a5.5 5.5 0 0 1 11 0" />,
    <Path key="plus" d="M18 6.5v6M15 9.5h6" fill="none" />,
  ],
};

/* ------------------------------------------------------------------ heart */
/* The like noun. Two lobes and a point, one continuous path — the filled
 * state is the same path inked, with no interior detail: a heart with a hole
 * in it reads as a broken heart, which is not what the wishlist means. */
const heart: Drawn = {
  outline: [
    <Path key="heart" d="M12 19.6 4.9 12.4a4.55 4.55 0 0 1 6.44-6.44l.66.66.66-.66a4.55 4.55 0 0 1 6.44 6.44z" />,
  ],
  filled: [
    <Path key="heart" d="M12 19.6 4.9 12.4a4.55 4.55 0 0 1 6.44-6.44l.66.66.66-.66a4.55 4.55 0 0 1 6.44 6.44z" />,
  ],
};

/* --------------------------------------------------------------- megaphone */
/* A horn with a handle below — announcements. The handle stays stroked in the
 * filled state so the mass reads as a horn and not a flag. */
const megaphone: Drawn = {
  outline: [
    <Path key="horn" d="M18.5 4.5v15L11 15.2H6.5a1.5 1.5 0 0 1-1.5-1.5v-3.4A1.5 1.5 0 0 1 6.5 8.8H11z" />,
    <Path key="handle" d="M8.5 15.2v3.3a1.6 1.6 0 0 0 3.2 0v-2.6" fill="none" />,
  ],
  filled: [
    <Path key="horn" d="M18.5 4.5v15L11 15.2H6.5a1.5 1.5 0 0 1-1.5-1.5v-3.4A1.5 1.5 0 0 1 6.5 8.8H11z" />,
    <Path key="handle" d="M8.5 15.2v3.3a1.6 1.6 0 0 0 3.2 0v-2.6" fill="none" />,
  ],
};

/* ------------------------------------------------------------ commerce chrome
 * The nouns the order, offer and save surfaces ask for, in the same grammar.
 * Parity disclosure: `send`, `search`, `bookmark`, `share`, `bag` and `card`
 * are drawn on the native side only; the web tree does not request them yet. */

/* -------------------------------------------------------------------- send */
/* A folded paper plane: one quadrilateral mass and the fold line that tells it
 * is folded. The fold survives the filled state as a knockout stroke, because
 * a folded plane with no fold is a dart. */
const send: Drawn = {
  outline: [
    <Path key="plane" d="M21 3 3 10.5l7 3 3 7z" />,
    <Path key="fold" d="M10 13.5 21 3" fill="none" />,
  ],
  filled: [
    <Path key="plane" d="M21 3 3 10.5l7 3 3 7z" />,
    <Path key="fold" d="M10 13.5 21 3" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

/* ------------------------------------------------------------------ search */
/* A dial-less magnifier: one lens and one handle. The handle is structure and
 * stays stroked in the filled state; inking the lens alone would read as a
 * dot, not a search. */
const search: Drawn = {
  outline: [
    <Circle key="lens" cx={10.5} cy={10.5} r={6.5} fill="none" />,
    <Path key="handle" d="M15.4 15.4 20 20" fill="none" />,
  ],
  filled: [
    <Circle key="lens" cx={10.5} cy={10.5} r={6.5} />,
    <Path key="handle" d="M15.4 15.4 20 20" fill="none" />,
  ],
};

/* ---------------------------------------------------------------- bookmark */
/* A ribbon with a notch cut at the bottom — the notch is what separates a
 * bookmark from a plain tag, so it is proportioned to stay open at 16pt. */
const bookmark: Drawn = {
  outline: [
    <Path key="ribbon" d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.2L6 21V4.5a1 1 0 0 1 1-1z" />,
  ],
  filled: [
    <Path key="ribbon" d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.2L6 21V4.5a1 1 0 0 1 1-1z" />,
  ],
};

/* ------------------------------------------------------------------- share */
/* Three nodes on two links — the Android share grammar, drawn as mass-and-
 * links. The nodes are the masses; the links stay stroked in both states so
 * the filled state never becomes three disconnected dots. */
const share: Drawn = {
  outline: [
    <Circle key="n1" cx={18} cy={5} r={2.5} fill="none" />,
    <Circle key="n2" cx={6} cy={12} r={2.5} fill="none" />,
    <Circle key="n3" cx={18} cy={19} r={2.5} fill="none" />,
    <Path key="l1" d="M8.2 10.8 15.8 6.2" fill="none" />,
    <Path key="l2" d="M8.2 13.2 15.8 17.8" fill="none" />,
  ],
  filled: [
    <Circle key="n1" cx={18} cy={5} r={2.5} />,
    <Circle key="n2" cx={6} cy={12} r={2.5} />,
    <Circle key="n3" cx={18} cy={19} r={2.5} />,
    <Path key="l1" d="M8.2 10.8 15.8 6.2" fill="none" />,
    <Path key="l2" d="M8.2 13.2 15.8 17.8" fill="none" />,
  ],
};

/* --------------------------------------------------------------------- bag */
/* A shopping bag: tapered body and an arched handle. The handle is structure
 * and stays stroked when the body inks. */
const bag: Drawn = {
  outline: [
    <Path key="body" d="M5.5 8h13l1 12.5H4.5z" />,
    <Path key="handle" d="M9 8V6.5a3 3 0 0 1 6 0V8" fill="none" />,
  ],
  filled: [
    <Path key="body" d="M5.5 8h13l1 12.5H4.5z" />,
    <Path key="handle" d="M9 8V6.5a3 3 0 0 1 6 0V8" fill="none" />,
  ],
};

/* -------------------------------------------------------------------- card */
/* A payment card: one rounded mass and the stripe that tells it is a card.
 * The stripe is cut as a knockout line in the filled state, never printed —
 * a printed stripe on a filled mass is invisible. */
const card: Drawn = {
  outline: [
    <Rect key="body" x={3} y={5.5} width={18} height={13} rx={1.5} fill="none" />,
    <Path key="stripe" d="M3 10h18" fill="none" />,
  ],
  filled: [
    <Rect key="body" x={3} y={5.5} width={18} height={13} rx={1.5} />,
    <Path key="stripe" d="M3 10h18" fill="none" strokeWidth={DETAIL_STROKE} stroke={KNOCKOUT} />,
  ],
};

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
  protection: pair('protection', protection),
  dispatch: pair('dispatch', dispatch),
  case: pair('case', caseFile),
  inventory: pair('inventory', inventory),
  trade: pair('trade', trade),
  deposit: pair('deposit', deposit),
  withdraw: pair('withdraw', withdraw),
  home: pair('home', home),
  explore: pair('explore', explore),
  message: pair('message', message),
  bell: pair('bell', bell),
  follower: pair('follower', follower),
  heart: pair('heart', heart),
  megaphone: pair('megaphone', megaphone),
  send: pair('send', send),
  search: pair('search', search),
  bookmark: pair('bookmark', bookmark),
  share: pair('share', share),
  bag: pair('bag', bag),
  card: pair('card', card),
} satisfies Record<HouseGlyphName, HouseGlyphPair>;

const DRAWN_NAMES = new Set<string>(Object.keys(HOUSE_GLYPHS));

export type HouseGlyphName =
  | 'auction'
  | 'box'
  | 'offer'
  | 'trending'
  | 'analytics'
  | 'verified'
  | 'protection'
  | 'dispatch'
  | 'case'
  | 'inventory'
  | 'trade'
  | 'deposit'
  | 'withdraw'
  | 'home'
  | 'explore'
  | 'message'
  | 'bell'
  | 'follower'
  | 'heart'
  | 'megaphone'
  | 'send'
  | 'search'
  | 'bookmark'
  | 'share'
  | 'bag'
  | 'card';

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
