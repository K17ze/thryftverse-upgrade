import { StyleSheet } from 'react-native';

import type { ThemeColors } from '../theme/ThemeContext';
import { Control, FontFamily, LetterSpacing, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

/**
 * Canonical content rail for the discovery surface: 16pt from screen edge
 * to tile edge — the adopted "16dp keyline" grammar (cross-reference §109:
 * "16dp keyline is the one true gutter"). This is the single source of truth
 * for the masonry grid's `horizontalPadding` AND for every content rail on
 * the discovery surface: first chips, rail cards, section titles and meta
 * lines all align to this one 16pt rail instead of stacking a wider text
 * margin.
 */
export const DISCOVERY_GRID_PADDING = Space.md;

/**
 * Inter-brick spacing of the masonry canvas: 8pt.
 *
 * The adopted grid grammar quantizes Pinterest's packaged 9dp
 * `pin_grid_cell_margin` to the 4pt scale's 8pt rung (`Space.sm`) — the
 * gutter between two neighbouring tiles AND the vertical rhythm between
 * rows — the value the grid's `gap` prop defaults to, kept here so every
 * consumer derives from one source instead of its own approximation.
 */
export const DISCOVERY_GRID_GAP = Space.sm;

/**
 * Horizontal inset the masonry grid applies around its content container —
 * `horizontalPadding − gap/2` for the grid's default geometry (= 12pt).
 * Header modules opt out with the negative of this value so media can bleed
 * to the screen edge while their inner DISCOVERY_GRID_PADDING padding keeps
 * first children on the same 16pt rail as the tiles below.
 */
export const DISCOVERY_GRID_INSET = DISCOVERY_GRID_PADDING - DISCOVERY_GRID_GAP / 2;

/**
 * Shared stylesheet for the UnifiedDiscovery surface — used by the screen
 * orchestrator and the extracted discovery components.
 *
 * Composition rules (AGENTS.md §4): chrome is quiet and transparent, media
 * bleeds, utility respects the 16pt tile gutter, and section rhythm comes
 * from Space tokens — not from boxes.
 */
export function createUnifiedDiscoveryStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    stateWrap: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.lg },
    headerBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    // Search header — ONE quiet row: back glyph + a single-line field. No
    // filled container (Depop/Instagram grammar): the only field boundary
    // is a 1pt baseline that darkens on focus, and FlagshipScreen's own
    // scroll hairline owns separation once the feed moves.
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: Space.xs,
      paddingRight: Space.md },
    searchFieldWrap: {
      flex: 1,
      borderBottomWidth: Stroke.standard,
      borderBottomColor: colors.borderSubtle },
    searchFieldWrapFocused: {
      borderBottomColor: colors.textPrimary },
    // Flattens AppSearchBar's boxed container — glyph + a single line of
    // type on the canvas instead of a grey rounded rectangle.
    searchField: {
      backgroundColor: 'transparent',
      borderRadius: Radius.none,
      borderWidth: 0,
      paddingHorizontal: 0,
      paddingVertical: 0 },
    // Header Refine action — the one trailing affordance in the search band
    // (Pinterest "Refine"; HIG scope/filter access from the search field).
    // Uses the registered 44pt square `headerBtn` box; text label carries the
    // state so a filter count is readable, not just an icon colour.
    headerRefineBtn: {
      height: Control.hit,
      minWidth: Control.hit,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.xs },
    headerRefineText: {
      fontSize: TypographyV2.caption.size,
      fontFamily: FontFamily.semibold,
      color: colors.textSecondary },
    headerRefineTextActive: {
      color: colors.brand },
    // Search results — ONE horizontal intent band. Scope, sort and applied
    // filters are refinement chips in the same 44pt row (the category-pill
    // band is reused as the target, so no new touch box is declared here).
    // A hairline edge is the only separation; the masonry grid starts on the
    // next line with no intervening band.
    intentBand: {
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    // The rail flexes; the pinned save action keeps its 48pt box beside it.
    intentScroll: {
      flex: 1 },
    intentBandContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: DISCOVERY_GRID_PADDING },
    intentCount: {
      marginRight: Space.xs,
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted },
    intentChipVisual: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    intentChipVisualActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary },
    intentChipTextActive: {
      color: colors.textInverse,
      fontFamily: FontFamily.semibold },
    // Category pills — the Pinterest refinement-chip grammar: ONE 44pt
    // interaction band (`categoryPill`, the Pressable) wrapping a 32–36pt
    // visible selected pill (`categoryPillVisual`). Unselected refinements
    // stay as labels on the canvas; only the current choice gets containment.
    // Personalised chips are marked by the brand dot, not another fill. The band owns only its top gap — the
    // following module's margin (hero) or feedStartSpace owns the
    // chips→content gap so it stays ≤8pt with no stacked double-padding.
    categoryBar: {
      paddingTop: 0 },
    categoryBarContent: {
      flexDirection: 'row',
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      gap: Space.xs,
      alignItems: 'center' },
    // 44pt hit band — invisible chrome: no fill, no outline, just the
    // centred slot the visible pill sits in. `minHeight: Control.hit` keeps
    // the registered compact-pill floor; the pill itself is `chrome`-scale.
    categoryPill: {
      minHeight: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.xxs },
    // Only selection receives a visible shape; plain labels keep the rail
    // quiet so the media remains the first-viewport anchor.
    categoryPillVisual: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.smMd,
      // Visible refinement chip reads 32–36pt (caption line + two 8pt beats)
      // inside the 44pt `categoryPill` band. Padding, not a second minHeight:
      // the band owns the target, the visual owns the shape.
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: 'transparent',
      borderWidth: 0 },
    categoryPillActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary },
    categoryPillText: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.caption.letterSpacing },
    categoryPillTextActive: {
      color: colors.textInverse },
    // Header modules — bleed out of the grid's content inset so editorial
    // media reaches the screen edge; inner DISCOVERY_GRID_PADDING padding
    // keeps text and first rail items aligned to the 16pt tile rail.
    headerBleed: {
      marginHorizontal: -DISCOVERY_GRID_INSET },
    heroWrap: {
      aspectRatio: 2.3,
      marginTop: Space.xs },
    heroImage: {
      width: '100%',
      height: '100%' },
    heroGradient: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: '55%' },
    heroOverlay: {
      position: 'absolute',
      left: Space.md,
      right: Space.md,
      bottom: Space.sm },
    heroTitle: {
      color: colors.scrimTextPrimary,
      fontFamily: FontFamily.bold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      marginBottom: Space.xxs },
    heroMeta: {
      color: colors.scrimTextSecondary,
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size },
    // Breathing room between the last header module and the first tiles —
    // one 8pt beat, matching the chips→hero gap inside the 16pt edge rail.
    feedStartSpace: {
      height: Space.sm },
    // Skeleton — the real chip bar mounts above MasonrySkeleton so resolving
    // content only fills the media area; the skeleton owns its own grid
    // padding, so the wrapper adds no band of its own.
    skeletonWrap: {
      flex: 1 },
    // The segment-switch content wrapper — fills exactly the space the grid
    // occupied as a direct child, so the animated opacity/travel changes
    // nothing about the resting layout.
    segmentContent: {
      flex: 1 },
    // Search results
    searchResultsWrap: {
      flex: 1 },
    scopeBar: {
      flexDirection: 'row',
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    scopeTab: {
      flex: 1,
      // 48pt row box — the same box the filter trigger and save action beside
      // it declare (`Control.row`), so the whole scope bar shares one
      // vertical rhythm and every tab target clears the 44pt floor.
      minHeight: Control.row,
      paddingVertical: Space.smPlus,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative' },
    scopeTabActive: {},
    scopeTabText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.medium,
      color: colors.textMuted },
    scopeTabTextActive: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold },
    scopeIndicator: {
      position: 'absolute',
      bottom: 0,
      left: '25%',
      right: '25%',
      height: 2,
      backgroundColor: colors.textPrimary,
      borderRadius: Radius.full},
    // Scope-bar glyph action (save search) — transparent 44pt hit area,
    // icon-only, matching the filter trigger's quiet chrome.
    scopeAction: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Space.sm,
      minWidth: Control.row,
      minHeight: Control.row },
    // Results meta — quiet count + retrieval-fallback note above the grid.
    // Meta size, muted ink; the grid is the dominant object, not the label.
    resultsMetaWrap: {
      // Rendered inside the grid's list header — bleed out of the content
      // inset, then re-apply the tile rail so the meta line aligns with the
      // tiles below (same pattern as headerBleed).
      marginHorizontal: -DISCOVERY_GRID_INSET,
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      paddingTop: Space.sm,
      paddingBottom: Space.xs,
      gap: Space.xxs },
    resultsMetaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted,
 },
    resultsControls: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Space.xs,
      paddingHorizontal: DISCOVERY_GRID_PADDING,
    },
    resultsCount: { flexGrow: 1, flexShrink: 1 },
    searchControlPressed: { opacity: 0.65 },
    filterTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.sm,
      minWidth: Control.row,
      minHeight: Control.row },
    filterTriggerText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary },
    filterTriggerTextActive: {
      color: colors.brand,
      fontFamily: FontFamily.semibold },
    activeFiltersRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    activeFiltersText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      color: colors.textSecondary },
    clearFiltersText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      color: colors.brand },
    // People results — the scroll viewport fills the results area below the
    // scope bar; the content container keeps the 16pt tile rail.
    peopleScroll: {
      flex: 1 },
    peopleList: {
      paddingHorizontal: DISCOVERY_GRID_PADDING,
      paddingVertical: Space.sm },
    peopleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    peopleAvatar: {
      width: 44,
      height: 44,
      borderRadius: Radius.full },
    peopleAvatarFallback: {
      width: 44,
      height: 44,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    peopleInfo: {
      flex: 1,
      gap: Space.xxs },
    peopleName: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold,
      color: colors.textPrimary },
    peopleUsername: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      color: colors.textMuted } });
}

export type UnifiedDiscoveryStyles = ReturnType<typeof createUnifiedDiscoveryStyles>;
