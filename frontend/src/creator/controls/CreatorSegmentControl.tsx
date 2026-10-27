/**
 * CreatorSegmentControl — segmented control with sliding indicator.
 *
 * Features:
 *   - Sliding indicator with spring physics (damping 22, stiffness 180 —
 *     "entrance" config per AGENTS.md §27.3)
 *   - Selection haptic on change
 *   - Content crossfade on change
 *   - 36pt height
 *   - Equal-width segments
 *   - Optional glyphs per segment
 *   - Reduced-motion: instant indicator, no crossfade
 *
 * Design references:
 *   - 05_ICONS_BUTTONS_CONTROL_CRAFT.md §2 (CreatorSegmentControl)
 *   - AGENTS.md §17 (animated segment indicators with spring physics)
 *   - AGENTS.md §27.3 (entrance spring config: damping 22, stiffness 180)
 *   - AGENTS.md §27.9 (tab switch: sliding indicator + selection haptic + crossfade)
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Pressable, View, Text, type LayoutChangeEvent } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';

import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from './CreatorGlyph';
import { AppIcon } from '../../components/common/AppIcon';
import { Control, HitSlop, PressScale, Radius, Space, Stroke, IconGrammar } from '../../theme/designTokens';
import { Motion, REDUCED_SPRING } from '../../theme/motionTokens';
import { FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';

// ── Constants ────────────────────────────────────────────────────────

const HEIGHT = Control.chrome;
const INDICATOR_PADDING = 3;

// ── Types ────────────────────────────────────────────────────────────

export interface SegmentOption {
  label: string;
  value: string;
  /** Optional creator glyph. */
  glyph?: CreatorGlyphName;
  /** Optional Ionicons icon name. */
  icon?: string;
}

export interface CreatorSegmentControlProps {
  /** Segment definitions. */
  segments: SegmentOption[];
  /** Currently selected value. */
  value: string;
  /** Called when the selected segment changes. */
  onChange: (value: string) => void;
  /** Test ID. */
  testID?: string;
}

// ── Component ────────────────────────────────────────────────────────

export function CreatorSegmentControl({
  segments,
  value,
  onChange,
  testID,
}: CreatorSegmentControlProps): React.ReactElement {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();

  const [containerWidth, setContainerWidth] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Track which segment is active via shared value for UI-thread animation
  const activeIndexSV = useSharedValue(0);
  const contentOpacitySV = useSharedValue(1);

  const springConfig = reduceMotion ? REDUCED_SPRING : Motion.spring.entrance;

  // Update selected index when value changes
  useEffect(() => {
    const idx = segments.findIndex((s) => s.value === value);
    if (idx >= 0 && idx !== selectedIndex) {
      setSelectedIndex(idx);
      activeIndexSV.value = reduceMotion ? idx : withSpring(idx, springConfig);
      // Content crossfade
      if (reduceMotion) {
        contentOpacitySV.value = 1;
      } else {
        contentOpacitySV.value = withTiming(0, {
          duration: Motion.duration.fast / 2,
          easing: Motion.easing.exit,
        }, () => {
          contentOpacitySV.value = withTiming(1, {
            duration: Motion.duration.fast / 2,
            easing: Motion.easing.entrance,
          });
        });
      }
    }
  }, [value, segments, selectedIndex, reduceMotion, springConfig, activeIndexSV, contentOpacitySV]);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    setContainerWidth(e.nativeEvent.layout.width);
  }, []);

  const handleSelect = useCallback(
    (index: number, segmentValue: string) => {
      if (segmentValue === value) return;
      haptic.selection();
      onChange(segmentValue);
    },
    [value, haptic, onChange],
  );

  // Segment width (equal-width segments)
  const segmentWidth = containerWidth > 0 ? containerWidth / segments.length : 0;

  // Sliding indicator animated style
  const indicatorStyle = useAnimatedStyle(() => {
    const x = activeIndexSV.value * segmentWidth;
    return {
      transform: [{ translateX: x }],
      width: segmentWidth,
    };
  });

  // Content crossfade
  const contentStyle = useAnimatedStyle(() => ({
    opacity: contentOpacitySV.value,
  }));

  if (segments.length === 0) {
    return <View style={[styles.container, { backgroundColor: colors.surfaceAlt, borderRadius: Radius.md }]} />;
  }

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surfaceAlt, borderRadius: Radius.md },
      ]}
      onLayout={handleLayout}
      accessibilityRole="tablist"
      testID={testID}
    >
      {/* Sliding indicator */}
      {containerWidth > 0 && (
        <Reanimated.View
          style={[
            styles.indicator,
            {
              backgroundColor: colors.surfaceElevated,
              borderRadius: Radius.md - INDICATOR_PADDING,
            },
            indicatorStyle,
          ]}
          pointerEvents="none"
        />
      )}

      {/* Segments */}
      <View style={styles.segmentsRow}>
        {segments.map((segment, index) => {
          const isActive = index === selectedIndex;
          return (
            <SegmentButton
              key={segment.value}
              segment={segment}
              isActive={isActive}
              colors={colors}
              onPress={() => handleSelect(index, segment.value)}
            >
              <Reanimated.View style={[styles.segmentContent, contentStyle]}>
                {segment.glyph && (
                  <CreatorGlyph
                    name={segment.glyph}
                    size={IconGrammar.metadata}
                    colorRole={isActive ? 'default' : 'subtle'}
                    strokeWidth={IONICONS_MATCH_STROKE}
                  />
                )}
                {segment.icon && !segment.glyph && (
                  <AppIcon
                    name={segment.icon}
                    size={IconGrammar.metadata}
                    colorRole={isActive ? 'default' : 'subtle'}
                    decorative
                  />
                )}
                <Text
                  style={[
                    styles.segmentLabel,
                    {
                      color: isActive ? colors.textPrimary : colors.textSecondary,
                      fontFamily: isActive ? FontFamily.semibold : FontFamily.regular,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {segment.label}
                </Text>
              </Reanimated.View>
            </SegmentButton>
          );
        })}
      </View>
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

interface SegmentButtonProps {
  segment: SegmentOption;
  isActive: boolean;
  colors: ThemeColors;
  onPress: () => void;
  children: React.ReactNode;
}

function SegmentButton({ segment, isActive, colors, onPress, children }: SegmentButtonProps) {
  const reduceMotion = useReducedMotion();
  const pressedSV = useSharedValue(0);
  const [focused, setFocused] = useState(false);
  const springConfig = reduceMotion ? REDUCED_SPRING : Motion.spring.tap;

  const handlePressIn = useCallback(() => {
    pressedSV.value = withSpring(1, springConfig);
  }, [pressedSV, springConfig]);

  const handlePressOut = useCallback(() => {
    pressedSV.value = withSpring(0, springConfig);
  }, [pressedSV, springConfig]);

  const pressedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - PressScale.tap) * pressedSV.value }],
  }));

  return (
    <Pressable
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="tab"
      accessibilityLabel={segment.label}
      accessibilityHint="Switches to this segment"
      accessibilityState={{ selected: isActive }}
      style={[
        styles.segment,
        focused && { borderColor: colors.brand, borderWidth: Stroke.emphasis },
      ]}
      // The 36pt chrome band is shared with surrounding editor chrome. Keep the
      // band drawn at 36pt and grow its vertical touch area symmetrically:
      // 36 + HitSlop.chrome(6) + HitSlop.chrome(6) = 48pt.
      hitSlop={{ top: HitSlop.chrome, bottom: HitSlop.chrome }}
    >
      <Reanimated.View style={pressedStyle}>{children}</Reanimated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    height: HEIGHT,
    position: 'relative',
    padding: INDICATOR_PADDING,
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: INDICATOR_PADDING,
    bottom: INDICATOR_PADDING,
    left: INDICATOR_PADDING,
  },
  segmentsRow: {
    flexDirection: 'row',
    flex: 1,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  segmentLabel: {
    fontSize: TypographyV2.captionElevated.size,
    letterSpacing: 0,
  },
});

export default CreatorSegmentControl;
