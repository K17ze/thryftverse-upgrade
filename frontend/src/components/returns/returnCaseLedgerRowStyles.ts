/**
 * The returns ledger row's row grammar, in one place.
 *
 * Flat rows on the canvas, hairline separators, the item image as the only
 * containment, tabular figures on money and dates, one forward glyph as the
 * affordance: no card, no badge, no second heading. Same grammar as the Seller
 * Hub's returns queue, because both are lists of the same object and a reader who
 * moves between them should not have to relearn the surface.
 *
 * Extracted from ReturnCaseLedgerRow so the component file is the thing its name
 * says — one case as a row — rather than half row and half stylesheet, and so the
 * loading placeholder and the real row are guaranteed to share the geometry they
 * are meant to resemble.
 */

import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

/** The item image. It is the only contained object in a row. */
export const THUMB_SIZE = 52;

/** Heights for the loading placeholder, taken from the type it stands in for so a
 *  skeleton cannot shift the layout when the real rows arrive. */
export const SKELETON_TITLE_HEIGHT = TypographyV2.caption.lineHeight;
export const SKELETON_META_HEIGHT = TypographyV2.meta.lineHeight;
export const SKELETON_FIGURE_WIDTH = 48;
/** The radii the placeholder uses: the same two the real row draws, so a skeleton
 *  cannot look like a different object than the row it is standing in for. */
export const SKELETON_THUMB_RADIUS = Radius.md;
export const SKELETON_LINE_RADIUS = Radius.sm;

export const createReturnCaseLedgerRowStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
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
      alignItems: 'center',
      justifyContent: 'center',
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
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary,
    },
    context: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textMuted,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    meta: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.semibold,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
    },
    // The action a row can carry is text in the same slot the descriptive line
    // occupies, in brand colour, with the same leading glyph: no box drawn around
    // it, no pill, no second row. Its 44pt target comes from the hit slop on the
    // text, not from a visible grey control (§4 separate hit area).
    actionControl: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      alignSelf: 'flex-start',
      paddingVertical: Space.xxs,
    },
    actionControlPressed: {
      opacity: 0.6,
    },
    facts: {
      alignItems: 'flex-end',
      gap: Space.xxs,
      maxWidth: 128,
    },
    amount: {
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.semibold,
      fontVariant: ['tabular-nums'],
      color: colors.textPrimary,
    },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      minHeight: Control.row,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle,
    },
  });
