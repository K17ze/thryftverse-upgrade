/**
 * MediaPickerTabs — category tab row with the spring underline indicator.
 *
 * Text-only tabs, 2pt brand underline. Each tab records its layout into
 * `tabLayoutsRef` (Partial<Record<MediaCategory, { x, width }>>) so the
 * indicator can spring to the active tab; the 'recent' tab seeds the
 * indicator width on first layout.
 *
 * Extracted from MediaPicker.tsx (pure move — no behavior change).
 */
import React from 'react';
import { View, Text } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue } from 'react-native-reanimated';
import { type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStyles } from './pickerShared';
import { MEDIA_CATEGORIES, type MediaCategory, type TabLayoutsRef } from './mediaPickerTypes';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

export function MediaPickerTabs({
  activeCategory,
  onSelectCategory,
  tabLayoutsRef,
  tabIndicatorXSV,
  tabIndicatorWidthSV,
  colors,
  styles,
  hideVideos = false }: {
  activeCategory: MediaCategory;
  onSelectCategory: (cat: MediaCategory) => void;
  tabLayoutsRef: TabLayoutsRef;
  tabIndicatorXSV: SharedValue<number>;
  tabIndicatorWidthSV: SharedValue<number>;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  hideVideos?: boolean;
}) {
  const { t } = useAppTranslation('creator');
  // ── Tab indicator animated style ─────────────────────────────────
  const tabIndicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tabIndicatorXSV.value }],
    width: tabIndicatorWidthSV.value }));

  return (
    <View style={styles.categoryTabRow}>
      <Reanimated.View
        style={[styles.categoryTabIndicator, { backgroundColor: colors.brand }, tabIndicatorStyle]}
      />
      {MEDIA_CATEGORIES.filter((cat) => !hideVideos || cat.key !== 'videos').map((cat) => {
        const active = activeCategory === cat.key;
        const catLabel = t(cat.labelKey);
        return (
          <AnimatedPressable
            key={cat.key}
            onPress={() => onSelectCategory(cat.key)}
            onLayout={(e) => {
              tabLayoutsRef.current[cat.key] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width };
              // The rule is seeded from whichever tab is ACTIVE, not from
              // 'recent'. Seeding 'recent' unconditionally left the underline at
              // x=0 under Recent while Photos was the active label and filter —
              // a selection indicator contradicting the content it described.
              if (active && tabIndicatorWidthSV.value === 0) {
                tabIndicatorXSV.value = e.nativeEvent.layout.x;
                tabIndicatorWidthSV.value = e.nativeEvent.layout.width;
              }
            }}
            style={styles.categoryTab}
            accessibilityLabel={catLabel}
            accessibilityHint={t('stickers.media.tabHint')}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            
          >
            <Text style={[
              styles.categoryTabLabel,
              { color: active ? colors.textPrimary : colors.textSecondary },
            ]}>
              {catLabel}
            </Text>
          </AnimatedPressable>
        );
      })}
    </View>
  );
}
