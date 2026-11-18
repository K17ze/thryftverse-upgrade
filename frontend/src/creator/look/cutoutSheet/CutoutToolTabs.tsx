/**
 * CutoutToolTabs — the trace-toolbar tab row of CreatorCutoutSheet:
 * text-only Trace/Erase tabs with the spring-animated underline
 * indicator. Extracted verbatim from CreatorCutoutSheet.tsx.
 */
import React from 'react';
import { View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import Reanimated, { type SharedValue, type AnimatedStyle } from 'react-native-reanimated';
import { IconGrammar } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { Tool } from './cutoutSheetShared';
import { styles } from './cutoutSheetStyles';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface CutoutToolTabsProps {
  tool: Tool;
  colors: ThemeColors;
  toolTabLayouts: React.MutableRefObject<Map<Tool, { x: number; width: number }>>;
  toolUnderlineXSV: SharedValue<number>;
  toolUnderlineWSV: SharedValue<number>;
  toolUnderlineStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  onToolSwitch: (tool: Tool) => void;
}

export function CutoutToolTabs({
  tool,
  colors,
  toolTabLayouts,
  toolUnderlineXSV,
  toolUnderlineWSV,
  toolUnderlineStyle,
  onToolSwitch }: CutoutToolTabsProps) {
  const { t } = useAppTranslation('creator');
  return (
    /* Tool selector — text-only tabs with spring underline */
    <View style={styles.toolSelectorRow}>
      <AnimatedPressable
        onPress={() => onToolSwitch('scissors')}
        onLayout={(e) => {
          toolTabLayouts.current.set('scissors', {
            x: e.nativeEvent.layout.x,
            width: e.nativeEvent.layout.width });
          if (tool === 'scissors') {
            toolUnderlineXSV.value = e.nativeEvent.layout.x;
            toolUnderlineWSV.value = e.nativeEvent.layout.width;
          }
        }}
        style={styles.toolSelectorBtn}
        accessibilityLabel={t('cutoutSheet.traceToolA11y')}
        accessibilityHint={t('cutoutSheet.traceToolHint')}
        accessibilityRole="button"
        accessibilityState={{ selected: tool === 'scissors' }}
      >
        <CreatorGlyph
          name="cutout"
          size={IconGrammar.standard}
          color={tool === 'scissors' ? colors.brand : colors.textSecondary}
        />
        <Text style={[styles.toolSelectorLabel, { color: tool === 'scissors' ? colors.brand : colors.textSecondary }]}>
          {t('cutoutSheet.trace')}
        </Text>
      </AnimatedPressable>
      <AnimatedPressable
        onPress={() => onToolSwitch('eraser')}
        onLayout={(e) => {
          toolTabLayouts.current.set('eraser', {
            x: e.nativeEvent.layout.x,
            width: e.nativeEvent.layout.width });
          if (tool === 'eraser') {
            toolUnderlineXSV.value = e.nativeEvent.layout.x;
            toolUnderlineWSV.value = e.nativeEvent.layout.width;
          }
        }}
        style={styles.toolSelectorBtn}
        accessibilityLabel={t('cutoutSheet.eraserToolA11y')}
        accessibilityHint={t('cutoutSheet.eraserToolHint')}
        accessibilityRole="button"
        accessibilityState={{ selected: tool === 'eraser' }}
      >
        <CreatorGlyph
          name="eraser"
          size={IconGrammar.standard}
          color={tool === 'eraser' ? colors.brand : colors.textSecondary}
        />
        <Text style={[styles.toolSelectorLabel, { color: tool === 'eraser' ? colors.brand : colors.textSecondary }]}>
          {t('cutoutSheet.erase')}
        </Text>
      </AnimatedPressable>
      {/* Spring-animated underline indicator (brand color, 2pt) */}
      <Reanimated.View
        style={[styles.toolUnderline, toolUnderlineStyle, { backgroundColor: colors.brand }]}
        pointerEvents="none"
      />
    </View>
  );
}
