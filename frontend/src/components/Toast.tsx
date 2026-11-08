import React, { useEffect } from 'react';
import { AccessibilityInfo, View, Text, StyleSheet, Platform } from 'react-native';
import { useToast, ToastType, ToastAction } from '../context/ToastContext';
import { AppIcon } from './common/AppIcon';
import { StatusIconChip } from './common/StatusIconChip';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from './AnimatedPressable';
import { Elevation, HitSlop, Radius, Space, Stroke, Typography, ZIndex } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTheme } from '../theme/ThemeContext';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS, Easing } from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Motion } from '../theme/motionTokens';
import { BottomSheet } from './BottomSheet';
import { AppButton } from './ui/AppButton';
import { useHaptic } from '../hooks/useHaptic';
import {
  setSoftAskPresenter,
  SOFT_ASK_COPY,
  type PushPermissionContext } from '../lib/pushPermission';
import { IconSize } from '../theme/iconTokens';

// Info toast uses the antiqueGold accent — a Thryftverse signature color.
// Success and error use theme tokens.
function getTypeConfig(colors: ReturnType<typeof useAppTheme>['colors']): Record<ToastType, { borderColor: string; icon: string; iconColor: string }> {
  return {
    success: { borderColor: colors.success, icon: 'checkmark-circle', iconColor: colors.successText },
    error: { borderColor: colors.danger, icon: 'alert-circle', iconColor: colors.dangerText },
    info: { borderColor: colors.antiqueGold, icon: 'information-circle', iconColor: colors.antiqueGold } };
}

interface ToastItemProps {
  id: string;
  message: string;
  type: ToastType;
  action?: ToastAction;
  onDismiss?: () => void;
  durationMs: number;
}

function ToastItem({ id, message, type, action, onDismiss, durationMs }: ToastItemProps) {
  const { dismiss } = useToast();
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const config = getTypeConfig(colors)[type];
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const translateY = useSharedValue(-60);
  const opacity = useSharedValue(0);

  useEffect(() => {
    translateY.value = withTiming(0, { duration: reducedMotion ? 0 : Motion.duration.slow, easing: Easing.out(Easing.quad) });
    opacity.value = withTiming(1, { duration: reducedMotion ? 0 : Motion.duration.fast });

    // Announce the toast to screen readers on show — the message is
    // transient (auto-dismisses), so without an explicit announcement a
    // VoiceOver/TalkBack user never hears it. `accessibilityLiveRegion`
    // on the container covers TalkBack (Android); the explicit announce
    // call covers VoiceOver only — it is iOS-gated because calling it on
    // Android as well would double-announce on builds where TalkBack
    // honours both the live region and the explicit announcement.
    if (Platform.OS === 'ios' && typeof AccessibilityInfo?.announceForAccessibility === 'function') {
      void AccessibilityInfo.announceForAccessibility(message);
    }

    // Slide out 300ms before the context's hard removal so the exit
    // animation completes first (the context timer is the fallback).
    const timer = setTimeout(() => {
      handleDismiss();
    }, Math.max(durationMs - 300, 800));

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  const handleDismiss = (explicit?: boolean) => {
    // `explicit` = the user tapped the close button. Auto-dismiss never
    // reports itself — callers use onDismiss for "seen and waved away".
    if (explicit) onDismiss?.();
    translateY.value = withTiming(-60, { duration: reducedMotion ? 0 : Motion.duration.slow });
    opacity.value = withTiming(0, { duration: reducedMotion ? 0 : Motion.duration.normal }, (finished) => {
      if (finished) {
        runOnJS(dismiss)(id);
      }
    });
  };

  const handleAction = () => {
    action?.onPress();
    handleDismiss();
  };

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }] }));

  return (
    <Reanimated.View
      style={[styles.toast, { borderLeftColor: config.borderColor }, animStyle]}
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      {/* Status disc — the shared chip; the left border keeps the tone,
          the disc gives the glyph the tinted-status grammar. */}
      <StatusIconChip icon={config.icon} accentColor={config.iconColor} size="md" />
      <Text style={styles.message} numberOfLines={2}>{message}</Text>
      {action ? (
        <AnimatedPressable
          onPress={handleAction}
          style={styles.actionBtn}
          hitSlop={{ top: HitSlop.around(IconSize.compact), bottom: HitSlop.around(IconSize.compact), left: HitSlop.around(IconSize.compact), right: HitSlop.around(IconSize.compact) }}
          disableAnimation
          accessibilityLabel={action.label}
          accessibilityRole="button"
        >
          <Text style={[styles.actionLabel, { color: colors.brand }]} numberOfLines={1}>
            {action.label}
          </Text>
        </AnimatedPressable>
      ) : null}
      <AnimatedPressable
        onPress={() => handleDismiss(true)}
        style={styles.closeBtn}
        hitSlop={{ top: HitSlop.around(IconSize.sm), bottom: HitSlop.around(IconSize.sm), left: 8, right: 8 }}
        disableAnimation
        activeOpacity={1}
        accessibilityLabel="Dismiss notification"
        accessibilityRole="button"
      >
        <AppIcon concept="close" size="sm" color="textMuted" decorative />
      </AnimatedPressable>
    </Reanimated.View>
  );
}

export function ToastContainer() {
  const { toasts } = useToast();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  if (toasts.length === 0) return null;

  return (
    <View style={[styles.container, { top: insets.top + 12 }]} pointerEvents="box-none">
      {toasts.map(t => (
        <ToastItem key={t.id} {...t} />
      ))}
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: ZIndex.overlay,
    gap: Space.sm },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    // Toast is always dark with warm tint — intentional design for transient overlay
    backgroundColor: colors.surfaceElevated,
    borderRadius: Radius.xl,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderLeftWidth: Stroke.emphasis,
    gap: Space.smMd,
    ...Elevation.modal },
  message: {
    flex: 1,
    fontSize: Typography.size.body,
    fontFamily: Typography.family.medium,
    // Warm off-white text on always-dark toast — intentional
    color: colors.textPrimary,
    letterSpacing: Typography.tracking.normal,
    lineHeight: TypographyV2.body.lineHeight },
  // Inline action — text-only, brand color. No fill/outline: a toast CTA
  // is a whisper, not a button (AGENTS.md surface budget).
  actionBtn: {
    paddingVertical: Space.xs,
    paddingHorizontal: Space.xxs,
    flexShrink: 0 },
  actionLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  closeBtn: {
    padding: Space.xxs } });

// ─────────────────────────────────────────────────────────────────────────────
// Push permission soft-ask pre-prompt (flagship research §M4 / §2)
//
// A designed in-app sheet that explains the value of push notifications before
// the one-shot OS prompt fires. The overlay registers a presenter with the
// pushPermission module on mount; contextual flows call
// `requestPushPermissionWithSoftAsk` which routes through this sheet. Only on
// "Allow" does the OS prompt fire — "Not now" preserves the one-shot prompt
// for a future contextual moment.
//
// Design (AGENTS.md §4): flat composition, one dominant panel (the sheet
// itself), max two non-avatar radii (sheet corners + button radius), max three
// type sizes (title / body / button), no decorative chrome — a single
// notifications glyph anchors the prompt without a container.
// ─────────────────────────────────────────────────────────────────────────────

interface SoftAskState {
  context: PushPermissionContext;
  resolve: (accepted: boolean) => void;
}

export function PushSoftAskOverlay() {
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const [state, setState] = React.useState<SoftAskState | null>(null);

  React.useEffect(() => {
    // Register the app-wide soft-ask presenter. The promise resolves with the
    // user's conceptual consent; only an "Allow" resolution triggers the OS
    // prompt inside requestPushPermissionWithSoftAsk.
    setSoftAskPresenter(
      (context) =>
        new Promise<boolean>((resolve) => {
          setState({ context, resolve });
        }),
    );
    return () => setSoftAskPresenter(null);
  }, []);

  const close = React.useCallback(
    (accepted: boolean) => {
      haptic.selection();
      setState((prev) => {
        prev?.resolve(accepted);
        return null;
      });
    },
    [haptic],
  );

  const copy = state ? SOFT_ASK_COPY[state.context] : null;

  return (
    <BottomSheet
      visible={state !== null}
      onDismiss={() => close(false)}
      snapPoint={0.42}
      variant="system"
      // This card's own radius lives in `softAskStyles.content` (Radius.xl);
      // the sheet host no longer takes a second radius, so this surface has
      // exactly one radius instead of two competing ones.
    >
      {copy ? (
        <View style={softAskStyles.content}>
          <AppIcon
            concept="bell"
            size="xl"
            color="brand"
            style={softAskStyles.icon}
            decorative
          />
          <Text style={[softAskStyles.title, { color: colors.textPrimary }]}>
            {copy.title}
          </Text>
          <Text style={[softAskStyles.body, { color: colors.textSecondary }]}>
            {copy.body}
          </Text>
          <View style={softAskStyles.actions}>
            <AppButton
              title="Allow"
              variant="primary"
              size="md"
              onPress={() => close(true)}
              accessibilityLabel="Allow push notifications"
              accessibilityHint="Shows the system permission prompt"
              style={softAskStyles.allowBtn}
            />
            <AppButton
              title="Not now"
              variant="ghost"
              size="md"
              onPress={() => close(false)}
              accessibilityLabel="Skip push notifications for now"
              accessibilityHint="Asks again at a later moment"
            />
          </View>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const softAskStyles = StyleSheet.create({
  content: {
    alignItems: 'center',
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.lg,
    gap: Space.sm },
  icon: {
    marginBottom: Space.xs },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    textAlign: 'center' },
  body: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight,
    textAlign: 'center',
    paddingHorizontal: Space.sm },
  actions: {
    width: '100%',
    marginTop: Space.md,
    gap: Space.sm,
    alignItems: 'center' },
  allowBtn: {
    width: '100%' } });
