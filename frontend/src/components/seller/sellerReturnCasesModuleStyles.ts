/**
 * Styles for SellerReturnCasesModule — the seller's returns queue in the hub.
 *
 * Kept out of the component so the component stays what the charter asks a
 * section module to be: the reading of the rows and the decisions about them, not
 * a stylesheet. The grammar here is the hub's row grammar — flat canvas, hairline
 * separators, no card on a card — and it is deliberately the same shape as
 * sellerHubScreenStyles.ts and returnCaseLedgerRowStyles.ts, because the buyer's
 * returns ledger and the seller's returns queue are the same object seen from the
 * two sides of one transaction. THUMB_SIZE is exported rather than duplicated for
 * the same reason: the row and the image sizing in it are one fact.
 */

import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Control, FontFamily, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export const THUMB_SIZE = 52;

export function createSellerReturnCasesModuleStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      marginTop: Space.lg,
    },

    // Same header grammar as every other hub section.
    headerRow: {
      paddingHorizontal: Space.md,
      marginBottom: Space.xxs,
    },
    sectionTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    // The one line a section is allowed beneath its title: the same type step
    // the rows use for their deadlines, in muted colour, explaining why several
    // of the rows below already read "Buyer can escalate".
    headerNote: {
      marginTop: Space.xxs,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },

    // ── Flat rows, hairline separated ──
    list: {
      paddingHorizontal: Space.md,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
    thumbWrap: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
    },
    thumb: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      borderRadius: Radius.md,
    },
    thumbEmpty: {
      backgroundColor: colors.surfaceAlt,
    },
    info: {
      flex: 1,
      gap: Space.xxs,
    },
    title: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    status: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    // The row's own action. The emphasis is the weight and the accent colour, not
    // a box or a bigger type step: the row's rhythm is untouched, and the hit area
    // comes from hit slop rather than from visible padding (§4, §13).
    actionControl: {
      alignSelf: 'flex-start',
      paddingVertical: Space.xxs,
    },
    actionControlPressed: {
      opacity: 0.6,
    },
    actionText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.brand,
    },
    facts: {
      alignItems: 'flex-end',
      gap: Space.xxs,
    },
    amount: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary,
    },
    window: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
    },
  });
}
