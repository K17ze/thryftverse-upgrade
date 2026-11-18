/**
 * BackgroundTypeTabs — the type-tab row of BackgroundSheet: text-only
 * Solid/Gradient/Image/Blurred tabs with the spring-animated underline
 * indicator. Extracted verbatim from BackgroundSheet.tsx.
 */
import React from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { type SharedValue, type AnimatedStyle } from 'react-native-reanimated';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { CreatorBackground } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { typeChips, type BgType } from './backgroundSheetShared';
import type { createStyles } from './backgroundSheetStyles';

interface BackgroundTypeTabsProps {
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  activeType: CreatorBackground['type'];
  typeTabLayouts: React.MutableRefObject<Map<BgType, { x: number; width: number }>>;
  typeUnderlineXSV: SharedValue<number>;
  typeUnderlineWSV: SharedValue<number>;
  typeUnderlineStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  onTypeSelect: (type: BgType) => void;
}

export function BackgroundTypeTabs({
  styles,
  colors,
  activeType,
  typeTabLayouts,
  typeUnderlineXSV,
  typeUnderlineWSV,
  typeUnderlineStyle,
  onTypeSelect }: BackgroundTypeTabsProps) {
  const { t } = useAppTranslation('creator');
  const chips = typeChips((key) => t(key as never));
  return (
    /* Type tabs — text-only with spring-animated underline */
    <View style={styles.typeTabRow}>
      {chips.map((chip) => {
        const isActive = activeType === chip.id;
        return (
          <AnimatedPressable
            key={chip.id}
            onPress={() => onTypeSelect(chip.id)}
            onLayout={(e) => {
              typeTabLayouts.current.set(chip.id, {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width });
              if (activeType === chip.id) {
                typeUnderlineXSV.value = e.nativeEvent.layout.x;
                typeUnderlineWSV.value = e.nativeEvent.layout.width;
              }
            }}
            style={styles.typeTab}
            accessibilityLabel={isActive
              ? t('look.background.typeTabSelectedA11y', { label: chip.label })
              : t('look.background.typeTabA11y', { label: chip.label })}
            accessibilityHint={t('look.background.typeTabHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
          >
            <Text
              style={[
                styles.typeTabLabel,
                { color: isActive ? colors.brand : colors.textSecondary },
              ]}
            >
              {chip.label}
            </Text>
          </AnimatedPressable>
        );
      })}
      {/* Spring-animated underline indicator (brand color, 2pt) */}
      <Reanimated.View
        style={[styles.typeUnderline, typeUnderlineStyle, { backgroundColor: colors.brand }]}
        pointerEvents="none"
      />
    </View>
  );
}
