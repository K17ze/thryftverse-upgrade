import { StyleSheet } from 'react-native';
import { Space, Radius, Stroke, FontFamily } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';

// ── Video player ref contract ──────────────────────────────────────
// The canvas populates this ref with the active expo-video player
// instance so the parent (timeline / PlaybackClock adapter) can issue
// imperative play / pause / seek / rate commands. We model only the
// surface actually consumed downstream — not the full expo-video class —
// so a typo in a method name is a compile error, not a silent no-op.
export interface VideoPlayerRef {
  play(): void;
  pause(): void;
  seekBy(seconds: number): void;
  replay(): void;
  currentTime: number;
  duration: number;
  muted: boolean;
  loop: boolean;
  volume: number;
  playbackRate: number;
  playing: boolean;
  status: string;
}

export const mediaStyles = StyleSheet.create({
  videoBadge: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs } });

export function createOverlayStyles(colors: ThemeColors) {
  return StyleSheet.create({
    overlayPill: {
      backgroundColor: colors.surface,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.sm,
      justifyContent: 'center',
      alignItems: 'center',
    },
    overlayRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    overlayLabel: {
      color: colors.textPrimary,
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      // The role's own tracking, not just its face and size: `meta` publishes 0.15, and a role
      // picked field by field drops the setting the design system says it carries.
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    overlayBody: {
      color: colors.textPrimary,
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      letterSpacing: TypographyV2.body.letterSpacing,
    },
    overlayBodySemibold: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.body.size,
      letterSpacing: TypographyV2.body.letterSpacing,
    },
    /* The accent role, named for the one thing it is used to write: an amount.
     * `typography.v2.ts:279-283` lists `priceHero`, `priceList` and `numericMeta` as the roles that
     * "must use tabular figures (fontVariant: ['tabular-nums'])" and `typographyV2Style:306-308` turns
     * that flag into the style React Native actually sets; `designTokens.ts:444-475` publishes the same
     * treatment for every `Numeric` role, and the marketplace applies it to the price of this same
     * listing on the browse card (`browseStyles.ts:295`, `HomeDiscoveryCard.tsx:338`). A price on a
     * poster is the same number in the same face, so it is set the same way: one column per digit, so
     * `£1,234.75` and `£1,111.11` hold the same width and the card around them is measured once
     * instead of once per glyph. The role is renamed for what it paints; `overlayAccent` had no other
     * consumer. */
    overlayPrice: {
      color: colors.brand,
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.body.size,
      fontVariant: ['tabular-nums'] as ['tabular-nums'],
    },
    overlayMuted: {
      color: colors.textMuted,
    },
    overlayOption: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.md,
      alignItems: 'center',
      minWidth: 60,
      flex: 1,
      maxWidth: '48%',
    },
    overlayOptionCorrect: {
      backgroundColor: colors.successSubtle,
      borderColor: colors.successBorder,
    },
    overlayOptionText: {
      color: colors.textPrimary,
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.caption.size,
      // The size names the role: this text is caption-sized, so it carries the caption's tracking.
      letterSpacing: TypographyV2.caption.letterSpacing,
      flex: 1,
    },
    overlayOptionTextCorrect: {
      color: colors.successText,
      fontFamily: TypographyV2.meta.fontFamily,
    },
    overlayCorrectBadge: {
      width: 18,
      height: 18,
      borderRadius: Radius.full,
      backgroundColor: colors.success,
      justifyContent: 'center',
      alignItems: 'center',
    },
    overlayTimerBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xxs,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xxs,
    },
    overlayInputAffordance: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm + 2,
      paddingVertical: Space.sm,
    },
    overlaySendHint: {
      width: 18,
      height: 18,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      // The circle sits inside a row of the same colour, so with no edge it is
      // invisible: the affordance is drawn and then not seen. The published
      // render outlines it (`compositionRenderer.ts:1849`), and so does the
      // on-device export. One rule says this ring is a control; the other two
      // said nothing.
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      justifyContent: 'center',
      alignItems: 'center',
    },
    overlayTrack: {
      flex: 1,
      height: 6,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
    },
    overlayThumb: {
      width: 14,
      height: 14,
      borderRadius: Radius.full,
      backgroundColor: colors.textPrimary,
      borderWidth: 2,
      position: 'absolute',
      left: '50%',
      marginLeft: -7,
    },
  });
}
