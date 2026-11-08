import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, FontFamily } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatShortDate } from '../../utils/dateFormat';

export interface AwayModeBannerProps {
  onPress: () => void;
  /** Seller-declared return instant (ISO-8601) — shown as "Back {date}"
   *  only when a real date was published; never fabricated. */
  returnDate?: string | null;
  /** The stored flag is still on but the declared return date has already
   *  passed — the backend's read-time expiry means buyers see the shop as
   *  live again. The banner reflects that honestly instead of claiming the
   *  account is still paused. */
  ended?: boolean;
}

/**
 * Away-mode indicator — shown under the identity hero while holiday mode is
 * flagged on; opens the AwayModeSheet management surface. Extracted from
 * MyProfileScreen.
 */
export function AwayModeBanner({ onPress, returnDate, ended = false }: AwayModeBannerProps) {
  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const subtitle = ended
    ? tt('holiday.endedSubtitle')
    : returnDate
      ? `${tt('holiday.back', { date: formatShortDate(returnDate) })} · ${tt('holiday.subtitle')}`
      : tt('holiday.subtitle');

  return (
    <Pressable
      style={styles.awayBanner}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={ended
        ? tt('accessibility.holidayEnded')
        : tt('accessibility.holidayMode')}
      accessibilityHint={tt('accessibility.holidayModeHint')}
    >
      <AppIcon
        name={ended ? 'checkmark-circle-outline' : 'pause-circle'}
        size={IconSize.md}
        color={ended ? 'successText' : 'textMuted'}
        accessible={false}
      />
      <View style={styles.awayBannerTextWrap}>
        <Text style={styles.awayBannerTitle}>
          {ended ? tt('holiday.endedTitle') : tt('holiday.title')}
        </Text>
        <Text style={styles.awayBannerSub} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {subtitle}
        </Text>
      </View>
      <AppIcon name="forward" size={IconSize.sm} color="textMuted" accessible={false} />
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    awayBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smPlus,
      marginHorizontal: Space.md,
      marginBottom: Space.md,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      borderRadius: RadiusRoleValue.contentBlock,
      backgroundColor: colors.surfaceAlt },
    awayBannerTextWrap: {
      flex: 1,
      gap: Space.xxs },
    awayBannerTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.semibold,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      color: colors.textPrimary },
    awayBannerSub: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.regular,
      lineHeight: TypographyV2.meta.lineHeight,
      color: colors.textMuted } });
}
