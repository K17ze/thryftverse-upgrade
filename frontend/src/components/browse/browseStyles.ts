import { StyleSheet } from 'react-native';

import { Space, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { ThemeColors } from '../../theme/ThemeContext';

/**
 * Styles factory for BrowseScreen and its extracted browse section
 * components. The grid itself is owned by PinterestMasonryGrid, so the
 * legacy card/loading-grid keys that used to live here were pruned; the
 * surviving keys are exactly the chrome the browse components consume.
 * `priceText` is retained verbatim: the creator sticker-card parity suite
 * (creator/export/__tests__/stickerCardParity.test.ts) reads this file as
 * evidence that the marketplace price role paints tabular figures.
 *
 * `gutter` is the page edge → chrome rail. It defaults to the 16pt keyline
 * and callers on medium/expanded windows pass the window gutter (eBay
 * EBAY-003) so header, filter chrome and banners land on the same rail as
 * the grid tiles below them. Only page-level horizontal pads/margins read
 * it — control-internal padding keeps its own rhythm.
 */
export function createBrowseStyles(colors: ThemeColors, gutter: number = Space.md) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: gutter,
      paddingTop: Space.xxs,
      // The header is the whole first chrome block now: the full-width
      // "All categories" disclosure band that used to sit under the title is
      // gone (it restated the screen heading and spent 56pt before the first
      // result), so this bottom pad is the single gap between the title row and
      // the refinement rail: 8pt above the chips, 4pt below them before the
      // first result. Two chrome lines, one rhythm.
      paddingBottom: Space.sm,
      gap: Space.xs },
    headerActions: { flexDirection: 'row', alignItems: 'center' },

    titleContainer: {
      flex: 1,
      minWidth: 0 },
    hugeTitle: {
      // Screen identity, not a section label. This used to paint at the
      // sectionTitle stop (16/24) — the same role a look tile uses for its
      // overlay title — while the screenTitle stop (24/32) was unused. The
      // discovery screen is the marketplace's front page; its title should
      // dominate the chrome, not sit level with the cards beneath it.
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.screenTitle.letterSpacing,
      lineHeight: TypographyV2.screenTitle.lineHeight },
    itemCountText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xs },

    filterBar: { paddingBottom: Space.xs },
    filterRow: { paddingHorizontal: gutter, gap: Space.xsSm, alignItems: 'center' },
    // ONE chip grammar for the whole refinement row — the category-tree entry,
    // the filter trigger, the sort trigger and (when this context can be
    // saved) Save search all wear it. 36dp tall, 12dp radius, one hairline
    // stroke, transparent fill; 16pt icons, 14sp labels. The reference chip is
    // 24dp tall at a 12dp radius (Pinterest card-chip tokens) and Depop's sort
    // pill is 14sp; this app's controls carry a little more label, so the shape
    // is 36dp at the same 12dp radius. The old row was a 48dp capsule beside a
    // filled sort box and two bare text actions — three grammars in one line.
    //
    // Every control's 36pt visible box sits inside AnimatedPressable's 12pt
    // default hit slop (60pt effective target), which is how a compact chip
    // keeps a ≥44pt target without drawing a bigger box.
    filterPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.sm,
      // Control.chrome (36) — the compact visible box a control draws; the
      // 44pt+ target comes from AnimatedPressable's hit slop, never from a
      // bigger drawn pill.
      height: Control.chrome,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: 'transparent' },
    // State is said by stroke weight + ink, never by a fill: the active chip
    // keeps the same shape as its neighbours and only firms its border, so one
    // control never turns into a different-looking primary beside the others.
    filterPillActive: {
      borderColor: colors.textPrimary },
    // Save search is an action on the current search, not a selection: when it
    // has happened the chip keeps the shape and takes the brand stroke.
    filterPillSaved: {
      borderColor: colors.brand },
    filterPillText: {
      color: colors.textSecondary,
      // 14sp label rung (Pinterest's chip type ladder is 12/14/16; Depop's sort
      // pill reads at 14sp). Weight stays the chip's 500 at rest.
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily },
    filterPillTextActive: {
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    filterPillTextSaved: {
      color: colors.brand,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    activeBadgeRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      paddingHorizontal: gutter,
      gap: Space.xs,
      paddingBottom: Space.sm },
    activeBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    activeBadgeText: {
      color: colors.textPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    activeBadgeClose: {
      width: Control.iconCompact,
      height: Control.iconCompact,
      alignItems: 'center',
      justifyContent: 'center' },
    signalSubRail: {
      paddingBottom: Space.xs,
    },
    signalSubRailContent: {
      paddingHorizontal: gutter,
      gap: Space.sm,
      alignItems: 'center',
    },
    signalSubTarget: { minHeight: Control.row, minWidth: Control.row, justifyContent: 'center', alignItems: 'center' },
    signalSubChip: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      backgroundColor: 'transparent',
      // Same state grammar as the filter pills above: a hairline border the
      // active state firms, never a solid fill — one refinement zone, one
      // grammar.
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    signalSubChipActive: {
      borderColor: colors.textPrimary,
    },
    signalSubText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    signalSubTextActive: {
      // Ink, not inverse — the active state firms the stroke and the ink,
      // matching filterPillActive; and TypographyV2, not the legacy family
      // table every other rule in this file already reads.
      color: colors.textPrimary,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
    },
    activeBadgeDivider: {
      width: StyleSheet.hairlineWidth,
      height: Space.md,
      backgroundColor: colors.borderSubtle,
      marginHorizontal: Space.xxs },
    clearAllBtn: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    clearAllText: {
      color: colors.textSecondary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    syncRetryBanner: {
      marginHorizontal: gutter,
      marginBottom: Space.smPlus },

    // Retained for the cross-surface parity contract (see header note) —
    // the live grid price now renders inside PinterestMasonryGrid's own
    // tile styles, so nothing in this file consumes the key.
    priceText: {
      color: colors.textPrimary,
      fontSize: TypographyV2.priceGrid.size,
      lineHeight: TypographyV2.priceGrid.lineHeight,
      fontFamily: TypographyV2.priceGrid.fontFamily,
      letterSpacing: TypographyV2.priceGrid.letterSpacing,
      fontVariant: ['tabular-nums'] } });
}

export type BrowseStyles = ReturnType<typeof createBrowseStyles>;
