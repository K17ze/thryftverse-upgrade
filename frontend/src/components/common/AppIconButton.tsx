/**
 * AppIconButton — Flagship Interactive Icon Button Primitive
 *
 * Authored according to AGENTS.md §4, §13, §17 & Design.md:
 * 1. Decoupled Hit Target: the pressable box is IconHitTarget.preferred (48pt) while the
 *    visible container stays 36pt, so a bigger target never becomes a bigger grey box.
 * 2. Transparent by Default: No decorative circles or pills; visible containment only when needed.
 * 3. Native Spring Feedback: `PressScale.tap` (0.97) spring with reduced-motion support.
 * 4. Light Haptics: Tactile feedback on press.
 * 5. Optical Glyph Scaling: Uses normalized IconSize tokens.
 * 6. State-Change Transition: a `selected` toggle transitions its glyph through the
 *    shared transition in AppIcon instead of cutting between the outline and filled
 *    faces (AGENTS.md §17, §27.9 S1). The transition lives in AppIcon, not here.
 */
import React, { useCallback, memo } from 'react';
import {
  StyleSheet,
  Pressable,
  View,
  Text,
  ActivityIndicator,
  type StyleProp,
  type ViewStyle,
  type GestureResponderEvent,
} from 'react-native';
import { BlurView } from 'expo-blur';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AppIcon, type AppIconProps } from './AppIcon';
import {
  IconSize,
  IconHitTarget,
  IconColorRoleMap,
  type IconSizeKey,
  type IoniconsGlyphName,
  type SemanticIconName,
  type IconConcept,
  type IconColorRole,
} from '../../theme/iconTokens';
import { Control, FontFamily, PressScale, Radius, Space, State, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion, REDUCED_SPRING } from '../../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';

const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

export interface AppIconButtonProps {
  /**
   * Semantic icon concept ('search', 'cart', 'heart', etc.) resolved via the
   * icon registry — the preferred way to specify an icon, same as on
   * `AppIcon`. When provided this takes precedence over `name`.
   */
  concept?: IconConcept;
  /**
   * Semantic name ('heart', 'cart', 'search', etc.) or direct Ionicons name.
   * Ignored when `concept` is provided.
   */
  name: SemanticIconName | IoniconsGlyphName;
  /**
   * Action triggered on press.
   */
  onPress?: (event: GestureResponderEvent) => void;
  /**
   * Action triggered on long press.
   */
  onLongPress?: (event: GestureResponderEvent) => void;
  /**
   * Optical glyph size ('sm' | 'md' | 'lg' | 'xl') or numeric point size. Defaults to 'lg' (24pt).
   */
  size?: IconSizeKey | number;
  /**
   * Glyph color token key or raw color string. Defaults to 'textPrimary'.
   * `color` is the justified escape hatch — where the color is a statement
   * about state or meaning, prefer `colorRole` (the Gestalt `zx1.p` role set).
   */
  color?: keyof ThemeColors | string;
  /**
   * Semantic color role ('brand' | 'inverse' | 'disabled' | 'danger' | ...) —
   * wins over `color` when set; state still wins over both (disabled forces
   * the disabled role, selected+tinted forces brand).
   */
  colorRole?: IconColorRole;
  /**
   * State variant of the icon: 'outline' vs 'filled'.
   */
  variant?: 'outline' | 'filled';
  /**
   * Visual button container style:
   * - 'ghost' (default): transparent background, 48pt touch hit target.
   * - 'contained': 36pt subtle surface for contrast over media or floating docks.
   * - 'blur': frosted glass blur container for camera/media overlays.
   * - 'tinted': subtle brand accent backplate for active/selected tools.
   */
  containerVariant?: 'ghost' | 'contained' | 'blur' | 'tinted';
  /**
   * Active / selected state boolean.
   */
  selected?: boolean;
  /**
   * Disabled state boolean.
   */
  disabled?: boolean;
  /**
   * Loading state boolean (replaces glyph with spinner).
   */
  loading?: boolean;
  /**
   * Badge counter number or custom string badge.
   */
  badgeCount?: number;
  /**
   * Custom badge label.
   */
  badgeLabel?: string;
  /**
   * Status dot on the button's top-end corner — the Gestalt Indicator:
   * presence without a count (unread signal, "new" mark). Shares the badge
   * slot, so a displayed `badgeCount`/`badgeLabel` pill takes precedence and
   * the dot is suppressed. Never announces itself to screen readers; the
   * button's own label carries the meaning.
   */
  indicator?: boolean;
  /**
   * Color of the `indicator` dot — a theme key or raw color. Defaults to
   * 'danger', the unread/attention role.
   */
  indicatorColor?: keyof ThemeColors | string;
  /**
   * Accessibility label for screen readers (required for accessibility).
   */
  accessibilityLabel: string;
  /**
   * Accessibility hint.
   */
  accessibilityHint?: string;
  /**
   * Target size override for the touch area (defaults to IconHitTarget.preferred, 48pt).
   * Anything below IconHitTarget.min (44pt) is a contract violation, not a style choice.
   */
  hitSize?: number;
  /**
   * Whether to trigger haptic feedback on press (default true).
   */
  enableHaptic?: boolean;
  /**
   * Custom container style override.
   */
  style?: StyleProp<ViewStyle>;
  /**
   * Optional testID.
   */
  testID?: string;
}

export const AppIconButton = memo(function AppIconButton({
  concept,
  name,
  onPress,
  onLongPress,
  size = 'lg',
  color = 'textPrimary',
  colorRole,
  variant = 'outline',
  containerVariant = 'ghost',
  selected = false,
  disabled = false,
  loading = false,
  badgeCount,
  badgeLabel,
  indicator = false,
  indicatorColor = 'danger',
  accessibilityLabel,
  accessibilityHint,
  hitSize = IconHitTarget.preferred,
  enableHaptic = true,
  style,
  testID,
}: AppIconButtonProps) {
  const { colors, isDark } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);

  // Disabling a control while it is pressed can prevent Pressable from
  // delivering press-out. Restore its resting appearance in that case.
  React.useEffect(() => {
    if (disabled || loading) scale.value = 1;
  }, [disabled, loading, scale]);

  const handlePressIn = useCallback(() => {
    if (disabled || loading) return;
    // The press depth is a named rung, not a literal: this control presses at
    // `PressScale.tap` (0.97), the crisp rung for a control whose press IS the
    // action. Same number as before; now it has an owner.
    if (reducedMotion) {
      scale.value = withTiming(PressScale.tap, { duration: Motion.duration.touch });
    } else {
      scale.value = withSpring(PressScale.tap, Motion.spring.tap);
    }
  }, [disabled, loading, reducedMotion, scale]);

  const handlePressOut = useCallback(() => {
    if (reducedMotion) {
      scale.value = withTiming(1, { duration: Motion.duration.fast });
    } else {
      scale.value = withSpring(1, Motion.spring.settle);
    }
  }, [reducedMotion, scale]);

  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (disabled || loading) return;
      if (enableHaptic) {
        haptic.light();
      }
      onPress?.(event);
    },
    [disabled, loading, enableHaptic, haptic, onPress]
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  // Resolve glyph color based on state — a stated role outranks a raw color,
  // and state outranks both (Gestalt keeps color inside the state record for
  // the same reason).
  let resolvedColor: keyof ThemeColors | string = colorRole
    ? IconColorRoleMap[colorRole]
    : color;
  if (disabled) {
    resolvedColor = 'textMuted';
  } else if (selected && containerVariant === 'tinted') {
    resolvedColor = 'brand';
  }

  const resolvedIndicatorColor: string =
    typeof indicatorColor === 'string' && indicatorColor in colors
      ? (colors[indicatorColor as keyof ThemeColors] as string)
      : indicatorColor;

  // Determine badge text
  const displayBadge =
    (badgeCount !== undefined && badgeCount > 0) || Boolean(badgeLabel);
  const formattedBadge =
    badgeLabel ?? (badgeCount && badgeCount > 99 ? '99+' : String(badgeCount));
  // One slot, two signals — the count badge wins it, exactly as Gestalt's
  // IconButton renders its Badge into the Indicator position.
  const showIndicator = Boolean(indicator) && !displayBadge;

  // Resolved container visual styles
  const isContained = containerVariant === 'contained';
  const isBlur = containerVariant === 'blur';
  const isTinted = containerVariant === 'tinted';

  const containerVisualSize = isContained || isBlur || isTinted ? Control.chrome : hitSize;

  return (
    <AnimatedPressable
      onPress={handlePress}
      onLongPress={onLongPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled || loading}
      accessible={true}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled || loading, selected, busy: loading }}
      testID={testID}
      style={[
        styles.hitTarget,
        { width: hitSize, height: hitSize },
        style,
        animatedStyle,
      ]}
    >
      <View
        style={[
          styles.visualContainer,
          {
            width: containerVisualSize,
            height: containerVisualSize,
            // A circle is a named shape, not an arithmetic result
            // (`Radius.full`; the radius rules forbid halving the box by hand).
            borderRadius: Radius.full,
          },
          isContained && {
            backgroundColor: colors.surfaceAlt,
          },
          isTinted && {
            backgroundColor: selected ? colors.brandSubtle : 'transparent',
            borderColor: selected ? colors.brand : 'transparent',
            borderWidth: selected ? Stroke.standard : 0,
          },
          disabled && styles.disabled,
        ]}
      >
        {isBlur && (
          <BlurView
            intensity={isDark ? 60 : 80}
            tint={isDark ? 'dark' : 'light'}
            style={[
              StyleSheet.absoluteFill,
              { borderRadius: Radius.full, overflow: 'hidden' },
            ]}
          />
        )}

        {loading ? (
          <ActivityIndicator
            size="small"
            color={
              typeof resolvedColor === 'string' && resolvedColor in colors
                ? (colors[resolvedColor as keyof ThemeColors] as string)
                : (resolvedColor as string)
            }
          />
        ) : (
          <AppIcon
            concept={concept}
            name={name}
            size={size}
            color={resolvedColor}
            // `selected` resolves through `focused` — the prop AppIcon documents as the
            // one a toggle uses — rather than by flipping `variant`. That is what lets the
            // shared state-change transition (the StateSwapBox in components/common/AppIcon.tsx)
            // reach this control instead of cutting straight from outline to filled, the same
            // thing creator/controls/CreatorIconButton.tsx:136 already does for its backplate.
            // It is passed only when the state is on: at rest this control keeps the exact
            // glyph it renders today, because AppIcon's `variant` path leaves a raw glyph
            // name untouched and changing that for the unselected call sites would be a
            // guess made without a device to look at.
            focused={selected ? true : undefined}
            variant={variant}
            accessible={false}
          />
        )}

        {displayBadge && (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: colors.danger,
                borderColor: colors.surface,
              },
            ]}
          >
            <Text
              style={[styles.badgeText, { color: colors.surface }]}
              numberOfLines={1}
            >
              {formattedBadge}
            </Text>
          </View>
        )}

        {showIndicator && (
          <View
            style={[
              styles.indicatorDot,
              {
                backgroundColor: resolvedIndicatorColor,
                borderColor: colors.surface,
              },
            ]}
            accessible={false}
            accessibilityElementsHidden={true}
            importantForAccessibility="no-hide-descendants"
            testID={testID ? `${testID}-indicator` : undefined}
          />
        )}
      </View>
    </AnimatedPressable>
  );
});

const styles = StyleSheet.create({
  hitTarget: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: IconHitTarget.preferred,
    minHeight: IconHitTarget.preferred,
  },
  visualContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  disabled: {
    opacity: State.disabledOpacity,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -4,
    minWidth: Control.iconCompact,
    height: Control.iconCompact,
    borderRadius: Radius.full,
    // 1.5pt is in no stroke grammar - not this app's (hairline 0.5, standard 1,
    // emphasis 2) and not the references'. Depop's circular border drawable points
    // its stroke at @dimen/space_1dp, and 1dp is the dominant stroke value in
    // Pinterest's own table (193 named entries) and in eBay's (15 hairlines written
    // in px, deliberately one device pixel). An outline is one of those three.
    borderWidth: Stroke.standard,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    // 9pt was below the type floor. A badge count is UI text: it is now the meta
    // size with the box grown to hold it, so the number does not just get smaller.
    fontSize: TypographyV2.meta.size,
    // Weight rides the face token, not a `fontWeight` literal — the theme's
    // two weight authorities agree on 700 only through the family name.
    fontFamily: FontFamily.bold,
    lineHeight: TypographyV2.meta.lineHeight,
    textAlign: 'center',
  },
  indicatorDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    // Pinterest's `comp_indicator_default_container_size` = 6dp — the presence
    // dot is deliberately smaller than the badge pill it shares its slot with.
    // `Space.xsSm` is the scale's named 6pt rung.
    width: Space.xsSm,
    height: Space.xsSm,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
  },
});
