/**
 * textEditorTabs — underline-animated tab bars for TextEditorSheet.
 *
 * Extracted from TextEditorSheet.tsx (pure extraction, zero behavior change):
 *   - AlignmentTabBar: fixed 3-up alignment row (left / center / right)
 *   - AnimationTabBar: horizontal scrolling animation selector
 *
 * Both bars report their item layouts via onLayout so the parent-owned
 * Animated.Values can spring the underline indicator to the active tab.
 */
import React, { type RefObject } from 'react';
import {
  Animated,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import { Control, HitSlop, IconGrammar } from '../../../theme/designTokens';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { useEditorStyles } from './textEditorStyles';
import { AnimationSwatch } from './textAnimationSwatch';
import { karaokeAccentColor } from '../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorColor } from '../../color';
import { colorToRgba } from './textEditorShared';
import {
  ALIGNMENTS,
  ANIMATIONS,
  type AlignmentKey,
  type AnimationKey,
  type AnimateUnderline,
  type TabLayout } from './textEditorShared';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── AlignmentTabBar ───────────────────────────────────────────────────

export interface AlignmentTabBarProps {
  alignment: AlignmentKey;
  onSelect: (key: AlignmentKey) => void;
  layouts: RefObject<TabLayout[]>;
  underlineLeft: Animated.Value;
  underlineWidth: Animated.Value;
  animateUnderline: AnimateUnderline;
  colors: ThemeColors;
}

export function AlignmentTabBar({
  alignment,
  onSelect,
  layouts,
  underlineLeft,
  underlineWidth,
  animateUnderline,
  colors }: AlignmentTabBarProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const styles = useEditorStyles(colors);

  return (
    <View style={styles.tabBar}>
      {ALIGNMENTS.map((a, i) => {
        const isActive = alignment === a.key;
        return (
          <AnimatedPressable
            key={a.key}
            onPress={() => { haptic.selection(); onSelect(a.key); }}
            style={styles.tabItem}
            accessibilityLabel={t(a.labelKey)}
            accessibilityHint={t('text.alignHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            // tabItem draws a full Control.row box (48pt, flex:1 wide) — the
            // derivation states the box; the remainder is 0, and real slop
            // would only bleed into the adjacent tabs.
            hitSlop={HitSlop.around(Control.row)}
            onLayout={(e) => {
              layouts.current[i] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width };
              if (isActive) {
                animateUnderline(layouts.current, underlineLeft, underlineWidth, i);
              }
            }}
          >
            <CreatorGlyph name={a.glyph} size={IconGrammar.metadata} color={isActive ? colors.brand : colors.textSecondary} selected={isActive} />
          </AnimatedPressable>
        );
      })}
      <Animated.View
        style={[
          styles.tabUnderline,
          { left: underlineLeft, width: underlineWidth },
        ]}
      />
    </View>
  );
}

// ── AnimationTabBar ───────────────────────────────────────────────────

export interface AnimationTabBarProps {
  animation: AnimationKey;
  onSelect: (key: AnimationKey) => void;
  layouts: RefObject<TabLayout[]>;
  underlineLeft: Animated.Value;
  underlineWidth: Animated.Value;
  animateUnderline: AnimateUnderline;
  /** The fill the swatches animate in — the colour the user picked. */
  fillColor: CreatorColor;
  colors: ThemeColors;
}

export function AnimationTabBar({
  animation,
  onSelect,
  layouts,
  underlineLeft,
  underlineWidth,
  animateUnderline,
  fillColor,
  colors }: AnimationTabBarProps) {
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const styles = useEditorStyles(colors);
  /* Every tile is a REAL animated preview — the swatch runs the same
   * curve family the canvas driver plays, tinted by the user's fill. */
  const swatchColor = colorToRgba(fillColor);
  const swatchAccent = colorToRgba(karaokeAccentColor(fillColor));

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.animContent}>
      {ANIMATIONS.map((a, i) => {
        const isActive = animation === a.key;
        return (
          <View
            key={a.key}
            onLayout={(e) => {
              layouts.current[i] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width };
              if (isActive) {
                animateUnderline(layouts.current, underlineLeft, underlineWidth, i);
              }
            }}
          >
            <AnimatedPressable
              onPress={() => { haptic.selection(); onSelect(a.key); }}
              style={styles.animTab}
              accessibilityLabel={t('text.animationA11y', { name: t(a.labelKey) })}
              accessibilityHint={t('text.animationApplyHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
            >
              <AnimationSwatch
                id={a.key}
                color={swatchColor}
                accentColor={swatchAccent}
              />
              <Text
                style={[
                  styles.animTabLabel,
                  { color: isActive ? colors.brand : colors.textSecondary },
                ]}
              >
                {t(a.labelKey)}
              </Text>
            </AnimatedPressable>
          </View>
        );
      })}
      <Animated.View
        style={[
          styles.tabUnderline,
          { left: underlineLeft, width: underlineWidth },
        ]}
      />
    </ScrollView>
  );
}
