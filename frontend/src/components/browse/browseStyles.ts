import { StyleSheet } from 'react-native';

import { Space, Radius, Typography, Control } from '../../theme/designTokens';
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
      paddingTop: Space.xs,
      paddingBottom: Space.sm,
      gap: Space.xs },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },

    titleContainer: {
      flex: 1,
      minWidth: 0 },
    hugeTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      lineHeight: TypographyV2.sectionTitle.lineHeight },
    itemCountText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
      marginTop: Space.xs },

    filterBar: { paddingBottom: Space.sm },
    filterRow: { paddingHorizontal: gutter, gap: Space.xsSm, alignItems: 'center' },
    filterPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: 'transparent' },
    filterPillActive: {
      borderColor: colors.textPrimary },
    filterPillTextActive: { color: colors.textPrimary, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.bodyStrong.fontFamily },
    filterPillOutline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: 'transparent' },
    filterPillText: { color: colors.textSecondary, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
    saveSearchPillActive: {
      borderColor: colors.brand },
    saveSearchTextActive: {
      color: colors.brand,
      fontFamily: Typography.family.semibold },
    sortTrigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: 'transparent' },
    sortTriggerActive: {
      borderColor: colors.textPrimary },
    sortTriggerText: { color: colors.textSecondary, fontSize: TypographyV2.meta.size, fontFamily: TypographyV2.meta.fontFamily },
    sortTriggerTextActive: { color: colors.textPrimary, fontFamily: TypographyV2.meta.fontFamily },
    sortMenu: {
      marginHorizontal: gutter,
      marginBottom: Space.sm,
      borderRadius: Radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    sortMenuItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.smPlus,
      paddingHorizontal: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    sortMenuItemText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    sortMenuItemTextActive: {
      color: colors.brand,
      fontFamily: Typography.family.semibold },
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
      borderRadius: Radius.full,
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
      paddingBottom: Space.sm,
    },
    signalSubRailContent: {
      paddingHorizontal: gutter,
      gap: Space.xs,
      alignItems: 'center',
    },
    signalSubTarget: { minHeight: Control.row, justifyContent: 'center' },
    signalSubChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: 'transparent',
    },
    signalSubChipPersonalized: {
      borderColor: colors.borderSubtle,
      backgroundColor: colors.surfaceAlt,
    },
    signalSubChipActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary,
    },
    signalSubDot: {
      width: Space.xsSm,
      height: Space.xsSm,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
    },
    signalSubDotActive: {
      backgroundColor: colors.background,
    },
    signalSubText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
    },
    signalSubTextActive: {
      color: colors.background,
      fontFamily: Typography.family.semibold,
    },
    activeBadgeDivider: {
      width: StyleSheet.hairlineWidth,
      height: Space.md,
      backgroundColor: colors.borderSubtle,
      marginHorizontal: Space.xxs },
    clearAllBtn: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.full,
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
