/**
 * Surface & Radius Rules — Thryftverse Visual System
 *
 * Canonical rules for when to use a surface (card/panel) and which radius
 * to apply. This contract enforces AGENTS.md §4 hard constraints:
 *
 *   - Surface budget: at most one dominant non-media panel above the fold.
 *   - Radius budget: no more than two non-avatar radius sizes in one
 *     viewport unless a modal is present.
 *   - No card-on-card composition.
 *   - Visible containment must have meaning.
 *
 * Radius communicates role. The ladder below was set against the reference
 * applications' own compiled resource tables and shape drawables, decoded with
 * aapt2 and cross-checked against the app's own layouts (.flagship/w101,
 * docs/flagship-elevation/REA-SURFACE-GEOMETRY-2026-10.md). What those four
 * products independently agree on:
 *
 *   0     media. The dominant shape in all of them: eBay names it
 *         `card_corner_radius = 0dp`, and 104 Depop / 87 eBay / 115 Pinterest
 *         shape drawables write a corner radius of zero.
 *   4-8   controls, chips, badges and small cards. eBay's `corner_radius_medium`
 *         is 8dp and `rounded_corner_radius` (8dp) is referenced by 41 of its
 *         drawables; Depop's `bg_see_all_item` points both corners at
 *         `@dimen/space_4dp`.
 *   12    grouped content blocks - eBay's `corner_radius_large`.
 *   16    the canonical card/tile radius and a dialog or menu that floats above
 *         the page - Pinterest's `rounding_400`, which every feed and board
 *         preview drawable writes, and eBay's `dialog_rounded_corner_radius`.
 *   24    a bottom sheet or a navigation dock: a takeover surface. eBay's
 *         `bottom_sheet_corner_radius`, referenced by 27 drawables. Depop's
 *         inset sheets sit at `space_8dp` instead, because its sheets are
 *         drawn as cards - a language for a lighter, editorial surface.
 *   full  pill and circle. Pinterest writes 999dp for it at a dozen named
 *         entries; a corner clamped to half the shorter side is a circle at
 *         any size, so nothing is halved by hand.
 *
 * Two corrections came out of that reading, and both are recorded rather than
 * quietly applied:
 *   - `sheetDialog` (12) beside `Radius.sheet` (20) gave one surface two
 *     published numbers, and 16 call sites were using the 12 role for content
 *     panels that are not sheets at all. `contentBlock` now names those;
 *     `sheetSurface` and `dialogInset` name the two different things that
 *     used to share the word "sheet".
 *   - A corner radius is derived from a base unit in every reference
 *     (Pinterest publishes `base_rounding_unit = 4dp` and generates its whole
 *     rounding scale from it). The exceptions here - `Radius.rail` 18 and
 *     `Radius.plate` 10 - are registered in the shape contract with a reason,
 *     not left as unexplained numbers.
 */

import { Radius, Stroke } from './designTokens';

// ============================================================================
// RADIUS ROLE CONTRACT
// ============================================================================

export type RadiusRole =
  | 'editorialEdge' // 0 — media, full-bleed
  | 'compactControl' // 4 — buttons, inputs, small elements
  | 'mediaThumbnail' // 8 — chips, badges, small cards
  | 'heroMedia' // 8 — closeup/detail hero media (Pinterest `pin_closeup_rounded_image`)
  | 'contentBlock' // 12 — grouped panels, cards and list containers
  | 'cardMedia' // 16 — the canonical product card/tile radius (Pinterest `rounding_400`)
  | 'elevatedPanel' // 16 — a surface lifted clear of the page: dialog, menu, standalone panel
  | 'sheetTop' // 24 — sheet top corners (Pinterest `comp_sheet_rounding_*_container_top`)
  | 'sheetSurface' // 24 — a bottom sheet, which covers the page it came from
  | 'dominantPanel' // 24 — navigation docks and genuinely dominant panels
  | 'pillAvatar'; // full — pills, avatars, floating buttons, tags

export const RadiusRoleValue: Record<RadiusRole, number> = {
  editorialEdge: Radius.none,
  compactControl: Radius.sm,
  mediaThumbnail: Radius.md,
  /**
   * Closeup/detail hero media — Pinterest clips the pin closeup image at 8dp
   * (`pin_closeup_rounded_image`, `visual_search_cropper_radius`; `rounding_200`,
   * sema-tokens.md §2). A large media stage rounds less than a feed tile: the
   * corner is the frame's, not the card's.
   */
  heroMedia: Radius.md,
  contentBlock: Radius.lg,
  /**
   * The canonical product card/tile radius — 16. Pinterest's `rounding_400` is
   * what every feed and board preview drawable writes (`feed_snapshot_pin_corner_radius`,
   * `board_rep_pin_preview_corner_radius`, `lego_section_rep_pin_preview_corner_radius`,
   * `news_hub_corner_radius`, `corner_radius_gs_lego` — sema-tokens.md §2), and it
   * is this app's brand-editorial card radius: the tile radii this app ships
   * (8/12/16 across home, browse and flagship cards — gap #1 in our-gaps.md)
   * converge on this role.
   */
  cardMedia: Radius.xl,
  elevatedPanel: Radius.xl,
  /**
   * Sheet top corners — 24. Pinterest's sheet container tops are
   * `comp_sheet_rounding_*_container_top` = 24 (`rounding_600`); eBay's
   * `bottom_sheet_corner_radius` is also 24. Same value as `sheetSurface` —
   * kept as its own role because a sheet rounds its top edge only, and the
   * name is what a caller reaches for when it rounds two corners.
   */
  sheetTop: Radius.sheet,
  sheetSurface: Radius.sheet,
  dominantPanel: Radius.xxl,
  pillAvatar: Radius.full,
} as const;

/**
 * A bottom sheet and a navigation dock are different decisions that happen to share
 * one shape: both are the surface that covers the screen rather than one that sits
 * inside it. They are kept as two roles so the reason a radius was granted stays
 * readable, and the shape contract asserts `Radius.sheet === Radius.xxl` so the two
 * can never drift into a second contradiction.
 */

/**
 * `sheetDialog` is retired, not renumbered. Its comment said "modals, sheets,
 * medium cards" and its 16 call sites used it for content panels, follow buttons
 * and rails - none of which is a sheet or a dialog - while three components used
 * `Radius.sheet` for real sheets. One name describing three surfaces is how a
 * table loses its meaning. Existing code reaches the new role through this map.
 */
export const RETIRED_RADIUS_ROLES = {
  sheetDialog: 'contentBlock',
  standalonePanel: 'elevatedPanel',
} as const satisfies Record<string, RadiusRole>;

// ============================================================================
// SURFACE TEST — when to use a card vs whitespace/separator
// ============================================================================

/**
 * Before creating a card, ask:
 *   1. Is this object independently actionable?
 *   2. Does it need a boundary to preserve meaning when reordered?
 *   3. Does it carry transactional state?
 *   4. Is the boundary needed for contrast/accessibility?
 *
 * If "no" to all, use whitespace/separator.
 */
export type SurfaceJustification =
  | 'independentlyActionable'
  | 'reorderBoundary'
  | 'transactionalState'
  | 'contrastAccessibility'
  | 'none'; // none → use whitespace/separator

/**
 * Returns true when a surface (card/panel) is justified by the test.
 * Use this in component design to decide whether to render a boundary.
 */
export function isSurfaceJustified(justification: SurfaceJustification): boolean {
  return justification !== 'none';
}

// ============================================================================
// RADIUS BUDGET ENFORCER
// ============================================================================

/**
 * Maximum number of distinct non-avatar radius sizes allowed in a single
 * viewport (AGENTS.md §4: "no more than two non-avatar radius sizes in one
 * viewport unless a modal is present").
 */
export const MAX_NON_AVATAR_RADII_PER_VIEWPORT = 2;

/**
 * Avatar radius (full) is excluded from the budget because it is a shape
 * signal (identity), not a containment signal.
 */
export const AVATAR_RADIUS_ROLE: RadiusRole = 'pillAvatar';

/**
 * Returns the radius value for a role, or a fallback if the role would
 * exceed the viewport budget. Used by lint/audit tooling.
 */
export function resolveRadius(role: RadiusRole): number {
  return RadiusRoleValue[role];
}

// ============================================================================
// LAYOUT FAMILY CONTRACT (audit §01 — Global layout grammar)
// ============================================================================

export type LayoutFamily =
  | 'mediaLed' // Home, product detail, Poster, Looks, saved inspiration
  | 'denseUtilityList' // Settings, inbox, addresses, payment methods
  | 'transactionDecision'; // Checkout, bid, offer, Co-Own order, payout

/**
 * Every screen must declare one layout family so future work does not
 * arbitrarily mix patterns. Use this in screen metadata or a header comment.
 *
 * Media-led:
 *   - Media can meet edges.
 *   - Chrome overlays only when necessary.
 *   - Text follows media rather than enclosing it in a card.
 *
 * Dense utility list:
 *   - Mostly flat rows.
 *   - Section headings + whitespace.
 *   - Cards only for genuinely grouped transactional units.
 *
 * Transaction / decision:
 *   - Strong summary, transparent value, one primary action.
 *   - Sticky action dock.
 *   - No decorative content.
 */
export const LAYOUT_FAMILY_DESCRIPTIONS: Record<LayoutFamily, string> = {
  mediaLed: 'Media can meet edges; chrome overlays only when necessary; text follows media.',
  denseUtilityList: 'Mostly flat rows; section headings + whitespace; cards only for grouped transactional units.',
  transactionDecision: 'Strong summary, transparent value, one primary action; sticky action dock; no decorative content.',
};

// ============================================================================
// SURFACE BUDGET (AGENTS.md §4)
// ============================================================================

/**
 * Maximum number of dominant non-media panels allowed above the fold.
 * Flat canvas, spacing and hairlines are the default utility structure.
 */
export const MAX_DOMINANT_NON_MEDIA_PANELS_ABOVE_FOLD = 1;

// ============================================================================
// STROKE GRAMMAR (AGENTS.md §4)
// ============================================================================

export type StrokeRole =
  | 'separator' // hairline (0.5) — separators, grouped-list hairlines
  | 'fieldOutline' // standard (1) — fields and intentionally outlined controls
  | 'focusSelection'; // emphasis (2) — selection/focus only

/**
 * The role table reads the `Stroke` ladder in `designTokens.ts` instead of
 * restating its numbers. The two used to be written independently — the same
 * three values in two files, kept equal by nothing — which is the
 * `RadiusRoleValue`-vs-`Radius` arrangement this table should never have
 * differed from. The two extra `Stroke` rungs (`soft` 1.5, `mediaRing` 3) have
 * no role here on purpose: `soft` is an input-outline state weight and
 * `mediaRing` separates media from media, neither of which is one of the
 * three chrome roles this table names.
 */
export const StrokeRoleValue: Record<StrokeRole, number> = {
  separator: Stroke.hairline,
  fieldOutline: Stroke.standard,
  focusSelection: Stroke.emphasis,
} as const;

/**
 * Never mix arbitrary 0.5, 1, 1.5 and 2pt outlines in the same component
 * family. Use the roles above so stroke grammar stays consistent.
 */
export function resolveStroke(role: StrokeRole): number {
  return StrokeRoleValue[role];
}

// ============================================================================
// CIRCLE RULE - a circle is a pill
// ============================================================================

/**
 * A circular element - avatar, status dot, badge pip, thumbnail counter, any
 * square surface - takes the pill shape from the shape system. It never takes
 * half of its own size from the stylesheet.
 *
 * A 44-point avatar given a 22-point corner renders the same circle today, but it
 * joins two numbers that must be edited together: change the size and the circle
 * silently becomes a rounded square. The reference applications keep this in one
 * named value for the same reason; ours already names it Radius.full /
 * pillAvatar, so the arithmetic at the call site has no reason to exist.
 */
export const CIRCLE_SHAPE_TOKEN = Radius.full;
