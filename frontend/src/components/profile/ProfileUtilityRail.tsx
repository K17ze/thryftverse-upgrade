import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

interface UtilityItem {
  icon: string;
  label: string;
  value?: string;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
}

// Item box + snap interval share one geometry so the rail can't drift:
// snap = item width + the gap between items.
const ITEM_WIDTH = Space.xxl + Space.xxl + Space.xs;
const ITEM_SNAP = ITEM_WIDTH + Space.sm;

export function ProfileUtilityRail({ items }: { items: UtilityItem[] }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const scrollRef = React.useRef<ScrollView>(null);

  React.useEffect(() => {
    scrollRef.current?.scrollTo({ x: 0, animated: false });
  }, [items.length]);

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={styles.content}
        decelerationRate="fast"
        snapToInterval={ITEM_SNAP}
        snapToAlignment="start"
      >
        {items.map((item) => {
          // Items with a value (Closet: "5 items", Co-own: "3 assets") get
          // slightly more visual weight — the value uses brandSubtle tint to
          // signal "this tile carries data". Items without values stay neutral.
          const hasValue = Boolean(item.value);
          return (
          <AnimatedPressable
            key={item.label}
            style={styles.item}
            onPress={item.onPress}
            activeOpacity={0.68}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
            accessibilityHint={item.accessibilityHint}
          >
            <AppIcon name={item.icon} size="md" color={hasValue ? 'brand' : 'textPrimary'} decorative />
            <Text style={styles.label} numberOfLines={1}>
              {item.label}
            </Text>
            {item.value ? (
              <Text style={[styles.value, hasValue && styles.valueWithData]} numberOfLines={1}>
                {item.value}
              </Text>
            ) : (
              <View style={styles.valuePlaceholder} />
            )}
          </AnimatedPressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  content: {
    paddingHorizontal: Space.md,
    gap: Space.sm },
  item: {
    width: ITEM_WIDTH,
    minHeight: Space.xxl + Space.xxl - Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xsSm },
  label: {
    color: colors.textPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  value: {
    color: colors.textMuted,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  valueWithData: {
    color: colors.brand,
    fontFamily: Typography.family.semibold },
  valuePlaceholder: {
    height: Space.smMd } });
}
