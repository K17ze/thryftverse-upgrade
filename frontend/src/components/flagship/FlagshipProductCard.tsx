import React from 'react';
import { View, StyleSheet, useWindowDimensions, Pressable } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control, AspectRatio, FeedLayout } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2, TABULAR_NUMERAL_FRAGMENT } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { isVideoUri, getCategoryFocalPoint } from '../../utils/media';
import { useReducedMotion } from '../../hooks/useReducedMotion';

interface FlagshipProductCardProps {
  imageUri: string;
  title: string;
  price: string;
  category?: string;
  onPress?: () => void;
  onToggleSave?: () => void;
  isSaved?: boolean;
  isWishlisted?: boolean;
  sellerName?: string;
  condition?: string;
  style?: object;
}

export function FlagshipProductCard({
  imageUri,
  title,
  price,
  category,
  onPress,
  onToggleSave,
  isSaved = false,
  isWishlisted = false,
  sellerName,
  condition,
  style }: FlagshipProductCardProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();
  /* Card width from the published grid owner. This component previously carried its
   * own `COLUMNS`/`GAP` and an edge inset of Space.xl — twice the published edge
   * margin — so a card placed in any real grid measured wider than the tiles around
   * it. Nothing mounts this card today; that is precisely why keeping a second,
   * different geometry here is a liability rather than a convenience. */
  const columns = FeedLayout.columnsFor(screenWidth);
  const cardW = FeedLayout.tileWidth(screenWidth, columns);
  const cardH = cardW / AspectRatio.marketplace; // 4:5 ratio
  const hasVideo = isVideoUri(imageUri);
  const reducedMotion = useReducedMotion();
  const saved = isSaved || isWishlisted;
  const enter = reducedMotion ? undefined : FadeIn.duration(Motion.transitions.listItem.duration);

  const cardLabel = sellerName
    ? `${title}, ${price}, ${sellerName}`
    : `${title}, ${price}`;

  return (
    <AnimatedPressable
      onPress={onPress}
      style={[styles.root, { width: cardW }, style]}
      accessibilityRole="button"
      accessibilityLabel={cardLabel}
      accessibilityHint="View item details"
    >
      <View style={[styles.imageWrap, { width: cardW, height: cardH }]}>
        <CachedImage
          uri={imageUri}
          style={{ width: cardW, height: cardH }}
          contentFit="cover"
          transition={Motion.transitions.mediaLoad.duration}
          priority="normal"
          focalPoint={getCategoryFocalPoint(category)}
          accessibilityRole="image"
          accessibilityLabel={title}
        />

        {/* Top-right save button — 44pt hit area, transparent by default */}
        {onToggleSave && (
          <Pressable
            onPress={() => {
              onToggleSave();
            }}
            style={styles.saveBtn}
            accessibilityLabel={saved ? 'Remove from saved' : 'Save item'}
            accessibilityRole="button"
            accessibilityState={{ selected: saved }}
            accessibilityHint={saved ? 'Removes this item from your saved list' : 'Saves this item to your saved list'}
          >
            <AppIcon
              concept="heart"
              variant={saved ? 'filled' : 'outline'}
              size="standard"
              color={saved ? 'dangerText' : 'scrimTextPrimary'}
              decorative
            />
          </Pressable>
        )}

        {/* Video indicator — compact, only when media is video */}
        {hasVideo && (
          <View style={styles.videoBadge} accessibilityElementsHidden>
            <AppIcon concept="video" variant="filled" size="micro" color="scrimTextPrimary" decorative />
          </View>
        )}
      </View>

      {/* Metadata below image — flat, no card shell. Card text stack:
          price first (the deal signal), then title — Depop/eBay rhythm. */}
      <View style={styles.metaRow}>
        <Reanimated.Text
          entering={enter}
          numberOfLines={1}
          style={styles.priceText}
        >
          {price}
        </Reanimated.Text>
        <Reanimated.Text
          entering={enter}
          numberOfLines={2}
          style={styles.titleText}
        >
          {title}
        </Reanimated.Text>
      </View>

      {sellerName && (
        <Reanimated.Text entering={enter} numberOfLines={1} style={styles.sellerText}>
          {sellerName}
        </Reanimated.Text>
      )}

      {condition && (
        <View style={styles.conditionPill}>
          <Reanimated.Text entering={enter} style={styles.conditionText}>
            {condition}
          </Reanimated.Text>
        </View>
      )}
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  root: {
    marginBottom: Space.md },
  imageWrap: {
    // Canonical product-media radius: Radius.xl (16pt) — one tile shape
    // across feed, browse grid and flagship card (Pinterest LEGO grammar).
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  saveBtn: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  videoBadge: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full },
  metaRow: {
    marginTop: Space.xs,
    gap: Space.xxs },
  titleText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing },
  // One grid-price role: priceGrid (15/600) with the shared tabular fragment —
  // the same price grammar the discovery tile ships.
  priceText: {
    fontSize: TypographyV2.priceGrid.size,
    lineHeight: TypographyV2.priceGrid.lineHeight,
    fontFamily: TypographyV2.priceGrid.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.priceGrid.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT },
  sellerText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary,
    marginTop: Space.xxs },
  conditionPill: {
    alignSelf: 'flex-start',
    marginTop: Space.xs,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  conditionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textSecondary } });
