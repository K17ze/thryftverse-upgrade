import React from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { PressScale, Radius, Space, ZIndex } from '../../../theme/designTokens';
import { IconHitTarget, IconSize, type IoniconsGlyphName } from '../../../theme/iconTokens';
import { AppIcon } from '../../common/AppIcon';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../AnimatedPressable';

/** The detail toolbar uses quiet glyphs on the canvas and contrast discs over media. */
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
  disabled?: boolean;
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
  placement?: 'over-media' | 'toolbar';
  title?: React.ReactNode;
}

const PRESS_OPACITY = 0.85;

function RailControl({
  onPress,
  onLongPress,
  label,
  hint,
  isActive,
  busy,
  disabled,
  overMedia,
  children }: {
  onPress: () => void;
  onLongPress?: () => void;
  label: string;
  hint?: string;
  isActive?: boolean;
  busy?: boolean;
  disabled?: boolean;
  overMedia: boolean;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();

  // The 44pt hit target stays transparent; the 36pt disc is the visible
  // chrome. Press feedback comes from the canonical AnimatedPressable
  // spring — the rail no longer runs a second, hand-rolled timing loop.
  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={busy || disabled}
      onLongPress={onLongPress}
      scaleValue={PressScale.tap}
      activeOpacity={PRESS_OPACITY}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityRole="button"
      accessibilityState={{ selected: isActive, busy: !!busy, disabled: !!(busy || disabled) }}
      style={[styles.hitTarget, disabled && styles.disabled]}
    >
      {overMedia ? (
        <View style={[styles.controlDisc, { backgroundColor: colors.background }]}>{children}</View>
      ) : children}
    </AnimatedPressable>
  );
}

export function CommerceDetailMediaRail({
  onBack,
  rightActions = [],
  onOverflow,
  showOverflow = false,
  topInset,
  placement = 'over-media',
  title,
}: CommerceDetailMediaRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('common');
  const overMedia = placement === 'over-media';
  const hasOverflow = (showOverflow || rightActions.length > 2) && !!onOverflow;
  const visibleRight = rightActions.slice(0, 2);
  return (
    <View
      style={[styles.container, overMedia && styles.overMedia, { paddingTop: Math.max(topInset, Space.sm) }]}
      pointerEvents="box-none"
    >
      <RailControl onPress={onBack} label={t('navigation.back')} overMedia={overMedia}>
        <AppIcon
          concept="back"
          size={IconSize.standard}
          color="textPrimary"
          decorative
        />
      </RailControl>

      {title ? <View style={styles.titleSlot} pointerEvents="none">{title}</View> : null}
      <View style={[styles.rightCluster, !overMedia && styles.toolbarCluster]} pointerEvents="box-none">
        {visibleRight.map((action) => {
          const icon = action.isActive && action.activeIcon ? action.activeIcon : action.icon;
          return (
            <RailControl
              key={action.icon}
              onPress={action.onPress}
              onLongPress={action.onLongPress}
              label={action.label}
              hint={action.accessibilityHint}
              isActive={action.isActive}
              busy={action.busy}
              disabled={action.disabled}
              overMedia={overMedia}
            >
              {action.busy
                ? <ActivityIndicator color={colors.textPrimary} size="small" />
                : (
                  // `focused` carries the state grammar: active renders the
                  // pair's filled member (a bare 'bookmark'/'heart' name used
                  // to resolve to the outline slot — the saved state never
                  // actually inked).
                  <AppIcon name={icon} focused={Boolean(action.isActive)} size={IconSize.standard} color="textPrimary" decorative />
                )}
            </RailControl>
          );
        })}
        {hasOverflow && onOverflow ? (
          <RailControl
            onPress={onOverflow}
            label={t('actions.more', { defaultValue: 'More actions' })}
            overMedia={overMedia}
          >
            <AppIcon
              concept="more"
              size={IconSize.standard}
              color="textPrimary"
              decorative
            />
          </RailControl>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overMedia: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: ZIndex.elevated,
  },
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Space.sm,
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  toolbarCluster: { gap: 0 },
  titleSlot: { flex: 1, minWidth: 0, marginHorizontal: Space.xs },
  disabled: { opacity: 0.4 },
  hitTarget: {
    width: IconHitTarget.min,
    height: IconHitTarget.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlDisc: {
    width: 36,
    height: 36,
    // Circular control disc — `Radius.full` (CIRCLE_SHAPE_TOKEN rule:
    // circles are named, never halved at the call site).
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
