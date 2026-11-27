import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Linking } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { FlagshipState } from '../../../components/flagship/FlagshipState';
import { TypographyV2 } from '../../../theme/typography.v2';
import Reanimated, {
  SharedValue,
  useAnimatedStyle,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import { Control, ButtonGeometry, Radius, Space, FontFamily } from '../../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface PermissionStateProps {
  /**
   * Permission status:
   *   - `loading`       — permission not yet resolved (spinner).
   *   - `denied`        — permanently denied (Settings CTA).
   *   - `undetermined`  — not yet asked (enable CTA).
   *   - `unavailable`   — no camera hardware on this device (gallery fallback only).
   */
  status: 'loading' | 'denied' | 'undetermined' | 'unavailable';
  /** Whether the poster mode is active (drives the empty-state copy). */
  isPoster: boolean;
  /** Entrance progress 0→1 — drives the spring slide-up + fade. */
  entrance: SharedValue<number>;
  /** Called when the user taps the primary enable/Settings CTA.
   *  Not rendered for the `unavailable` status. */
  onEnable: () => void;
  /** Called when the user picks the gallery fallback. */
  onGallery: () => void;
}

/**
 * Camera permission states with art-directed empty states.
 *
 * Four states are handled:
 *   1. **loading** — a centred spinner on the black overlay.
 *   2. **denied** — the user permanently denied access; a Settings deep-link
 *      CTA plus a gallery fallback.
 *   3. **undetermined** — permission has not been asked for yet; an enable
 *      CTA plus a gallery fallback.
 *   4. **unavailable** — no camera hardware on this device (e.g. simulator);
 *      a camera-outline icon, an informational message, and a gallery
 *      fallback. No Settings CTA — Settings cannot add camera hardware.
 *
 * The denied/undetermined/unavailable cards spring up + fade in via `entrance`.
 */
export function PermissionState({
  status,
  isPoster,
  entrance,
  onEnable,
  onGallery }: PermissionStateProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const nounType = isPoster ? t('camera.nounStory') : t('camera.nounLook');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const entranceStyle = useAnimatedStyle(() => ({
    opacity: entrance.value,
    transform: [
      { translateY: interpolate(entrance.value, [0, 1], [24, 0], Extrapolation.CLAMP) },
    ] }));

  if (status === 'loading') {
    // Wave-38: resolving the permission is an area load, not a
    // control-local spinner — the shared loading surface owns the
    // grammar (shimmer + live region) instead of a bare ActivityIndicator.
    return (
      <View style={styles.overlay}>
        <FlagshipState variant="loading" title={t('camera.permLoading')} />
      </View>
    );
  }

  // ── No camera hardware (simulator or device without a camera) ──
  // Distinct from permission-denied: Settings cannot fix missing hardware,
  // so there is no Settings CTA — only the gallery fallback so the user
  // can still create content.
  if (status === 'unavailable') {
    return (
      <View style={styles.overlay}>
        <Reanimated.View style={[styles.content, entranceStyle]} accessibilityRole="text" accessibilityLabel={t('camera.permUnavailableA11y')}
        accessibilityHint={t('camera.permUnavailableHint')}>
          <AppIcon concept="camera" size="xl" color="textSecondary" style={styles.unavailableIcon} decorative />
          <Text style={styles.title}>{t('camera.permUnavailableTitle')}</Text>
          <Text style={styles.text}>
            {t('camera.permUnavailableBody', { type: nounType })}
          </Text>
          <AnimatedPressable
            style={styles.galleryFallbackBtn}
            onPress={onGallery}
            accessibilityRole="button"
            accessibilityLabel={t('camera.permChooseGalleryA11y')}
            accessibilityHint={t('camera.permChooseGalleryHint')}
          >
            <Text style={styles.galleryFallbackText}>{t('camera.permChooseGallery')}</Text>
          </AnimatedPressable>
        </Reanimated.View>
      </View>
    );
  }

  const isDenied = status === 'denied';

  return (
    <View style={styles.overlay}>
      <Reanimated.View style={[styles.content, entranceStyle]}>
        <Text style={styles.title}>
          {isDenied ? t('camera.permDeniedTitle') : t('camera.permAskTitle')}
        </Text>
        <Text style={styles.text}>
          {isDenied
            ? t('camera.permDeniedBody', { type: nounType })
            : t('camera.permAskBody', { type: nounType })}
        </Text>
        <AnimatedPressable
          style={styles.btn}
          onPress={onEnable}
          accessibilityRole="button"
          accessibilityLabel={isDenied ? t('camera.permSettingsA11y') : t('camera.permEnableA11y')}
          accessibilityHint={
            isDenied
              ? t('camera.permSettingsHint')
              : t('camera.permEnableHint')
          }
        >
          <Text style={styles.btnText}>{isDenied ? t('camera.permOpenSettings') : t('camera.permEnable')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.galleryFallbackBtn}
          onPress={onGallery}
          accessibilityRole="button"
          accessibilityLabel={t('camera.permGalleryA11y')}
          accessibilityHint={t('camera.permGalleryHint')}
        >
          <Text style={styles.galleryFallbackText}>{t('camera.permGalleryA11y')}</Text>
        </AnimatedPressable>
      </Reanimated.View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center' },
  content: {
    alignItems: 'center',
    gap: Space.smMd,
    paddingHorizontal: Space.xlXxl },
  unavailableIcon: {
    marginBottom: Space.xs },
  title: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    color: colors.textPrimary,
    marginTop: Space.xs },
  text: {
    fontFamily: FontFamily.regular,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    color: colors.textSecondary,
    textAlign: 'center' },
  btn: {
    marginTop: Space.md,
    height: ButtonGeometry.lg.minHeight, // ButtonGeometry.lg (48): this button's radius and label already match that rung - only the height was off-grid at 50,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center' },
  btnText: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.bodyStrong.size,
    color: colors.textInverse },
  galleryFallbackBtn: {
    marginTop: Space.sm,
    height: Control.hit,
    paddingHorizontal: Space.md,
    alignItems: 'center',
    justifyContent: 'center' },
  galleryFallbackText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.medium } });

// Re-export Linking for callers that want the open-settings helper.
export { Linking };
