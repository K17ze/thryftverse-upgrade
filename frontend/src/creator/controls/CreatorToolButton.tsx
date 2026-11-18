/**
 * CreatorToolButton — the main tool button for the ContextToolRail.
 *
 * Extends CreatorIconButton with:
 *   - Icon + optional label below (11pt, only for ambiguous tools)
 *   - Active state model: when `active` is true, shows selected backplate
 *     + glyph treatment
 *   - `selectedStyle='fill'`: filled backplate with accent
 *   - `selectedStyle='accent'`: accent-colored glyph (no backplate)
 *   - `selectedStyle='indicator'`: small dot indicator below glyph
 *   - Pinned state: small pin indicator in corner
 *   - 48pt hit target
 *   - Press scale 0.97 + light haptic
 *   - One optical weight across both channels: `glyph` is drawn at
 *     IONICONS_MATCH_STROKE, the weight the department declares for a control group
 *     that contains Ionicons-backed siblings (AGENTS.md §4 stroke grammar, §29
 *     glyph optical compensation). A rail asks this button for a glyph when it has
 *     one and for an Ionicon when it has none; the tiles must not differ in weight.
 *
 * Design references:
 *   - 05_ICONS_BUTTONS_CONTROL_CRAFT.md §3, §4, §5
 *   - AGENTS.md §4 (Separate hit area from visible shape)
 *   - AGENTS.md §13 (Control quality — selected state uses shape, not color alone)
 *   - AGENTS.md §17 (Motion and interaction)
 */
import React, { useCallback } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from './CreatorGlyph';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Control, PressScale, Radius, Space, HitSlop } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { ScrimChrome } from '../shared/scrimChrome';

// ── Constants ────────────────────────────────────────────────────────

const HIT_TARGET = HitSlop.target;
const HIT_MIN = Control.hit;
const BACKPLATE_SIZE = Control.chromeCompact;
const PRESS_SCALE = PressScale.tap;
const SELECTED_BACKPLATE_ALPHA = 0.12;
const INDICATOR_DOT_SIZE = 4;
const PIN_SIZE = 6;

// ── Types ────────────────────────────────────────────────────────────

export type SelectedStyle = 'fill' | 'accent' | 'indicator';

export interface CreatorToolButtonProps {
  /** Creator glyph name (custom SVG). Use `icon` for Ionicons. */
  glyph?: CreatorGlyphName;
  /** Ionicons name for universally understood actions. */
  icon?: string;
  /** Optional label below the icon (11pt, only for ambiguous tools). */
  label?: string;
  /** Active/selected state — drives the visual treatment. */
  active?: boolean;
  /** How to show the active state. Default 'fill'. */
  selectedStyle?: SelectedStyle;
  /** Pinned state — shows a small pin indicator in the corner. */
  pinned?: boolean;
  /** Disabled state. */
  disabled?: boolean;
  /** Loading state. */
  loading?: boolean;
  /** Press handler. */
  onPress?: () => void;
  /** Accessibility label (required). */
  accessibilityLabel: string;
  /** Optional accessibility hint. */
  accessibilityHint?: string;
  /** Test ID. */
  testID?: string;
}

// ── Component ────────────────────────────────────────────────────────

export function CreatorToolButton({
  glyph,
  icon,
  label,
  active = false,
  selectedStyle = 'fill',
  pinned = false,
  disabled = false,
  loading = false,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: CreatorToolButtonProps): React.ReactElement {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();

  // Tool buttons float on scrim chrome over media. Keep the role semantic so
  // the same intent remains legible in both light and dark themes.
  const glyphColorRole = active
    ? selectedStyle === 'accent'
      ? 'brand' as const
      : 'scrim' as const
    : 'scrimMuted' as const;

  const handlePress = useCallback(() => {
    // Loading keeps the button inert: disableAnimation suppresses the
    // press spring and this guard suppresses the haptic + callback —
    // matching the previous Pressable disabled={isDisabled} contract.
    if (loading) return;
    haptic.selection();
    onPress?.();
  }, [loading, haptic, onPress]);

  // Backplate only for 'fill' style
  const backplateStyle = useAnimatedStyle(() => {
    const showBackplate = active && selectedStyle === 'fill';
    const target = showBackplate ? SELECTED_BACKPLATE_ALPHA : 0;
    if (reduceMotion) {
      return { opacity: target };
    }
    return {
      opacity: withTiming(target, {
        duration: Motion.duration.fast,
        easing: Motion.easing.entrance,
      }),
    };
  });

  // Indicator dot for 'indicator' style
  const indicatorStyle = useAnimatedStyle(() => {
    const target = active && selectedStyle === 'indicator' ? 1 : 0;
    if (reduceMotion) {
      return { opacity: target };
    }
    return {
      opacity: withTiming(target, {
        duration: Motion.duration.fast,
        easing: Motion.easing.entrance,
      }),
    };
  });

  const isDisabled = disabled || loading;
  const targetSize = Math.max(HIT_TARGET, HIT_MIN);
  const showLabel = label !== undefined && label !== '';

  return (
    <AnimatedPressable
      onPress={handlePress}
      // `disabled` covers the real disabled state only; `loading` uses
      // disableAnimation + the onPress guard so the control stays
      // full-opacity and inert, exactly as before.
      disabled={disabled}
      disableAnimation={loading}
      scaleValue={PRESS_SCALE}
      activeOpacity={1}
      hapticFeedback="none"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        disabled: isDisabled || undefined,
        selected: active || undefined,
      }}
      testID={testID}
      // Disable AnimatedPressable's default 12pt expansion: this control
      // already owns a 48pt target, and extra slop overlaps adjacent tools.
      hitSlop={0}
      style={{
        width: targetSize,
        minHeight: targetSize,
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
      }}
    >
      {/* Selected backplate (fill style only) — 10pt radius glass plate
          (2026 flagship: 4pt square → 10pt rounded, matches IG/Snapchat) */}
      <Reanimated.View
        style={[
          styles.backplate,
          {
            width: BACKPLATE_SIZE,
            height: BACKPLATE_SIZE,
            top: (targetSize - BACKPLATE_SIZE) / 2,
            borderRadius: Radius.plate,
            // Selected plate — translucent white scrim plate (IG/Snap grammar):
            // a filled shape + brand glyph = selection readable by shape, not
            // color alone, and stays authored on any media.
            backgroundColor: ScrimChrome.selectedPlate,
          },
          backplateStyle,
        ]}
        pointerEvents="none"
      />

      {/* Pinned indicator — small pin in top-right corner */}
      {pinned && (
        <View
          style={[
            styles.pin,
            { backgroundColor: colors.brand },
          ]}
          pointerEvents="none"
        />
      )}

      {/* Content: glyph + optional label (pressable carries canonical
          scale/opacity feedback now).
          The two channels of this button are siblings in one control group: a rail
          that has a glyph for a tool draws the department's own noun, and one that
          has no glyph for it draws an Ionicon in the same row (ContextToolRail.tsx:88
          and LookEdgeToolRail.tsx:100 each pass whichever the tool has). A control
          group carries one optical weight, so the custom path is drawn at
          IONICONS_MATCH_STROKE — the same rule CreatorPrimaryButton.tsx:120 and
          CreatorSegmentControl.tsx:188 already hold. The house weight (1.9) belongs
          to a glyph that stands alone, not to a tile in a rail. */}
      <View style={styles.content}>
        {loading ? null : glyph ? (
          <CreatorGlyph
            name={glyph}
            size={IconSize.lg}
            colorRole={glyphColorRole}
            selected={active}
            strokeWidth={IONICONS_MATCH_STROKE}
          />
        ) : icon ? (
          <AppIcon
            name={icon}
            size={IconSize.lg}
            colorRole={glyphColorRole}
            opticalCenter={true}
            accessible={false}
          />
        ) : null}

        {showLabel && (
          <Text
            style={[
              styles.label,
              { color: active ? colors.scrimTextPrimary : colors.scrimTextSecondary },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
        )}
      </View>

      {/* Indicator dot (indicator style only) */}
      <Reanimated.View
        style={[
          styles.indicator,
          { backgroundColor: colors.brand },
          indicatorStyle,
        ]}
        pointerEvents="none"
      />
    </AnimatedPressable>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  backplate: {
    position: 'absolute',
    alignSelf: 'center',
  },
  pin: {
    position: 'absolute',
    top: Space.xxs,
    right: Space.xxs,
    width: PIN_SIZE,
    height: PIN_SIZE,
    borderRadius: Radius.full,
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
    textAlign: 'center',
  },
  indicator: {
    position: 'absolute',
    bottom: 0,
    width: INDICATOR_DOT_SIZE,
    height: INDICATOR_DOT_SIZE,
    borderRadius: Radius.full,
    alignSelf: 'center',
  },
});

export default CreatorToolButton;
