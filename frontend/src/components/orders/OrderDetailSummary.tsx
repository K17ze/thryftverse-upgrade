import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, MediaTile } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  title: string;
  imageUrl: string;
  subtitle?: string;
  priceLabel: string;
  listingAvailable: boolean;
  onPress?: () => void;
}

export function OrderDetailSummary({
  title,
  imageUrl,
  subtitle,
  priceLabel,
  listingAvailable,
  onPress }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={styles.row}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${title}, ${priceLabel}${listingAvailable ? '' : `, ${t('detail.listingUnavailableA11y')}`}`}
    >
      <CachedImage
        uri={imageUrl}
        style={styles.image}
        contentFit="cover"
        transition={Motion.transitions.mediaLoad.duration}
      />
      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{title}</Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{subtitle}</Text>
        ) : null}
        <Text style={styles.price} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{priceLabel}</Text>
        {!listingAvailable ? (
          <View style={styles.unavailableRow}>
            <AppIcon concept="info" size="xs" color="textMuted" decorative />
            <Text style={styles.unavailableText} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('detail.listingUnavailable')}</Text>
          </View>
        ) : null}
      </View>
      {onPress && listingAvailable ? (
        <AppIcon concept="chevron-right" size="md" color="textMuted" decorative />
      ) : null}
    </Pressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm },
  image: {
    width: MediaTile.sm.width,
    height: MediaTile.sm.height,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt },
  info: {
    flex: 1,
    gap: Space.xs },
  title: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  price: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    marginTop: Space.xxs },
  unavailableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs },
  unavailableText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted } });
