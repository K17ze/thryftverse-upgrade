import React from 'react';
import {
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { withAlpha } from '../poster/shared/colorUtils';

export interface CoOwnMarketHighlight {
  id: string;
  imageUri?: string | null;
  title: string;
  categoryLabel: string;
  unitPriceLabel: string;
  localReferenceLabel: string;
  /** Backend-reported 24h move, preformatted (e.g. "+2.4%"). Rendered in
   * the price row in movement colour; absent when the market reports no
   * 24h move. */
  dayMoveLabel?: string;
  dayMoveDirection?: 'up' | 'down' | 'flat';
  availabilityLabel: string;
  liquidityLabel?: string;
  allocatedPct: number;
  statusLabel: string;
  status: 'open' | 'closed' | 'paused';
  focalPoint?: { x: number; y: number };
}

export interface CoOwnMarketHighlightsCarouselProps {
  items: CoOwnMarketHighlight[];
  onPressItem: (item: CoOwnMarketHighlight) => void;
}

// Match the 16dp leading gutter so the preceding loop item never peeks in
// from the left; only the next market is used as the directional affordance.
const GAP = 16;

export function CoOwnMarketHighlightsCarousel({
  items,
  onPressItem,
}: CoOwnMarketHighlightsCarouselProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const cardWidth = Math.round(Math.min(width * 0.84, 372));
  const cardHeight = Math.round(Math.min(240, Math.max(218, width * 0.58)));
  const interval = cardWidth + GAP;
  const isLooping = items.length > 1;
  const loopItems = React.useMemo(
    () => isLooping ? [...items, ...items, ...items] : items,
    [isLooping, items]
  );
  const initialIndex = isLooping ? items.length : 0;
  const listRef = React.useRef<FlatList<CoOwnMarketHighlight>>(null);
  const activeLogicalIndexRef = React.useRef(0);
  const [activeIndex, setActiveIndex] = React.useState(0);

  React.useEffect(() => {
    if (items.length === 0) return;
    const nextIndex = activeLogicalIndexRef.current >= items.length ? 0 : activeLogicalIndexRef.current;
    activeLogicalIndexRef.current = nextIndex;
    setActiveIndex(nextIndex);
    const target = isLooping ? items.length + nextIndex : nextIndex;
    requestAnimationFrame(() => {
      listRef.current?.scrollToIndex({ index: target, animated: false });
    });
  }, [isLooping, items.length]);

  const handleMomentumEnd = React.useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (items.length === 0) return;
    const rawIndex = Math.round(event.nativeEvent.contentOffset.x / interval);
    const logicalIndex = ((rawIndex % items.length) + items.length) % items.length;
    if (logicalIndex !== activeLogicalIndexRef.current) {
      activeLogicalIndexRef.current = logicalIndex;
      setActiveIndex(logicalIndex);
      haptics.selection();
    }

    if (isLooping && (rawIndex < items.length || rawIndex >= items.length * 2)) {
      requestAnimationFrame(() => {
        listRef.current?.scrollToIndex({
          index: items.length + logicalIndex,
          animated: false,
        });
      });
    }
  }, [interval, isLooping, items.length]);

  const renderItem = React.useCallback(({ item }: { item: CoOwnMarketHighlight }) => {
    const statusColor = item.status === 'open'
      ? colors.successText
      : item.status === 'paused'
        ? colors.warningText
        : colors.textMuted;
    // Scrim-safe delta colours — coownUp/coownDown are canvas tokens that
    // fail AA on the dark media scrim in light theme.
    const moveColor = item.dayMoveDirection === 'up'
      ? colors.scrimDeltaPositive
      : item.dayMoveDirection === 'down'
        ? colors.scrimDeltaNegative
        : colors.scrimTextSecondary;

    return (
      <AnimatedPressable
        onPress={() => onPressItem(item)}
        style={[styles.card, { width: cardWidth, height: cardHeight, backgroundColor: colors.surface }]}
        scaleValue={0.985}
        activeOpacity={0.96}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${item.unitPriceLabel} per unit, ${item.localReferenceLabel}${item.dayMoveLabel ? `, ${item.dayMoveLabel} in 24 hours` : ''}, ${item.availabilityLabel}, ${item.liquidityLabel ?? 'Liquidity unavailable'}, ${item.statusLabel}`}
        accessibilityHint="Opens this market"
      >
        <CachedImage
          uri={item.imageUri ?? ''}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={Motion.transitions.mediaLoad.duration}
          priority="high"
          emptyLabel={`${item.categoryLabel} · ${item.title}`}
          emptyIcon="diamond-outline"
          focalPoint={item.focalPoint}
        />
        {/* Media scrim — alpha channels on colors.shadow, the theme's scrim
            base, which stays dark-on-image in both themes. The Gradients
            export has no scrim ramp, so the stops are built here from the
            token rather than from literal rgba values; withAlpha keeps the
            exact '00'/'33'/'C7' stops without hex-alpha string concat. */}
        <LinearGradient
          colors={[
            withAlpha(colors.shadow, 0),
            withAlpha(colors.shadow, 0.2),
            withAlpha(colors.shadow, 0.78),
          ]}
          locations={[0.35, 0.58, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.statusBadge}>
          <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
          <Text style={styles.statusText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{item.statusLabel}</Text>
        </View>
        <View style={styles.content}>
          <Text style={styles.category} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{item.categoryLabel}</Text>
          <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.25}>{item.title}</Text>
          <View style={styles.priceRow}>
            <Text style={styles.price} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.86} maxFontSizeMultiplier={1.25}>{item.unitPriceLabel}</Text>
            <Text style={styles.localReference} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.86} maxFontSizeMultiplier={1.25}>{item.localReferenceLabel}</Text>
            {item.dayMoveLabel ? (
              <View style={styles.moveGroup}>
                <AppIcon
                  name={item.dayMoveDirection === 'up' ? 'arrow-up' : item.dayMoveDirection === 'down' ? 'arrow-down' : 'remove'}
                  variant="filled"
                  size="micro"
                  color={moveColor}
                  decorative
                />
                <Text style={[styles.moveText, { color: moveColor }]} numberOfLines={1} maxFontSizeMultiplier={1.25}>{item.dayMoveLabel}</Text>
              </View>
            ) : null}
          </View>
          <View style={styles.footerRow}>
            <View style={styles.availabilityGroup}>
              <Text style={styles.availability} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{item.availabilityLabel}</Text>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, item.allocatedPct))}%` }]} />
              </View>
            </View>
            <View style={styles.marketAction}>
              <Text style={styles.marketActionText} maxFontSizeMultiplier={1.25}>View market</Text>
              <AppIcon concept="forward" variant="filled" size="xs" color="scrimTextPrimary" decorative />
            </View>
          </View>
          {item.liquidityLabel ? <Text style={styles.liquidity} numberOfLines={1} maxFontSizeMultiplier={1.2}>{item.liquidityLabel}</Text> : null}
        </View>
      </AnimatedPressable>
    );
  }, [cardHeight, cardWidth, colors, onPressItem]);

  if (items.length === 0) return null;

  return (
    <View accessibilityLabel="Market highlights carousel">
      <FlatList
        ref={listRef}
        data={loopItems}
        renderItem={renderItem}
        horizontal
        initialScrollIndex={initialIndex}
        keyExtractor={(item, index) => `${item.id}-${index}`}
        getItemLayout={(_, index) => ({ length: interval, offset: interval * index, index })}
        contentContainerStyle={styles.contentContainer}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        showsHorizontalScrollIndicator={false}
        snapToInterval={interval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        onMomentumScrollEnd={handleMomentumEnd}
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({ offset: interval * index, animated: false });
        }}
        removeClippedSubviews
        initialNumToRender={Math.min(loopItems.length, 5)}
        windowSize={5}
      />
      <View style={styles.indicatorRow}>
        <Text style={[styles.indicatorText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {activeIndex + 1} of {items.length}
        </Text>
        {items.length > 1 ? (
          <View style={styles.dots}>
            {items.map((item, index) => (
              <View
                key={item.id}
                style={[
                  styles.dot,
                  { backgroundColor: index === activeIndex ? colors.textPrimary : colors.border },
                  index === activeIndex && styles.activeDot,
                ]}
              />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  contentContainer: {
    paddingHorizontal: Space.md,
  },
  separator: {
    width: GAP,
  },
  card: {
    borderRadius: Radius.xl,
    overflow: 'hidden',
    position: 'relative',
  },
  statusBadge: {
    position: 'absolute',
    top: Space.sm,
    left: Space.sm,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  statusText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  content: {
    position: 'absolute',
    left: Space.md,
    right: Space.md,
    bottom: Space.md,
    gap: Space.xs,
  },
  category: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  title: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    maxWidth: '92%',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.sm,
    minWidth: 0,
  },
  price: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  localReference: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  moveGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    flexShrink: 0,
  },
  moveText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: Space.md,
    marginTop: Space.xs,
  },
  availabilityGroup: {
    flex: 1,
    gap: Space.xs,
    minWidth: 0,
  },
  availability: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  liquidity: {
    color: colors.scrimTextSecondary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  progressTrack: {
    height: 2,
    borderRadius: Radius.full,
    overflow: 'hidden',
    backgroundColor: colors.glassBorder,
  },
  progressFill: {
    height: 2,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary,
  },
  marketAction: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingLeft: Space.sm,
  },
  marketActionText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  indicatorRow: {
    height: 28,
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  indicatorText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: Radius.sm,
  },
  activeDot: {
    width: 12,
  },
});
