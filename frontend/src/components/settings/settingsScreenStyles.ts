import { StyleSheet } from 'react-native';
import { ChromeGeometry, Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/**
 * Style factory for the Settings screen and its extracted section
 * components. Centralised so the orchestrator and the section components
 * share one source of truth.
 */
export function createSettingsScreenStyles() {
  return StyleSheet.create({
    searchField: {
      height: ChromeGeometry.searchField }, // same 48pt capsule, named instead of re-typed: Settings was the only search field already at the rung

    // ── Search empty state ──
    emptySearch: {
      paddingVertical: Space.lg,
      alignItems: 'center' },
    emptySearchText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular },
    // ── Account health — one quiet status line, not a wall of pills ──
    healthRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.xxs,
      marginBottom: Space.xs },
    healthText: {
      flexShrink: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing },
    // One dominant value on a flat, hairline-bounded row — not a nested card.
    balanceCard: {
      marginHorizontal: Space.md,
      marginTop: Space.xs,
      marginBottom: Space.xs,
      paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderBottomWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    balanceCardLeft: {
      gap: Space.xxs,
    },
    balanceCardLabel: {
      fontSize: TypographyV2.caption.size,
      fontFamily: TypographyV2.caption.fontFamily,
      letterSpacing: TypographyV2.caption.letterSpacing,
    },
    balanceCardValue: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      fontVariant: ['tabular-nums'],
    },
    balanceCardRight: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    walletJumpBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      paddingVertical: Space.xs,
    },
    walletJumpBtnText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      fontWeight: '600',
    },
  });
}

export type SettingsScreenStyles = ReturnType<typeof createSettingsScreenStyles>;
