import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { type ReserveStatus } from '../../utils/auctionDetailLogic';

interface Props {
  status: ReserveStatus;
  compact?: boolean;
  /** Show a short explanation below the badge (for detail screens) */
  showExplanation?: boolean;
}

export function ReserveStatusBadge({ status, compact, showExplanation }: Props) {
  const { colors } = useAppTheme();
  if (status === 'hidden') return null;

  const isMet = status === 'met';
  const iconName = isMet ? 'checkmark-circle-outline' : 'alert-circle-outline';
  const color = isMet ? colors.successText : colors.warningText;
  const surface = isMet
    ? { backgroundColor: colors.successSubtle, borderColor: colors.successBorder }
    : { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder };
  const label = isMet ? 'Reserve met' : 'Reserve not met';
  const explanation = isMet
    ? 'The seller\u2019s minimum price has been reached.'
    : 'The seller may decline the winning bid if the reserve is not met.';

  const iconSize = compact ? IconSize.micro : IconSize.xs;
  const fontSize = TypographyV2.meta.size;
  const pillPaddingH = compact ? 6 : Space.xs;
  const pillPaddingV = compact ? 2 : 3;

  return (
    <View
      style={styles.wrapper}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
    >
      <View
        style={[
          styles.pill,
          {
            ...surface,
            paddingHorizontal: pillPaddingH,
            paddingVertical: pillPaddingV },
        ]}
      >
        <AppIcon name={iconName} size={iconSize} color={color} decorative />
        <Text style={[styles.label, { color, fontSize }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {showExplanation && !compact ? (
        <Text style={[styles.explanation, { color: colors.textMuted }]} numberOfLines={2}>
          {explanation}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Space.xs,
    alignSelf: 'flex-start' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start' },
  label: {
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  explanation: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight } });
