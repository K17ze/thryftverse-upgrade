/**
 * ContextMenu — shared long-press context menu for poster/creator layers.
 *
 * A premium, spring-entrance bottom sheet that replaces Alert.alert and the
 * per-surface ActionSheet implementations found in CreatorCanvas,
 * PosterStickerLayer, and MultiPhotoCollage.
 *
 * Features:
 *  - Long-press activated via react-native-gesture-handler Gesture.LongPress
 *  - Reanimated spring slide-up + fade-in entrance
 *  - BlurView backdrop (expo-blur) with tap-to-dismiss
 *  - Haptic feedback: medium on open, selection on action
 *  - Reduced-motion fallback (instant show/hide, no travel)
 *  - Theme tokens for all colours
 *
 * Usage:
 *   const [menuVisible, setMenuVisible] = useState(false);
 *   <ContextMenu
 *     actions={[{ id: 'duplicate', label: 'Duplicate', icon: 'copy-outline', onPress: () => ... }]}
 *     visible={menuVisible}
 *     onOpen={() => setMenuVisible(true)}
 *     onDismiss={() => setMenuVisible(false)}
 *   >
 *     <DraggableLayer ... />
 *   </ContextMenu>
 *
 * The child element is wrapped in a long-press gesture detector. When the
 * long-press fires, `onOpen` is called so the parent can set `visible`,
 * which renders the spring-entrance sheet.
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, AccessibilityInfo } from 'react-native';
import { Motion } from '../../../theme/motionTokens';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  Easing } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { Control, Elevation, LetterSpacing, Radius, Space, Stroke } from '../../../theme/designTokens';
import { SheetChrome } from '../../../theme/sheetChrome';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { useHaptic } from '../../../hooks/useHaptic';

// ── Types ────────────────────────────────────────────────────────────

export interface ContextMenuAction {
  id: string;
  label: string;
  /** Ionicons glyph name. */
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  /** Destructive actions render in the danger colour. */
  danger?: boolean;
}

export interface ContextMenuProps {
  /** Actions to render in the sheet. */
  actions: ContextMenuAction[];
  /** Called when the menu is dismissed (backdrop tap, action press, or external toggle). */
  onDismiss: () => void;
  /**
   * Called when the child element is long-pressed. The parent should set
   * `visible` to true in response so the sheet can animate in.
   */
  onOpen: () => void;
  /** Whether the sheet is currently visible. */
  visible: boolean;
  /**
   * The element that triggers the menu on long-press. It is wrapped in a
   * GestureDetector so callers do not need to manage the gesture themselves.
   */
  children: React.ReactNode;
  /** Optional title shown in the sheet header. Defaults to "Options". */
  title?: string;
  /**
   * Accessibility announcement spoken when the sheet opens. Defaults to
   * `${title} menu opened` — pass a translated string for non-English UIs.
   */
  openedAnnouncement?: string;
  /**
   * Accessibility label for the tap-to-dismiss backdrop. Defaults to
   * "Close menu" — pass a translated string for non-English UIs.
   */
  closeMenuLabel?: string;
  /**
   * Accent colour for non-destructive action icons. Defaults to the theme
   * brand colour. Pass a layer accent colour to match the selected layer.
   */
  accentColor?: string;
  /** Whether the long-press trigger is enabled. Defaults to true. */
  enabled?: boolean;
}

// ── Component ────────────────────────────────────────────────────────

export function ContextMenu({
  actions,
  onDismiss,
  onOpen,
  visible,
  children,
  title = 'Options',
  openedAnnouncement,
  closeMenuLabel = 'Close menu',
  accentColor,
  enabled = true }: ContextMenuProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const haptic = useHaptic();

  const slideSV = useSharedValue(0);
  const backdropOpacity = useSharedValue(0);

  const resolvedAccent = accentColor ?? colors.brand;

  // Danger-last: the reference menus put the destructive action at the
  // bottom of the list behind a divider. Non-destructive order is the
  // caller's; every `danger` action is collected into a trailing group.
  const safeActions = useMemo(() => {
    const normal = actions.filter((a) => !a.danger);
    const dangerous = actions.filter((a) => a.danger);
    return dangerous.length > 0 ? [...normal, ...dangerous] : actions;
  }, [actions]);

  // Keep the latest onOpen in a ref so the memoised gesture always calls
  // the current callback without rebuilding.
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  // ── Entrance / exit animation ──────────────────────────────────────
  // Slide up 300pt + fade in. Reduced motion: instant.
  useEffect(() => {
    if (visible) {
      if (reducedMotion) {
        slideSV.value = 1;
        backdropOpacity.value = 1;
      } else {
        slideSV.value = withSpring(1, spring.entrance);
        backdropOpacity.value = withTiming(1, {
          duration: Motion.duration.normal,
          easing: Easing.out(Easing.cubic) });
      }
      runOnJS(haptic.medium)();
      runOnJS(AccessibilityInfo.announceForAccessibility)(openedAnnouncement ?? `${title} menu opened`);
    } else {
      if (reducedMotion) {
        slideSV.value = 0;
        backdropOpacity.value = 0;
      } else {
        slideSV.value = withSpring(0, spring.entrance);
        backdropOpacity.value = withTiming(0, {
          duration: Motion.duration.pressRelease,
          easing: Easing.in(Easing.cubic) });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reducedMotion]);

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - slideSV.value) * 300 }],
    opacity: slideSV.value }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value }));

  // ── Action handler ─────────────────────────────────────────────────
  const handleAction = useCallback(
    (action: ContextMenuAction) => {
      haptic.selection();
      action.onPress();
      onDismiss();
    },
    [haptic, onDismiss],
  );

  // ── Long-press gesture on the child ────────────────────────────────
  // Fires haptic medium + calls onOpen so the parent can set visible.
  const handleLongPress = useCallback(() => {
    haptic.medium();
    onOpenRef.current();
  }, [haptic]);

  const longPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .enabled(enabled && !visible)
        .minDuration(400)
        .onStart(() => {
          runOnJS(handleLongPress)();
        }),
    [enabled, visible, handleLongPress],
  );

  // ── Render ─────────────────────────────────────────────────────────
  return (
    <>
      <GestureDetector gesture={longPressGesture}>{children as React.ReactElement}</GestureDetector>

      {visible && (
        <>
          {/* Blur backdrop — tap to dismiss */}
          <Reanimated.View style={[StyleSheet.absoluteFill, backdropStyle]} pointerEvents="auto">
            <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onDismiss}
              accessibilityLabel={closeMenuLabel}
              accessibilityRole="button"
            />
          </Reanimated.View>

          {/* Action sheet */}
          <Reanimated.View
            style={[styles.sheet, { backgroundColor: colors.surface }, sheetStyle]}
            accessibilityRole="menu"
            accessibilityLabel={title}
          >
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
            <Text style={[styles.title, { color: colors.textSecondary }]}>{title}</Text>

            {/* Action list — the flagship menu grammar is a vertical list of
                icon+label rows, not a grid of bordered tiles. The row box is
                the house `Control.row` (48pt): Depop `min_touch_area_size` and
                `category_list_item_height` are 48dp, Pinterest names
                `ayp_menu_item_padding` = 12dp, and its menu text is 16sp
                (`abc_text_size_menu_material`, `ayp_menu_item_text_size` —
                the house bodyStrong rung is the matching emphasized-body
                step). Destructive actions always render last, separated from
                the normal group by the divider the references name
                (`material_divider_thickness`, Depop `divider` — a hairline). */}
            <View style={styles.actionList}>
              {safeActions.map((action, index) => {
                const isDanger = !!action.danger;
                const color = isDanger ? colors.dangerText : resolvedAccent;
                const firstDanger = isDanger && (index === 0 || !safeActions[index - 1].danger);
                return (
                  <React.Fragment key={action.id}>
                    {firstDanger && index > 0 && (
                      <View style={[styles.actionDivider, { backgroundColor: colors.borderSubtle }]} />
                    )}
                    <Pressable
                      style={({ pressed }) => [
                        styles.actionRowBtn,
                        pressed && { backgroundColor: colors.surfaceAlt },
                      ]}
                      onPress={() => handleAction(action)}
                      accessibilityLabel={action.label}
                      accessibilityRole="button"
                    >
                      {action.icon && (
                        <AppIcon name={action.icon} size={IconSize.standard} color={color} decorative />
                      )}
                      <Text
                        style={[
                          styles.actionRowLabel,
                          { color: isDanger ? colors.dangerText : colors.textPrimary },
                        ]}
                      >
                        {action.label}
                      </Text>
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          </Reanimated.View>
        </>
      )}
    </>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    // Radius.sheet is the named takeover-surface corner (eBay
    // `bottom_sheet_corner_radius` = 24dp) — the role this sheet plays.
    borderTopLeftRadius: Radius.sheet,
    borderTopRightRadius: Radius.sheet,
    paddingHorizontal: Space.md,
    // 34 was a hair above the published step (the Depop-style off-rung the
    // 2026-11-01 evidence wave rejects); the sheet's bottom inset is `xl` (32).
    paddingBottom: Space.xl,
    paddingTop: Space.sm,
    ...Elevation.modal },
  handle: {
    // The standard 32x4 grabber — SheetChrome owns it
    // (`m3_comp_sheet_bottom_docked_drag_handle_*` across all three
    // reference APKs); this menu used to draw a private 36-wide handle.
    width: SheetChrome.grabber.width,
    height: SheetChrome.grabber.height,
    borderRadius: SheetChrome.grabber.borderRadius,
    alignSelf: 'center',
    marginBottom: Space.sm + Space.xs },
  title: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginBottom: Space.xs,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  actionList: {
    marginHorizontal: -Space.xs },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    // Control.row — Depop `min_touch_area_size` / `category_list_item_height`
    // are 48dp; the reference row box, not a taller tile.
    minHeight: Control.row,
    paddingHorizontal: Space.smMd,
    borderRadius: Radius.md },
  actionRowLabel: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  actionDivider: {
    height: Stroke.hairline,
    marginHorizontal: Space.smMd } });
