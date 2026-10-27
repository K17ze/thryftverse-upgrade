import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, ThumbSize } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { CachedImage } from '../CachedImage';
import { AppStatusPill } from '../ui/AppStatusPill';

interface FlagshipOrderCardProps {
  imageUri?: string | null;
  listingTitle: string;
  status: 'pending' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
  price: string;
  sellerName?: string;
  buyerName?: string;
  orderDate?: string;
  onPress?: () => void;
  index?: number;
}

export function FlagshipOrderCard({
  imageUri,
  listingTitle,
  status,
  price,
  sellerName,
  buyerName,
  orderDate,
  onPress,
  index = 0 }: FlagshipOrderCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const tone =
    status === 'delivered'
      ? 'delivered'
      : status === 'shipped'
      ? 'shipped'
      : status === 'cancelled' || status === 'refunded'
      ? 'error'
      : 'pending';

  const actorLabel = buyerName ? `To ${buyerName}` : sellerName ? `From ${sellerName}` : '';
  const cardLabel = [listingTitle, price, status, actorLabel, orderDate].filter(Boolean).join(', ');

  return (
    <AnimatedPressable
      onPress={onPress}
      style={styles.root}
      {...PressPresets.listRow}
      accessibilityRole="button"
      accessibilityLabel={cardLabel}
      accessibilityHint="View order details"
    >
      {/* Product Image */}
      <View style={styles.imageWrap}>
        {imageUri ? (
          <CachedImage
            uri={imageUri}
            style={styles.image}
            contentFit="cover"
            transition={Motion.transitions.mediaLoad.duration}
            accessibilityRole="image"
            accessibilityLabel={listingTitle}
          />
        ) : (
          <View style={[styles.image, styles.imageFallback]} accessibilityElementsHidden>
            <AppIcon concept="image" size="xl" color="textMuted" decorative />
          </View>
        )}
      </View>

      {/* Content */}
      <View style={styles.content}>
        <View style={styles.topRow}>
          <Text numberOfLines={1} style={styles.title}>
            {listingTitle}
          </Text>
          <Text style={styles.price}>{price}</Text>
        </View>

        <View style={styles.middleRow}>
          <AppStatusPill variant="block" tone={tone} label={status.charAt(0).toUpperCase() + status.slice(1)} />
          {actorLabel ? <Text style={styles.actor}>{actorLabel}</Text> : null}
        </View>

        {orderDate ? (
          <Text style={styles.date}>{orderDate}</Text>
        ) : null}
      </View>

      {/* Chevron */}
      <AppIcon concept="chevron-right" size="sm" color="textMuted" style={styles.chevron} decorative />
    </AnimatedPressable>
  );
}

const IMAGE_SIZE = ThumbSize.md;

const createStyles = (colors: any) => StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: Radius.lg,
    padding: Space.sm,
    marginHorizontal: Space.md,
    marginBottom: Space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
  imageWrap: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  image: {
    width: IMAGE_SIZE,
    height: IMAGE_SIZE },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center' },
  content: {
    flex: 1,
    marginLeft: Space.sm,
    justifyContent: 'center',
    gap: Space.xxs },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm },
  title: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight },
  price: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: FontFamily.bold,
    color: colors.textPrimary,
    letterSpacing: -0.2 },
  middleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flexWrap: 'wrap' },
  actor: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary },
  date: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    color: colors.textMuted,
    marginTop: Space.xxs },
  chevron: {
    marginLeft: Space.xs } });
