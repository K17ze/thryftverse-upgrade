/**
 * HouseGlyphs — the nouns this product owns, drawn here instead of borrowed.
 *
 * Why these seven (2026-10-12). The application's glyph system is one family
 * (Ionicons, imported in two files) behind one semantic façade with 965 call
 * sites. That façade is a strength; the complaint it cannot answer is the
 * *look* of a borrowed family attached to nouns it has no idea about. Four
 * concrete defects were measured in the surfaces named — the notification feed,
 * the analytics area, the seller hub and the co-own market rows:
 *
 *   1. `price_drop` renders `trending` — IoTrendingUpOutline — an arrow going
 *      up, attached to an event that is by definition a price going down. The
 *      glyph contradicts the row it sits on.
 *   2. `offer` renders `IoPricetags` and `new_item` renders `IoPricetags`… no:
 *      `offer` is two price tags and `pricetag`/`tag` is one price tag. Two
 *      different actions, one visual idea, differing by a duplicate.
 *   3. `box` (an order) is `IoCube` — an isometric cube, the generic "object"
 *      glyph; `auction` is `IoHammer`, which is a claw hammer; `inventory`
 *      (a rack of pre-loved clothing) is `IoFileTrayStacked`, a pile of paper.
 *      Not one of these depicts the thing it labels.
 *   4. `verified` — the tier mark carried by a market whose provenance and
 *      documents have been checked, `aria-label`led as the tier in the hero,
 *      the market rows and the market header — renders `IoCheckmarkCircle`,
 *      the same glyph the façade gives `check`. The product's strongest trust
 *      claim looked like a validated form field.
 *
 * A census (`scripts/icon-surface-census.mjs`) is what kept this list short:
 * the most-requested glyphs in these surfaces are `forward`, `info`, `warning`,
 * `alert`, `lock`, `close` and `check`. Those are universal ideas and they stay
 * borrowed — drawing a house chevron or a house info-circle is how a system
 * becomes its own kind of generic. Only nouns that name something this product
 * actually has are drawn here.
 *
 * Each glyph below is drawn on the same 24 grid, with one stroke weight, butt
 * caps and real corners — the drafted look rather than the rounded generic one.
 *
 * Four rules, learned the hard way on 2026-10-13 by rendering this layer at the
 * sizes the app actually asks for (`web/scripts/oct12-mobile-noun-sizes.mjs`,
 * which reads the geometry out of the mobile copy of this file and draws it at
 * 12/14/16/20/24pt — `IconSize.micro` and `.xs` are where most of these nouns
 * are used). The first drawing of `auction`, `box`, `inventory` and `offer`
 * passed every review at 24px and fell apart at 12:
 *
 *   1. **Parts must touch.** At 12pt a 2-unit gap closes to the stroke width,
 *      and a three-part composition becomes three unrelated objects.
 *   2. **Detail thinner than the stroke is noise.** The gavel's head bands and
 *      the tag's eyelet were decoration at 24px and nothing at 12.
 *   3. **Tell parts apart by proportion, not decoration.** A narrow head over a
 *      wide base survives reduction; two equal bars do not.
 *   4. **Where the meaning can live in the silhouette, put it there.** A carton
 *      whose top edge peaks where its flaps meet needs no lid line.
 *
 * So: a gavel struck onto its block in one connected piece, a carton whose lid
 * is its outline, a price tag carrying a downward move big enough to survive
 * being inked out, a hanger drawn hook-to-bar, and an axis with two columns
 * wide enough to still be columns. `verified` is a single silhouette and was the
 * only noun that read at 12pt on the first pass, which is the argument for rule
 * 1 stated in one glyph.
 *
 * `trending` becomes direction-neutral on purpose: a jagged line with a marker
 * at the inspected end. Direction is the row's job — it prints a signed
 * percentage — and an arrow is the row's information duplicated as a guess.
 *
 * The names are unchanged, so every call site and the `AppIconName` type keep
 * working; only the drawing underneath those six names changes. Mobile parity
 * (`frontend/src/theme/iconTokens.ts`) is the port that follows this, not
 * something implied by it.
 */

import type { ReactElement } from 'react';

const GRID = 24;
const STROKE = 1.6;

/**
 * Optical compensation — the published weight rule for the drawn layer.
 *
 * A stroke is not a number of grid units; it is a line of a certain width on a
 * screen. 1.6 units on a 24 grid lays down 1.6px at 24px, and would lay down
 * 1.07px at 16px, and 16px and 18px are exactly the sizes this layer is used at —
 * a notification row and the seller hub rail. Measured against the marks those rows
 * draw beside them (scripts/oct12-icon-weight-capture.mjs +
 * oct12-icon-weight-measure.py, which read ink out of the rendered pixels): at 16px
 * the borrowed outlines carry ~1.5px of line and the drawn nouns ~1.07px; at 18px
 * 2.25px against 1.2px. The drawn nouns were the quieter marks in the two surfaces
 * they were made for.
 *
 * So the rule is stated against the rendered line, not the grid:
 *   • never lighter than 1.35px at any size the app asks for — a line thinner
 *     than that on a 1× display reads as a rendering artefact, which is the same
 *     reason hairline borders are banned elsewhere in this house;
 *   • never heavier than MAX_GRID_UNITS (2.1 units) on the grid, so a noun stays
 *     line art rather than a filled blob at 12px, and stays lighter than the
 *     2.4-unit detail weight (`DETAIL_STROKE`) the knockout and inked-state paths
 *     use — a hole cut by a line thinner than the line it cuts is not a hole.
 * The first of those is what `houseStrokeFor` returns from ~15.4px to just above
 * 20px: 16px, 18px and 20px each receive 1.35px of line. From just above 20px the
 * base stands: at 24px this file draws 1.6px. Below ~15.4px the two bounds cannot
 * both be honoured — the floor would need 2.7 units at 12px, above the 2.4-unit
 * detail weight the knockouts are built on — so the ceiling binds, and 12px
 * receives 1.05px, 14px 1.23px, 15px 1.31px. That is thinner than this file's own
 * stated minimum and thinner than the 1.25pt minimum the native token layer states
 * for glyphs. The native tree is in the same position at the same sizes; both are
 * printed by `.flagship/scripts/glyph-family-grammar.cjs`, and which line is
 * correct at 12px is a device question, not an arithmetic one.
 *
 * Two corrections to this note, both learned from the code rather than from it.
 * The ceiling and the detail weight were described here as 2.0 and 2.1 units since
 * this file first appears in git; the constants have always been 2.1 and 2.4, and
 * the native port copied the wrong numbers along with the right ones. And the
 * capture script named above (`scripts/oct12-icon-weight-capture.mjs`) and the
 * captures it wrote are no longer in the tree, so the measurement below is a
 * recorded result, not a repeatable one.
 *
 * That is the open half of this decision. The native layer
 * (`frontend/src/components/common/HouseGlyphs.tsx`) raised its base to 2.0 units
 * on the strength of the numbers above and its own test now asserts 2.0. This
 * layer has never been measured against the outlines it sits beside, so it stands
 * at 1.6 — 6.67% of nominal against the other side's 8.33% — and the two trees
 * draw the same noun with different line weights at every size above 16px. Read
 * the whole picture before changing it: the comparison lives in
 * `.flagship/scripts/house-glyph-grammar-parity.cjs`, which prints both grammars
 * and the line every size receives on each side.
 */
const MIN_RENDERED_PX = 1.35;
const MAX_GRID_UNITS = 2.1;
export const DETAIL_STROKE = 2.4;

export function houseStrokeFor(size: number): number {
  const needed = (MIN_RENDERED_PX * GRID) / size;
  return Math.round(Math.min(MAX_GRID_UNITS, Math.max(STROKE, needed)) * 100) / 100;
}

interface HouseGlyphProps {
  size?: number;
  className?: string;
  'aria-hidden'?: boolean | string;
  'aria-label'?: string;
  role?: string;
  focusable?: string;
}

interface Drawn {
  /** Stroked geometry for the resting state. */
  outline: ReactElement;
  /** Geometry for the selected/active state: primary masses filled, structure
   *  still stroked, so the two states are the same drawing at different
   *  weight rather than a different picture. */
  filled: ReactElement;
}

function frame(
  name: string,
  filled: boolean,
  children: ReactElement,
  props: HouseGlyphProps,
) {
  const size = props.size ?? 22;
  const stroke = houseStrokeFor(size);
  return (
    <svg
      viewBox={`0 0 ${GRID} ${GRID}`}
      width={size}
      height={size}
      className={props.className}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      data-house={name}
      aria-hidden={props['aria-label'] ? undefined : true}
      aria-label={props['aria-label']}
      role={props['aria-label'] ? 'img' : undefined}
      focusable="false"
    >
      {children}
    </svg>
  );
}

/* ---------------------------------------------------------------- auction */
/* A gavel and the block it strikes, drawn as one connected object.
 *
 * The first version (2026-10-12) drew three separate masses with 2–3 grid units
 * of white between them, and `scripts/oct12-mobile-noun-sizes.mjs` showed what
 * that costs at the sizes the app asks for: at 12–14pt those gaps close to the
 * stroke width and the eye gets a sign and an unrelated pill, not an auction.
 * So the parts touch now, and they are told apart by proportion — a narrow head
 * over a wide base — which survives reduction, instead of by decoration (the
 * bands on the head), which does not. */
const auction: Drawn = {
  outline: (
    <g>
      <rect x={5.5} y={3.5} width={9.5} height={4.5} rx={1} />
      <path d="M10.5 8v5.5" />
      <rect x={3} y={13.5} width={14} height={3.5} rx={1} />
    </g>
  ),
  filled: (
    <g>
      <rect x={5.5} y={3.5} width={9.5} height={4.5} rx={1} />
      <path d="M10.5 8v5.5" />
      <rect x={3} y={13.5} width={14} height={3.5} rx={1} />
    </g>
  ),
};

/* -------------------------------------------------------------------- box */
/* A carton: a body, an overhanging lid, and the tape running down from it.
 *
 * A rectangle with a line across it and a stub below reads as a card with a
 * header bar — that is what the size sheet showed at 14pt, and inked it was a
 * plain rounded square, the exact generic look this layer exists to remove. The
 * first replacement peaked the top edge, which that same sheet showed reads as a
 * *house*. A carton is told from a house by a flat overhanging lid, so the
 * meaning now lives in the silhouette rather than in detail. */
const box: Drawn = {
  outline: (
    <g>
      <path d="M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" />
      <path d="M3.5 9 6 5.5h12L20.5 9" fill="none" />
      <path d="M12 5.5v4" />
    </g>
  ),
  filled: (
    <g>
      <path d="M3.5 9h17v9.5a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1z" />
      <path d="M3.5 9 6 5.5h12L20.5 9" fill="none" />
      <path d="M12 5.5v4" fill="none" />
    </g>
  ),
};

/* ------------------------------------------------------------------ offer */
/* A price tag carrying a downward move — distinct from the plain tag the family
 * draws for an item that is merely new.
 *
 * The eyelet is gone. It was 1.3 grid units across, and at 12pt this layer is
 * forced up to the 2.1-unit ceiling by the 1.35px floor, so the eyelet filled
 * rather than read and the tag became a black lozenge. What distinguishes this
 * noun from a tag is the move, so the tag got larger and the move got larger, and
 * the inked state prints the move as a hole in the mass. */
const offer: Drawn = {
  outline: (
    <g>
      <path d="M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" />
      <path d="M11.6 9.4 15 14.2 18.4 9.4" fill="none" />
    </g>
  ),
  filled: (
    <g>
      <path d="M8.4 5.5h11.1a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H8.4L3 12z" />
      <path d="M11.6 9.4 15 14.2 18.4 9.4" fill="none" strokeWidth={DETAIL_STROKE} stroke="var(--background)" />
    </g>
  ),
};

/* --------------------------------------------------------------- trending */
/* Direction-neutral: a line that has been recorded, with a marker at the point
   being read. The percentage in the row carries the direction. */
const trending: Drawn = {
  outline: (
    <g>
      <path d="M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4" />
      <circle cx={19.6} cy={11.5} r={1.9} fill="currentColor" stroke="none" />
    </g>
  ),
  filled: (
    <g>
      <path d="M2.8 15.4 7.4 10.2 11.2 13.1 15.8 7.4 18.6 10.4" strokeWidth={DETAIL_STROKE} />
      <circle cx={19.6} cy={11.5} r={2.1} fill="currentColor" stroke="none" />
    </g>
  ),
};

/* -------------------------------------------------------------- analytics */
/* The house chart language at icon size: an axis and the columns it measures.
   A framed trio of bars (the borrowed glyph) is a picture of "statistics". */
const analytics: Drawn = {
  outline: (
    <g>
      <path d="M3.6 3.6V20.6H21" />
      <rect x={7} y={13.4} width={4} height={7.2} />
      <rect x={13.2} y={8} width={4} height={12.6} />
    </g>
  ),
  filled: (
    <g>
      <path d="M3.6 3.6V20.6H21" fill="none" />
      <rect x={7} y={13.4} width={4} height={7.2} />
      <rect x={13.2} y={8} width={4} height={12.6} />
    </g>
  ),
};

/* -------------------------------------------------------------- inventory */
/* A hanger, hook to bar. A seller's inventory here is clothing on hangers, not
 * a stack of documents.
 *
 * The rail is gone. A long line above a triangle reads as a beam and a weight
 * at any size, and the hook was a separate arc that closed into a dot at 12pt.
 * One connected drawing: the hook curves into the apex, the apex shoulders down
 * to the bar. */
const inventory: Drawn = {
  outline: (
    <g>
      <path d="M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2" fill="none" />
      <path d="M12 8.3 4.6 14.8h14.8z" />
    </g>
  ),
  filled: (
    <g>
      <path d="M12 4.6a1.7 1.7 0 0 1 1.7 1.7c0 1.1-.8 1.6-1.7 2" fill="none" />
      <path d="M12 8.3 4.6 14.8h14.8z" />
    </g>
  ),
};

/* --------------------------------------------------------------- verified */
/* The trust mark a market carries when its provenance and documents have been
   checked, and the tier name is what the row announces. The borrowed family
   drew this as IoCheckmarkCircle — the same glyph the façade gives to `check`,
   so "this asset is verified to this tier" was indistinguishable from "this
   field validated". A seal is an emblem; a circle with a tick in it is a form
   state. The hexagon is legible at 14px, where a scalloped seal would not be. */
const verified: Drawn = {
  outline: (
    <g>
      <path d="M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" />
      <path d="m8.4 11.3 2.7 2.8 4.5-5.5" fill="none" />
    </g>
  ),
  filled: (
    <g>
      <path d="M12 2.6 19.4 6.9v9.4L12 20.6l-7.4-4.3V6.9z" />
      {/* A knockout is a hole cut in the inked mass, so it carries the detail weight, not the inherited
       *  base weight: this file says so for `offer`, the native drawing of this same noun does, and a hole
       *  cut by a line thinner than the line it cuts is not a hole. */}
      <path d="m8.4 11.3 2.7 2.8 4.5-5.5" fill="none" stroke="var(--background)" strokeWidth={DETAIL_STROKE} />
    </g>
  ),
};

export interface HouseGlyphPair {
  outline: (props: HouseGlyphProps) => ReactElement;
  filled: (props: HouseGlyphProps) => ReactElement;
}

function pair(name: string, drawn: Drawn): HouseGlyphPair {
  return {
    outline: (props) => frame(name, false, drawn.outline, props),
    filled: (props) => frame(name, true, drawn.filled, props),
  };
}

/** The drawn nouns — this file is the original of the layer, and the count of them is what
 *  `frontend/scripts/check-house-glyph-parity.mjs` compares any comment here against. Keyed by the existing
 *  semantic names so no call site changes; anything not listed keeps borrowing the shared family. The native
 *  port (`frontend/src/components/common/HouseGlyphs.tsx`) draws marks this tree has no surface for, named in
 *  its own header; every noun both trees draw is the same drawing here and there — same paths, same boxes,
 *  same radii, same knockout weight — which is what that gate asserts. */
export const HOUSE_GLYPHS = {
  auction: pair('auction', auction),
  box: pair('box', box),
  offer: pair('offer', offer),
  trending: pair('trending', trending),
  analytics: pair('analytics', analytics),
  verified: pair('verified', verified),
  inventory: pair('inventory', inventory),
} satisfies Record<string, HouseGlyphPair>;

export type HouseGlyphName = keyof typeof HOUSE_GLYPHS;
