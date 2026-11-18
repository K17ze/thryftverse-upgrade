import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, Control, PressScale } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { IconSize } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import { AnimatedPressable } from '../../AnimatedPressable';
import { useHaptic } from '../../../hooks/useHaptic';

/**
 * Disclosure row — a tappable row that opens a sheet or expanded section.
 *
 * Used for "View full dossier", "View all risks", "Bid history",
 * "View supply structure", "Auction rules", etc. Replaces the pattern
 * of giving every subsection its own bordered card.
 *
 * The row is flat — no card, no surface fill. A hairline divider
 * separates consecutive disclosure rows. The chevron is a quiet glyph,
 * not a contained pill.
 *
 * Both glyphs are the published pair and both are `decorative`: `IconSize.compact`
 * (18pt) for the leading glyph and the same step for the trailing chevron. That
 * number used to be written here as `Control.iconCompact`, which is why 18pt
 * became the most-used literal glyph size in the app (157 numeric call sites,
 * `npm run check:icons`) while the scale a glyph is supposed to be named from
 * had no 18. The row's `accessibilityLabel` is what a screen reader reads; the
 * glyph is decoration inside it.
 */
export interface CommerceDetailDisclosureRowProps {
  label: string;
  /** Supporting fact below the destination; wraps with large text. */
  summary?: string;
  /** Optional trailing count (e.g. "13" for rights terms). */
  count?: number;
  onPress: () => void;
  /** Optional leading glyph. */
  leadingIcon?: keyof typeof Ionicons.glyphMap;
  /** When true, the row renders in the danger colour (e.g. critical
   * risk entry). */
  critical?: boolean;
  accessibilityLabel?: string;
}

export function CommerceDetailDisclosureRow({
  label,
  summary,
  count,
  onPress,
  leadingIcon,
  critical = false,
  accessibilityLabel }: CommerceDetailDisclosureRowProps) {
  const { colors } = useAppTheme();
  const haptic = useHaptic();

  const handlePress = () => {
    haptic.light();
    onPress();
  };

  return (
    <AnimatedPressable
      onPress={handlePress}
      scaleValue={PressScale.tap}
      activeOpacity={0.85}
      style={[
        styles.row,
        { borderTopColor: colors.borderSubtle },
      ]}
      accessibilityLabel={accessibilityLabel ?? [label, summary, typeof count === 'number' ? String(count) : null].filter(Boolean).join(', ')}
      accessibilityRole="button"
    >
      {leadingIcon ? (
        <AppIcon
          name={leadingIcon}
          size={IconSize.compact}
          color={critical ? 'dangerText' : 'textSecondary'}
          decorative
        />
      ) : null}
      <View style={styles.labelCluster}>
        <Text
          style={[
            styles.label,
            { color: critical ? colors.dangerText : colors.textPrimary },
          ]}
        >
          {label}
        </Text>
        {summary ? (
          <Text
            style={[styles.summary, { color: colors.textMuted }]}
          >
            {summary}
          </Text>
        ) : null}
      </View>

      <View style={styles.trailingCluster}>
        {typeof count === 'number' ? (
          <Text style={[styles.countText, { color: colors.textSecondary }]}>
            {count}
          </Text>
        ) : null}
        <AppIcon concept="chevron-right" size={IconSize.compact} color="textMuted" decorative />
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
    borderTopWidth: StyleSheet.hairlineWidth },
  pressed: {
    opacity: 0.85 },
  labelCluster: {
    gap: Space.xxs,
    flex: 1,
    minWidth: 0,
    flexShrink: 1 },
  label: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 1 },
  trailingCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexShrink: 0 },
  summary: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 1 },
  countText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] } });
