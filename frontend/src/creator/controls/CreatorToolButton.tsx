/**
 * CreatorToolButton — the main tool button for the ContextToolRail.
 *
 * Extends CreatorIconButton with:
 *   - Icon + optional label below (11pt, only for ambiguous tools)
 *   - ONE active-state grammar: when `active` is true the control shows a
 *     translucent selected backplate + a foreground glyph. Selection is
 *     carried by SHAPE, not colour alone, so it reads on any media and in
 *     both themes (AGENTS.md §4, §13). The same boolean drives
 *     `accessibilityState.selected`, so shape, accent and a11y cannot
 *     disagree. The rail's declared contract resolves the boolean once.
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
// `ScrimChrome.selectedPlate` already carries the authored translucent fill
// (18% white). Keep the animated wrapper fully opaque when selected so that
// the rail does not compound that alpha down to an effectively invisible
// 2%-ish mark over bright media.
const SELECTED_BACKPLATE_OPACITY = 1;
const PIN_SIZE = 6;

// ── Types ────────────────────────────────────────────────────────────

/**
 * CreatorToolButton props. Pinned state is a truthful status marker backed by
 * the pinned-tools store — never a press target, and independent of selection.
 */
export interface CreatorToolButtonProps {
  /** Creator glyph name (custom SVG). Use `icon` for Ionicons. */
  glyph?: CreatorGlyphName;
  /** Ionicons name for universally understood actions. */
  icon?: string;
  /** Optional label below the icon (11pt, only for ambiguous tools). */
  label?: string;
  /** Active/selected state — drives the one selected treatment. */
  active?: boolean;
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

  // Tool buttons float on scrim chrome over media. ONE grammar: selected
  // means the plate is filled and the glyph uses primary scrim ink; the
  // unselected glyph recedes to muted scrim ink. No colour-only variant.
  const glyphColorRole = active ? 'scrim' as const : 'scrimMuted' as const;

  const handlePress = useCallback(() => {
    // AnimatedPressable refuses the native press when disabled; guard here
    // too so the contract holds behind any custom wrapper. Loading stays
    // inert via disableAnimation + this guard (full opacity, no haptic).
    if (disabled || loading) return;
    haptic.selection();
    onPress?.();
  }, [disabled, loading, haptic, onPress]);

  // Single selected treatment: the 32pt translucent plate is the only
  // selection affordance. Opacity is the only animated property — no second
  // indicator animation exists.
  const backplateStyle = useAnimatedStyle(() => {
    const target = active ? SELECTED_BACKPLATE_OPACITY : 0;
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
      hitSlop={HitSlop.around(targetSize)}
      style={{
        // The drawn box IS the touch target: a fixed 48pt width + height, so
        // `HitSlop.around(targetSize)` below resolves to 0 and adjacent tools
        // never borrow overlap from each other (creatorTouchTargetContract).
        // Long labels ("Effects" at 12pt tracked) render at their natural
        // width instead of being ellipsized — the rail is a horizontal
        // ScrollView, so the wider cell scrolls rather than truncating.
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
          testID="creator-tool-button-pin"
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
          has no glyph for it draws an Ionicon in the same row (ContextToolRail.tsx
          passes whichever channel the tool defines). A control
          group carries one optical weight, so the custom path is drawn at
          IONICONS_MATCH_STROKE — the same rule CreatorPrimaryButton.tsx:120 and
          CreatorSegmentControl.tsx:188 already hold. The house weight (2.0, the
          `STROKE_WIDTH` at glyphs/glyphShared.ts:16) belongs to a glyph that
          stands alone, not to a tile in a rail. */}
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
    paddingHorizontal: Space.xs,
  },
  label: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs,
    textAlign: 'center',
  },
});

export default CreatorToolButton;
