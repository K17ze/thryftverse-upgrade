import React from 'react';
import { View, Text, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';

// ── Types ────────────────────────────────────────────────────────────────────

export interface CuratedCollection {
  id: string;
  title: string;
  subtitle: string;
  coverImage: string;
  itemCount: number;
  curatorName?: string;
  accentColor?: string;
}

export interface CuratedCollectionsRailProps {
  collections: CuratedCollection[];
  onOpenCollection: (collectionId: string) => void;
  onSeeAll?: () => void;
}

// ── Component ────────────────────────────────────────────────────────────────

export function CuratedCollectionsRail({
  collections,
  onOpenCollection,
  onSeeAll }: CuratedCollectionsRailProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const cardWidth = Math.min(320, Math.max(272, width - Space.md * 3));

  if (collections.length === 0) return null;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.kicker}>Curated by Thryftverse</Text>
        {onSeeAll && (
          <AnimatedPressable
            style={styles.seeAllButton}
            onPress={onSeeAll}
            activeOpacity={0.72}
            scaleValue={0.98}
            accessibilityRole="button"
            accessibilityLabel="See all curated collections"
          >
            <Text style={styles.seeAllText}>See all</Text>
            <AppIcon concept="forward" variant="filled" size="sm" color="textPrimary" decorative />
          </AnimatedPressable>
        )}
      </View>

      <View style={styles.titleRow}>
        <Text style={styles.title}>Editorial collections</Text>
        <Text style={styles.subtitle}>
          Hand-picked selections from our styling team
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={cardWidth + Space.sm}
        snapToAlignment="start"
        contentContainerStyle={styles.rail}
        accessibilityRole="list"
      >
        {collections.map((collection) => (
          <CollectionCard
            key={collection.id}
            collection={collection}
            width={cardWidth}
            colors={colors}
            styles={styles}
            onPress={() => onOpenCollection(collection.id)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

// ── Collection card ──────────────────────────────────────────────────────────

function CollectionCard({
  collection,
  width,
  colors,
  styles,
  onPress }: {
  collection: CuratedCollection;
  width: number;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: () => void;
}) {
  const accent = collection.accentColor ?? colors.brand;

  return (
    <AnimatedPressable
      style={[styles.card, { width }]}
      onPress={onPress}
      activeOpacity={0.9}
      scaleValue={0.98}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={`${collection.title}. ${collection.subtitle}. ${collection.itemCount} items${collection.curatorName ? `, curated by ${collection.curatorName}` : ''}`}
    >
      <View style={styles.cardMedia}>
        {collection.coverImage.trim().length > 0 ? (
          <CachedImage
            uri={collection.coverImage}
            style={styles.cardImage}
            containerStyle={styles.cardImageContainer}
            contentFit="cover"
          />
        ) : (
          <View style={styles.cardMediaFallback}>
            <View style={styles.fallbackMonogram}>
              <Text style={styles.fallbackMonogramText}>
                {collection.title
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((word) => word[0])
                  .join('')
                  .toUpperCase()}
              </Text>
            </View>
          </View>
        )}
        {/* TODO: Replace runtime accent color hex-alpha with theme token when color source is staticized */}
        <View style={[styles.cardMediaTint, { backgroundColor: `${accent}0A` }]} />
        <View style={styles.cardItemCountBadge}>
          <Text style={styles.cardItemCountBadgeText}>
            {collection.itemCount} {collection.itemCount === 1 ? 'piece' : 'pieces'}
          </Text>
        </View>
      </View>
      <View style={styles.cardContent}>
        <View style={styles.cardCopy}>
          <Text style={styles.cardKicker}>Collection</Text>
          <Text style={styles.cardTitle} numberOfLines={1}>{collection.title}</Text>
          <Text style={styles.cardSubtitle} numberOfLines={2}>{collection.subtitle}</Text>
        </View>
        <View style={styles.cardOpenIcon}>
          <AppIcon concept="forward" variant="filled" size={17} color="textPrimary" decorative />
        </View>
      </View>
    </AnimatedPressable>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    marginTop: Space.lg,
    marginBottom: Space.lg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    marginBottom: Space.xs },
  kicker: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: 0.8,
    textTransform: 'uppercase' },
  seeAllButton: {
    minHeight: Control.row,
    paddingLeft: Space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  seeAllText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  titleRow: {
    paddingHorizontal: Space.md,
    marginBottom: Space.md,
    gap: Space.xs },
  title: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  rail: {
    paddingHorizontal: Space.md,
    paddingRight: Space.md * 2,
    gap: Space.sm },
  card: {
    flexShrink: 0,
    flexDirection: 'row',
    minHeight: 148,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  cardMedia: {
    width: 116,
    minHeight: 148,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.surfaceAlt },
  cardImageContainer: {
    width: '100%',
    height: '100%' },
  cardImage: {
    width: '100%',
    height: '100%' },
  cardMediaFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.md,
    backgroundColor: colors.surfaceAlt },
  fallbackMonogram: {
    width: 42,
    height: 42,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  fallbackMonogramText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary,
    letterSpacing: 0.4 },
  cardMediaTint: {
    ...StyleSheet.absoluteFill },
  cardItemCountBadge: {
    position: 'absolute',
    left: Space.sm,
    bottom: Space.sm,
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay },
  cardItemCountBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.scrimTextPrimary },
  cardContent: {
    flex: 1,
    minWidth: 0,
    padding: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  cardCopy: {
    flex: 1,
    minWidth: 0,
    gap: Space.xs },
  cardKicker: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: 0.6,
    textTransform: 'uppercase' },
  cardTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    letterSpacing: -0.2,
    lineHeight: TypographyV2.sectionTitle.lineHeight },
  cardSubtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  cardOpenIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border } });
}
