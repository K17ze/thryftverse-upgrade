import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Control, Elevation, Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/** Screen-level styles for SellerAuctionCentreScreen — extracted to keep the
 *  orchestrator under the 400-LOC charter. */
export function createSellerAuctionCentreScreenStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    // ── Header ──
    header: {
      paddingBottom: Space.sm,
      paddingHorizontal: Space.sm },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      minHeight: Control.row },
    headerIconBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    headerIconPressed: {
      opacity: 0.5 },
    headerTitleWrap: {
      flex: 1,
      marginLeft: Space.xs },
    headerTitle: {
      fontFamily: Typography.family.bold,
      fontSize: TypographyV2.priceHero.size,
      lineHeight: TypographyV2.priceHero.lineHeight,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.priceHero.letterSpacing },
    headerSubtitle: {
      fontFamily: Typography.family.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.textSecondary,
      marginTop: Space.xs / 4,
 },
    // ── List ──
    listContent: {
      paddingBottom: Space.xl },
    // Inline refresh notice (WalletScreen's status-band geometry): inset to
    // the rows' horizontal padding so it aligns with the list below.
    refreshNotice: {
      marginHorizontal: Space.md,
      marginTop: Space.sm },
    rowSeparator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginHorizontal: Space.md },
    // ── Floating CTA ──
    floatingCta: {
      position: 'absolute',
      left: Space.md,
      right: Space.md,
      // A bar pinned to the bottom of the screen casts upward — the rung
      // exists for exactly this shape (VNT-012 closed enum; same fix as
      // CreateAuctionScreen's hand-rolled dock).
      ...Elevation.dock } });
}
