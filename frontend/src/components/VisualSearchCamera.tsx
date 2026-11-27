import React from 'react';
import { Animated, GestureResponderEvent, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Camera, type CameraRef, useCameraDevice, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { IconSize } from '../theme/iconTokens';
import { AppIcon } from './common/AppIcon';
import { FlagshipState } from './flagship/FlagshipState';
import { Typography, Radius, Space, Stroke, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Motion } from '../theme/motionTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

const SHUTTER_SIZE = 80;
const SHUTTER_INNER = 64;

export interface VisualSearchCameraProps {
  onPhotoCapture: (path: string) => void;
  onGallery: () => void;
  onClose: () => void;
  onSavedSearches?: () => void;
}

export default function VisualSearchCamera({
  onPhotoCapture,
  onGallery,
  onClose,
  onSavedSearches }: VisualSearchCameraProps) {
  const { show } = useToast();
  const { t } = useAppTranslation('visualSearch');
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [facing, setFacing] = React.useState<'back' | 'front'>('back');
  const device = useCameraDevice(facing);
  const cameraRef = React.useRef<CameraRef>(null);
  const photoOutput = usePhotoOutput({ qualityPrioritization: 'balanced' });
  const { hasPermission, requestPermission } = useCameraPermission();
  const [flash, setFlash] = React.useState<'off' | 'on'>('off');
  const [isCapturing, setIsCapturing] = React.useState(false);
  const [permissionStatus, setPermissionStatus] = React.useState<'loading' | 'denied' | 'granted'>('loading');
  const scaleAnim = React.useRef(new Animated.Value(1)).current;
  const [focusPoint, setFocusPoint] = React.useState<{ x: number; y: number } | null>(null);
  const focusAnim = React.useRef(new Animated.Value(0)).current;
  const [lastImageUri, setLastImageUri] = React.useState<string | null>(null);
  // Deactivate the camera on unmount to release the native CameraSession
  // promptly. Without this, the native session can linger until GC, causing
  // "A resource failed to call release" warnings and blocking other camera
  // consumers (e.g. CreatorCamera) from acquiring the device.
  const [cameraActive, setCameraActive] = React.useState(true);
  React.useEffect(() => {
    return () => setCameraActive(false);
  }, []);

  React.useEffect(() => {
    if (hasPermission) {
      setPermissionStatus('granted');
      return;
    }
    let cancelled = false;
    requestPermission()
      .then(() => {
        if (!cancelled) setPermissionStatus('granted');
      })
      .catch(() => {
        if (!cancelled) {
          setPermissionStatus('denied');
          show(t('camera.permissionToast'), 'error');
        }
      });
    return () => { cancelled = true; };
  }, [hasPermission, requestPermission, show, t]);

  // Load the most recent gallery thumbnail for the bottom-left shortcut (Google Lens pattern).
  React.useEffect(() => {
    let cancelled = false;
    async function loadRecent() {
      try {
        // Never ambush the user with a broad photo-library permission
        // merely to decorate the gallery shortcut. If access already
        // exists, show a recent thumbnail; otherwise the glyph remains
        // truthful and the system picker asks only when the user chooses
        // Gallery. (Consistent with CreatorCamera's non-ambush pattern.)
        const mediaPermission = await MediaLibrary.getPermissionsAsync(false);
        if (!mediaPermission.granted || cancelled) return;
        const page = await MediaLibrary.getAssetsAsync({
          mediaType: 'photo',
          sortBy: [['creationTime', false]],
          first: 1 });
        if (!cancelled && page.assets[0]?.uri) {
          setLastImageUri(page.assets[0].uri);
        }
      } catch {
        // The thumbnail is optional; visual search remains usable if the
        // platform library is unavailable or its permission changes.
      }
    }
    void loadRecent();
    return () => { cancelled = true; };
  }, []);

  const toggleFlash = () => {
    haptic.selection();
    setFlash((prev) => (prev === 'off' ? 'on' : 'off'));
  };
  const toggleFacing = () => {
    haptic.light();
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
  };

  const takePhoto = async () => {
    if (!device || isCapturing) return;
    setIsCapturing(true);
    try {
      const photo = await photoOutput.capturePhoto({ flashMode: flash }, {});
      const filePath = await photo.saveToTemporaryFileAsync();
      photo.dispose();
      haptic.medium();
      onPhotoCapture(`file://${filePath}`);
    } catch {
      show(t('camera.captureFailed'), 'error');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleShutterPress = () => {
    if (reducedMotion) {
      scaleAnim.setValue(1);
    } else {
      Animated.sequence([
        Animated.timing(scaleAnim, { toValue: 0.88, duration: Motion.duration.touch, useNativeDriver: true }),
        Animated.timing(scaleAnim, { toValue: 1, duration: Motion.duration.fast, useNativeDriver: true }),
      ]).start();
    }
    takePhoto();
  };

  const handleTapFocus = (evt: GestureResponderEvent) => {
    const { locationX, locationY } = evt.nativeEvent;
    setFocusPoint({ x: locationX, y: locationY });
    if (reducedMotion) {
      focusAnim.setValue(0);
      setFocusPoint(null);
    } else {
      focusAnim.setValue(0);
      Animated.sequence([
        Animated.timing(focusAnim, { toValue: 1, duration: Motion.duration.normal, useNativeDriver: true }),
        Animated.timing(focusAnim, { toValue: 0, duration: Motion.duration.normal, useNativeDriver: true, delay: 400 }),
      ]).start(() => setFocusPoint(null));
    }
    // Perform real AE/AF/AWB focus metering if the device supports it,
    // matching the CreatorCamera pattern. The Camera view converts view
    // coordinates to camera coordinates internally.
    const cam = cameraRef.current;
    if (cam && device?.supportsFocusMetering) {
      void cam.focusTo(
        { x: locationX, y: locationY },
        { responsiveness: 'snappy', adaptiveness: 'continuous', autoResetAfter: 5 },
      ).catch(() => {
        // Focus request failed — the reticle still showed as a tap
        // indicator; we don't surface an error toast for a focus failure.
      });
    }
  };

  const handleOpenSettings = () => Linking.openSettings();

  // Bottom-bar chrome geometry: the bar's paddingBottom doubles as its
  // clearance over the system gesture inset. The mode pill parks one gap
  // above the shutter's top edge (paddingBottom + shutter height).
  const bottomBarPad = Math.max(insets.bottom, 16) + 16;
  const modePillBottom = bottomBarPad + SHUTTER_SIZE + Space.sm;

  if (permissionStatus === 'loading') {
    // Resolving the permission is an area load, not a control-local
    // spinner — the shared loading surface owns the grammar (shimmer +
    // live region), same as CreatorCamera's PermissionState.
    return (
      <View style={styles.permissionOverlay}>
        <FlagshipState variant="loading" title={t('camera.permissionTitle')} />
      </View>
    );
  }

  if (permissionStatus === 'denied') {
    return (
      <View style={styles.permissionOverlay}>
        <View style={styles.permissionContent}>
          <AppIcon concept="camera" size={IconSize.display} color={colors.textSecondary} accessible={false} />
          <Text style={styles.permissionTitle} accessibilityRole="header">{t('camera.permissionTitle')}</Text>
          <Text style={styles.permissionText}>
            {t('camera.permissionBody')}
          </Text>
          <Pressable
            style={styles.permissionBtn}
            onPress={handleOpenSettings}
            accessibilityRole="button"
            accessibilityLabel={t('camera.openSettingsA11y')}
            accessibilityHint={t('camera.openSettingsHint')}
          >
            <Text style={styles.permissionBtnText}>{t('camera.openSettings')}</Text>
          </Pressable>
          <Pressable
            style={styles.permissionSecondaryBtn}
            onPress={onGallery}
            accessibilityRole="button"
            accessibilityLabel={t('camera.useGalleryA11y')}
            accessibilityHint={t('camera.galleryHint')}
          >
            <Text style={styles.permissionSecondaryBtnText}>{t('camera.useGallery')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.permissionOverlay}>
        <View style={styles.permissionContent}>
          <AppIcon concept="camera" size={IconSize.display} color={colors.textSecondary} accessible={false} />
          <Text style={styles.permissionTitle} accessibilityRole="header">{t('camera.noCameraTitle')}</Text>
          <Text style={styles.permissionText}>
            {t('camera.noCameraBody')}
          </Text>
          <Pressable
            style={styles.permissionBtn}
            onPress={onGallery}
            accessibilityRole="button"
            accessibilityLabel={t('camera.chooseGalleryA11y')}
            accessibilityHint={t('camera.galleryHint')}
          >
            <Text style={styles.permissionBtnText}>{t('camera.chooseGallery')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={StyleSheet.absoluteFill}>
      {/* Full-screen camera feed with tap-to-focus */}
      <Pressable style={StyleSheet.absoluteFill} onPress={handleTapFocus} accessibilityRole="button" accessibilityLabel={t('camera.tapFocus')}>
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          outputs={[photoOutput]}
          isActive={cameraActive}
          torchMode={flash === 'on' ? 'on' : 'off'}
        />
      </Pressable>

      {/* Focus reticle */}
      {focusPoint && (
        <Animated.View
          style={[
            styles.focusReticle,
            {
              left: focusPoint.x - 30,
              top: focusPoint.y - 30,
              opacity: focusAnim,
              transform: [
                { scale: focusAnim.interpolate({ inputRange: [0, 1], outputRange: [1.4, 1] }) },
              ] },
          ]}
        />
      )}

      {/* Top controls */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 16) + 8 }]} pointerEvents="box-none">
        <Pressable
          style={styles.topIconBtn}
          onPress={onClose}
          hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
          accessibilityLabel={t('camera.close')}
          accessibilityHint={t('camera.closeHint')}
          accessibilityRole="button"
        >
          <AppIcon name="close" size={IconSize.lg} color={colors.scrimTextPrimary} glyphStyle={styles.topIcon} accessible={false} />
        </Pressable>

        <View style={styles.topRightControls}>
          <Pressable
            style={styles.topIconBtn}
            onPress={onSavedSearches}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            accessibilityLabel={t('camera.savedSearches')}
            accessibilityHint={t('camera.savedSearchesHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="clock" size={IconSize.lg} color={colors.scrimTextPrimary} glyphStyle={styles.topIcon} accessible={false} />
          </Pressable>
          <Pressable
            style={styles.topIconBtn}
            onPress={toggleFlash}
            hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
            accessibilityLabel={flash === 'on' ? t('camera.flashOn') : t('camera.flashOff')}
            accessibilityHint={t('camera.flashHint')}
            accessibilityRole="switch"
            accessibilityState={{ checked: flash === 'on' }}
          >
            <AppIcon name={flash === 'on' ? 'flash' : 'flash-off'} size={IconSize.lg} color={colors.scrimTextPrimary} glyphStyle={styles.topIcon} accessible={false} />
          </Pressable>
        </View>
      </View>

      {/* Bottom controls */}
      <View style={[styles.bottomBar, { paddingBottom: bottomBarPad }]} pointerEvents="box-none">
        <Pressable
          style={styles.galleryBtn}
          onPress={onGallery}
          hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 16, right: 16 }}
          accessibilityLabel={t('camera.choosePhoto')}
        accessibilityRole="image"
        >
          {lastImageUri ? (
            <Image source={{ uri: lastImageUri }} style={styles.galleryThumb} />
          ) : (
            <AppIcon name="images-outline" size={IconSize.lg} color={colors.scrimTextPrimary} accessible={false} />
          )}
          <Text style={styles.bottomLabel}>{t('camera.gallery')}</Text>
        </Pressable>

        <Pressable
          onPress={handleShutterPress}
          hitSlop={HitSlop.around(SHUTTER_SIZE)}
          disabled={isCapturing}
          accessibilityLabel={t('camera.takePhoto')}
          accessibilityHint={t('camera.takePhotoHint')}
          accessibilityRole="button"
          accessibilityState={{ busy: isCapturing }}
        >
          <Animated.View style={[styles.shutterOuter, { transform: [{ scale: scaleAnim }] }, isCapturing && styles.shutterBusy]}>
            <View style={styles.shutterInner} />
          </Animated.View>
        </Pressable>

        <Pressable
          style={styles.facingBtn}
          onPress={toggleFacing}
          hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 16, right: 16 }}
          accessibilityLabel={t('camera.switchCamera')}
          accessibilityRole="button"
        >
          <AppIcon name="camera-reverse-outline" size={IconSize.lg} color={colors.scrimTextPrimary} accessible={false} />
          <Text style={styles.bottomLabel}>{t('camera.flip')}</Text>
        </Pressable>
      </View>

      {/* Mode indicator — anchored just above the shutter's top edge
          instead of a fixed bottom:120. The bar's height grows with the
          bottom safe-area inset, so the fixed offset sat flush against
          the ring at insets.bottom=24 and overlapped it by ~10pt at
          insets.bottom=34 (the pill rendered on the capture button). */}
      <View style={[styles.modePill, { bottom: modePillBottom }]} pointerEvents="none">
        <Text style={styles.modeText}>{t('camera.modeImage')}</Text>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  permissionOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center' },
  permissionContent: {
    alignItems: 'center',
    gap: Space.smMd,
    paddingHorizontal: Space.xlXxl },
  // Permission/init surfaces are standalone (the camera never mounts
  // behind them), so they read from the surface text ramp — not the
  // scrim tokens, which are white in both themes and disappear on
  // colors.background in light mode (same grammar as PermissionState).
  permissionTitle: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.sectionTitle.size,
    color: colors.textPrimary,
    marginTop: Space.sm },
  permissionText: {
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: TypographyV2.body.lineHeight },
  permissionBtn: {
    marginTop: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.smMd,
    borderRadius: Radius.xxl,
    backgroundColor: colors.brand },
  permissionBtnText: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    color: colors.textInverse },
  permissionSecondaryBtn: {
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smMd,
    borderRadius: Radius.xxl,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: 'transparent' },
  permissionSecondaryBtnText: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.body.size,
    color: colors.textSecondary },
  focusReticle: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderWidth: Stroke.emphasis,
    borderColor: colors.scrimTextPrimary,
    borderRadius: Radius.sm,
    pointerEvents: 'none' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.smMd,
    paddingBottom: Space.sm },
  topRightControls: {
    flexDirection: 'row',
    gap: Space.sm },
  topIconBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.xxl,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center' },
  topIcon: {
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2 },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: Space.lg,
    paddingTop: Space.md },
  galleryBtn: {
    alignItems: 'center',
    gap: Space.xsSm,
    width: 64 },
  galleryThumb: {
    width: 44,
    height: 44,
    borderRadius: Radius.xxl,
    borderWidth: Stroke.emphasis,
    borderColor: colors.scrimTextPrimary,
    backgroundColor: colors.glassBorder },
  facingBtn: {
    alignItems: 'center',
    gap: Space.xsSm,
    width: 64 },
  bottomLabel: {
    fontFamily: TypographyV2.body.fontFamily,
    fontSize: TypographyV2.meta.size,
    color: colors.scrimTextSecondary },
  shutterOuter: {
    width: SHUTTER_SIZE,
    height: SHUTTER_SIZE,
    borderRadius: SHUTTER_SIZE / 2,
    borderWidth: Stroke.mediaRing,
    borderColor: colors.scrimTextPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent' },
  shutterInner: {
    width: SHUTTER_INNER,
    height: SHUTTER_INNER,
    borderRadius: SHUTTER_INNER / 2,
    backgroundColor: colors.scrimTextPrimary },
  shutterBusy: {
    opacity: 0.5 },
  modePill: {
    position: 'absolute',
    // bottom set inline — derived from the bar's paddingBottom + the
    // shutter so the pill clears the ring at any safe-area inset.
    alignSelf: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.xl,
    backgroundColor: colors.overlay },
  modeText: {
    fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size,
    color: colors.scrimTextPrimary } });
