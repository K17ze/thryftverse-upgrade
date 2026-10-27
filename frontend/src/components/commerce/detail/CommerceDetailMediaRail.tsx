import React from 'react';
import { View, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate } from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Space, PressScale, GlyphShadow } from '../../../theme/designTokens';
import { IconSize, type IoniconsGlyphName } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import { Motion } from '../../../theme/motionTokens';
import { useReducedMotion } from '../../../hooks/useReducedMotion';

/**
 * Media action rail — the visible utility controls over the hero.
 *
 * Enforces the spec rule: maximum three visible hero controls.
 * Preferred hierarchy:
 *   left: Back;
 *   right: Share and one saved-state action;
 *   overflow sheet contains lower-frequency actions.
 *
 * Controls are quiet glyph hit targets (44pt) with a subtle media-
 * contrast scrim — not large rounded-square grey containers. The
 * scrim exists for legibility over arbitrary imagery, not as
 * decorative chrome.
 */
export interface CommerceDetailMediaAction {
  icon: IoniconsGlyphName;
  /** Filled/active icon when the state is on (e.g. bookmark saved). Only
   *  needed when the active glyph is a different noun — same-noun swaps are
   *  handled by the state-grammar pair `isActive` resolves through `AppIcon`. */
  activeIcon?: IoniconsGlyphName;
  label: string;
  onPress: () => void;
  /** Optional second-tier gesture — e.g. long-press the save action to
   *  open the collection picker (Pinterest "file to board" pattern)
   *  while tap stays the instant quick-save toggle. */
  onLongPress?: () => void;
  /** Optional screen-reader hint. Pass one that names the long-press
   *  tier whenever `onLongPress` is set. */
  accessibilityHint?: string;
  /** Whether the action's state is "on" (saved / favourited / watching). */
  isActive?: boolean;
  busy?: boolean;
}

export interface CommerceDetailMediaRailProps {
  onBack: () => void;
  /** Right-side actions. Up to two may render alongside an overflow
   * affordance (Back + Share + Save + Overflow). When no overflow is
   * present, up to two actions render. The total visible utility
   * controls never exceeds three besides the Back navigation control. */
  rightActions?: CommerceDetailMediaAction[];
  /** Called when the user taps the overflow affordance. The screen
   * opens its overflow sheet (save-to-collection, report, etc.). */
  onOverflow?: () => void;
  /** When true, an overflow "..." affordance is rendered after the
   * visible actions. */
  showOverflow?: boolean;
  topInset: number;
}

const PRESS_OPACITY = 0.85;

function RailControl({
  onPress,
  onLongPress,
  label,
  hint,
  isActive,
  busy,
  reducedMotion,
  children }: {
  onPress: () => void;
  onLongPress?: () => void;
  label: string;
  hint?: string;
  isActive?: boolean;
  busy?: boolean;
  reducedMotion: boolean;
  children: React.ReactNode;
}) {
  const pressed = useSharedValue(0);
  const pressStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pressed.value, [0, 1], [1, PRESS_OPACITY]),
    transform: [
      { scale: interpolate(pressed.value, [0, 1], [1, reducedMotion ? 1 : PressScale.tap]) },
    ],
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      onLongPress={onLongPress}
      onPressIn={() => {
        pressed.value = withTiming(1, { duration: Motion.duration.fast });
      }}
      onPressOut={() => {
        pressed.value = withTiming(0, { duration: Motion.duration.fast });
      }}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ selected: !!isActive, busy: !!busy, disabled: !!busy }}
      style={styles.hitTarget}
    >
      <Reanimated.View style={[styles.hitTarget, pressStyle]}>{children}</Reanimated.View>
    </Pressable>
  );
}

export function CommerceDetailMediaRail({
  onBack,
  rightActions = [],
  onOverflow,
  showOverflow = false,
  topInset }: CommerceDetailMediaRailProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const hasOverflow = showOverflow || rightActions.length > 2;
  // Back is a navigation control, not a utility control. The three
  // utility slots are: Share, Save/Collection, and Overflow. This
  // matches the screen intent: "Back, Share, Save + overflow".
  const visibleRight = rightActions.slice(0, hasOverflow ? 2 : 2);

  return (
    <View
      style={[styles.container, { paddingTop: Math.max(topInset, Space.sm) }]}
      pointerEvents="box-none"
    >
      <RailControl onPress={onBack} label="Go back" reducedMotion={reducedMotion}>
        <AppIcon
          name="chevron-back"
          size={IconSize.xl}
          color="mediaOverlayText"
          glyphStyle={styles.scrimIcon}
          decorative
        />
      </RailControl>

      <View style={styles.rightCluster} pointerEvents="box-none">
        {visibleRight.map((action) => {
          const icon = action.isActive && action.activeIcon ? action.activeIcon : action.icon;
          return (
            <RailControl
              key={action.label}
              onPress={action.onPress}
              onLongPress={action.onLongPress}
              label={action.label}
              hint={action.accessibilityHint}
              isActive={action.isActive}
              busy={action.busy}
              reducedMotion={reducedMotion}
            >
              {action.busy
                ? <ActivityIndicator color={colors.mediaOverlayText} size="small" />
                : (
                  // `focused` carries the state grammar: active renders the
                  // pair's filled member (a bare 'bookmark'/'heart' name used
                  // to resolve to the outline slot — the saved state never
                  // actually inked).
                  <AppIcon name={icon} focused={Boolean(action.isActive)} size={IconSize.lg} color="mediaOverlayText" glyphStyle={styles.scrimIcon} decorative />
                )}
            </RailControl>
          );
        })}
        {hasOverflow && onOverflow ? (
          <RailControl
            onPress={onOverflow}
            label="More actions"
            reducedMotion={reducedMotion}
          >
            <AppIcon
              name="ellipsis-horizontal"
              size={IconSize.standard}
              color="mediaOverlayText"
              glyphStyle={styles.scrimIcon}
              decorative
            />
          </RailControl>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: Space.sm,
    zIndex: 10,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  hitTarget: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Subtle media-contrast scrim behind the glyph. This is functional
  // (legibility over arbitrary imagery), not decorative chrome.
  scrimIcon: {
    ...GlyphShadow.glyph },
});
