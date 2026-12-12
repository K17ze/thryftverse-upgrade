import React from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CommerceLayout, FieldGeometry, FontFamily, LetterSpacing, PressScale, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { CachedImage } from '../CachedImage';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';

export type RelatedItemMode = 'standard' | 'auction' | 'co_own';

export interface RelatedItem {
  id: string;
  title: string;
  imageUrl?: string | null;
  priceText: string;
  badgeText?: string;
  badgeColor?: string;
  metaText?: string;
  mode?: RelatedItemMode;
  countdownText?: string;
  stateText?: string;
  availableUnits?: number;
  totalUnits?: number;
  marketMoveText?: string;
  conditionText?: string;
  sizeText?: string;
}

export interface CommerceRelatedRailProps {
  label: string;
  items: RelatedItem[];
  onPressItem: (id: string) => void;
}

export function CommerceRelatedRail({
  label,
  items,
  onPressItem }: CommerceRelatedRailProps) {
  const { colors } = useAppTheme();
  const { t: tCoOwn } = useAppTranslation('coOwn');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (items.length === 0) return null;

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {items.map((item) => {
          const mode = item.mode ?? 'standard';
          return (
            <Pressable
              key={item.id}
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              onPress={() => onPressItem(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}, ${item.priceText}${item.badgeText ? `, ${item.badgeText}` : ''}`}
            >
              {item.imageUrl ? (
                <CachedImage
                  uri={item.imageUrl}
                  style={styles.cardImage}
                  containerStyle={styles.cardImageContainer}
                  contentFit="cover"
                />
              ) : (
                <ImageEmptyGraphic
                  icon={(mode === 'auction' ? 'trophy-outline' : 'bag-handle-outline') as keyof typeof Ionicons.glyphMap}
                  style={[styles.cardImage, styles.cardImageContainer]}
                />
              )}

              {item.badgeText ? (
                <View style={[styles.badge, item.badgeColor ? { backgroundColor: item.badgeColor } : null]}>
                  <Text style={styles.badgeText}>{item.badgeText}</Text>
                </View>
              ) : null}

              <View style={styles.cardBody}>
                <Text style={[styles.cardTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                  {item.title}
                </Text>

                <Text style={[styles.cardPrice, { color: colors.textPrimary }]}>{item.priceText}</Text>

                {item.sizeText && mode !== 'standard' ? (
                  <Text style={[styles.cardSize, { color: colors.textMuted }]}>{item.sizeText}</Text>
                ) : null}

                {mode === 'auction' ? (
                  <>
                    {item.stateText ? (
                      <Text style={[styles.cardMeta, styles.cardMetaStrong, { color: colors.textSecondary }]}>
                        {item.stateText}
                      </Text>
                    ) : null}
                    {item.countdownText ? (
                      <Text style={[styles.cardMeta, { color: colors.dangerText }]}>{item.countdownText}</Text>
                    ) : null}
                  </>
                ) : mode === 'co_own' ? (
                  <>
                    {item.availableUnits != null && item.totalUnits != null ? (
                      <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
                        {item.availableUnits}/{item.totalUnits} {tCoOwn('detail.related.unitsAvailable')}
                      </Text>
                    ) : null}
                    {item.marketMoveText ? (
                      <Text style={[styles.cardMeta, styles.cardMetaStrong, { color: colors.textSecondary }]}>
                        {item.marketMoveText}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  item.sizeText || item.conditionText ? (
                    <Text style={[styles.cardMeta, { color: colors.textMuted }]}>
                      {[item.sizeText, item.conditionText].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null
                )}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginTop: Space.xl },
  label: {
    paddingHorizontal: Space.md,
    marginBottom: Space.md,
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
 },
  scrollContent: {
    paddingHorizontal: Space.md,
    gap: Space.smMd },
  card: {
    width: CommerceLayout.relatedCardWidth },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.gentle }] },
  cardImage: {
    width: '100%',
    height: CommerceLayout.relatedCardImageHeight },
  cardImageContainer: {
    width: '100%',
    height: CommerceLayout.relatedCardImageHeight,
    borderRadius: Radius.lg,
    overflow: 'hidden' },
  cardImagePlaceholder: {
    width: '100%',
    height: CommerceLayout.relatedCardImageHeight,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    maxWidth: 126,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.md },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.scrimTextPrimary,
 },
  cardBody: {
    paddingTop: Space.sm },
  cardTitle: {
    // Two lines of meta, exactly what numberOfLines={2} above allows. The 36 this carried was four points more
    // than two lines of this type, so a one-line title sat in a two-line hole and the rail missed its grid.
    minHeight: FieldGeometry.text(2, TypographyV2.meta),
    marginBottom: Space.xs,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  cardPrice: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  cardSize: {
    marginTop: Space.xxs,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  cardMeta: {
    marginTop: Space.xxs,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular },
  cardMetaStrong: {
    fontFamily: FontFamily.semibold } });
