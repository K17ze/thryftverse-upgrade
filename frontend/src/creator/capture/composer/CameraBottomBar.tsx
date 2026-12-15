import React from 'react';
import type { RefObject } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { GalleryCarousel, type GalleryItem } from './../camera/GalleryCarousel';
import { ShutterButton } from './../camera/ShutterButton';
import type { CameraEffectId } from '../../core/camera/cameraEffects';
import { PhotoboothStepper } from './PhotoboothStepper';
import { CameraLensStrip, lensStripLeft } from './CameraLensStrip';
import { styles } from '../CreatorCameraStyles';
import { bandFor } from '../../shared/creatorBands';

// ── CameraBottomBar ──────────────────────────────────────────────────
// Bottom controls — gallery (left), shutter (center), lens strip
// (right of the shutter, clipped at the screen edge). Snap 01-launch.xml
// geometry: the shutter is horizontally centered ([386,1857][694,2165]
// on a 1080-wide viewport) and the lenses_camera_carousel tiles run from
// its right edge off-screen. The shutter therefore renders in a centered
// absolute overlay — a third flex sibling would push it off-center.
// Secondary capture tools live in the right-edge CameraSideRail.
// The shutter is the hero control with the recording ring; while a hold
// recording is live, the slide-to-lock pill (Snap grammar) appears
// up-left of it. Dragging the held finger onto the pill latches
// recording so releasing the shutter keeps capturing. Extracted from
// CreatorCamera — markup is verbatim.

export interface CameraBottomBarProps {
  insets: ReturnType<typeof useSafeAreaInsets>;
  lastItem: GalleryItem | null;
  recentItems: GalleryItem[];
  showRecentCarousel: boolean;
  onGallery: () => void;
  onGalleryLongPress: () => void;
  isRecording: boolean;
  /** Still capture in flight — the shutter shows a busy state while the
   *  native capturePhoto → temp-file write resolves. */
  isCapturing?: boolean;
  recordLocked: boolean;
  handsFreeMode: boolean;
  lockZoneRef: RefObject<View | null>;
  lockHot: boolean;
  onShutterPress: () => void;
  onShutterLongPress?: () => void;
  onShutterPressOut?: () => void;
  onHoldTouchStart: (pageX: number, pageY: number) => void;
  onHoldTouchMove: (pageX: number, pageY: number) => void;
  cameraReady: boolean;
  recordingProgress: SharedValue<number>;
  recordingRingScale: SharedValue<number>;
  speedMode: string;
  videoCaptureEnabled: boolean;
  /** Whether the per-shutter lens strip is visible (hidden while
   *  recording — an effect switch mid-take reconfigures the camera
   *  session — and in visual search, where effects are forced to none). */
  showLensStrip: boolean;
  cameraEffect: CameraEffectId;
  onSelectEffect: (effect: CameraEffectId) => void;
  /** Photobooth sequence progress — while a strip runs, the shutter slot
   *  hosts the progress stepper instead of the shutter (Snap grammar:
   *  the capture control becomes the progress readout + cancel). */
  photoboothActive?: boolean;
  photoboothFrame?: number;
  photoboothFrameCount?: number;
  onPhotoboothCancel?: () => void;
}

export function CameraBottomBar({
  insets,
  lastItem,
  recentItems,
  showRecentCarousel,
  onGallery,
  onGalleryLongPress,
  isRecording,
  isCapturing = false,
  recordLocked,
  handsFreeMode,
  lockZoneRef,
  lockHot,
  onShutterPress,
  onShutterLongPress,
  onShutterPressOut,
  onHoldTouchStart,
  onHoldTouchMove,
  cameraReady,
  recordingProgress,
  recordingRingScale,
  speedMode,
  videoCaptureEnabled,
  showLensStrip,
  cameraEffect,
  onSelectEffect,
  photoboothActive = false,
  photoboothFrame = 0,
  photoboothFrameCount = 4,
  onPhotoboothCancel,
}: CameraBottomBarProps) {
  const { colors } = useAppTheme();
  const { width: screenW, height: screenHeight } = useWindowDimensions();
  const bandOptions = {
    insetsBottom: insets.bottom,
    screenSafeArea: { height: screenHeight },
  };
  const cameraBand = bandFor('cameraBar', bandOptions);
  const libraryBand = bandFor('libraryRail', bandOptions);
  // The bar's content box sits between its paddingTop and paddingBottom.
  // The shutter and lens strip are absolute overlays, so they must be
  // bounded to that box — centering them on the full padded bar drops the
  // shutter (padBottom − padTop)/2 ≈ 11–20pt below the gallery midline and
  // pushes its bottom edge into the gesture-nav inset (~13pt above the
  // screen edge on a 34pt inset). Snap 01-launch: shutter and Memories
  // share one midline (bounds centres ≈2011 vs 2006px).
  const bottomPad = cameraBand.paddingBottom ?? 0;
  // Mirrors styles.bottomBar.paddingTop (Space.smPlus).
  const contentTop = Space.smPlus;
  return (
    <View style={[styles.bottomBar, { paddingBottom: bottomPad }]} pointerEvents="box-none">
      {/* Gallery thumbnail + recent photos carousel */}
      <GalleryCarousel
        lastItem={lastItem}
        recentItems={recentItems}
        showRecentCarousel={showRecentCarousel}
        carouselBottom={libraryBand.offset}
        onGallery={onGallery}
        onLongPress={onGalleryLongPress}
      />

      {/* Shutter — the hero control with recording ring */}
      {/* Slide-to-lock pill (Snap grammar): appears while a hold
          recording is live. Dragging the held finger up-left onto it
          latches recording so releasing the shutter keeps capturing.
          pointerEvents none — the touch responder must stay on the
          shutter so move events keep arriving. */}
      {isRecording && !recordLocked && !handsFreeMode && (
        <View
          ref={lockZoneRef}
          pointerEvents="none"
          style={[
            styles.recordLockPill,
            // Slide-to-lock latches the live recording, so the hot state uses
            // the recording accent — colors.danger, constant #9b0202 in both
            // themes — with the white lock glyph. Not colors.brand: brand
            // resolved to warm-white in dark mode and put the white glyph on
            // warm-white, invisible over the viewfinder.
            { backgroundColor: lockHot ? colors.danger : colors.mediaOverlayScrim },
          ]}
          accessibilityElementsHidden={true}
          importantForAccessibility="no"
        >
          <AppIcon
            name={lockHot ? 'lock-closed' : 'lock-open-outline'}
            size="compact"
            color="scrimTextPrimary"
            decorative
          />
        </View>
      )}

      {/* Shutter — centered absolute overlay so it stays on the screen's
          midpoint regardless of the flanking controls' widths (Snap
          01-launch: shutter center = viewport center). Bounded to the
          bar's content box so it shares the gallery midline and clears
          the bottom safe-area inset. */}
      <View
        style={[styles.shutterCenter, { top: contentTop, bottom: bottomPad }]}
        pointerEvents="box-none"
      >
        {photoboothActive ? (
          <PhotoboothStepper
            frame={photoboothFrame}
            frameCount={photoboothFrameCount}
            onCancel={onPhotoboothCancel ?? (() => {})}
          />
        ) : (
          <ShutterButton
            onPress={onShutterPress}
            onLongPress={videoCaptureEnabled ? onShutterLongPress : undefined}
            onPressOut={videoCaptureEnabled ? onShutterPressOut : undefined}
            onHoldTouchStart={onHoldTouchStart}
            onHoldTouchMove={onHoldTouchMove}
            isRecording={isRecording}
            isCapturing={isCapturing}
            // Stays enabled during countdowns so a tap can abort (handled in
            // handleShutterPress); holds are ignored via handleShutterLongPress.
            disabled={!cameraReady}
            recordingProgress={recordingProgress}
            recordingRingScale={recordingRingScale}
            handsFreeMode={handsFreeMode}
            speedMode={speedMode}
            videoCaptureEnabled={videoCaptureEnabled}
          />
        )}
      </View>

      {/* Lens strip — starts at the shutter's right edge and scrolls off
          the screen edge (lenses_camera_carousel in 01-launch.xml). The
          same CAMERA_EFFECTS selection the tools sheet's effect bar
          drives; hidden while recording and in visual search. `left` is
          a numeric dp inset from the screen edge — a percentage inset is
          resolved against the bar's padded inner size by Yoga and lands
          on the shutter (see lensStripLeft). */}
      {showLensStrip && (
        <View
          style={[
            styles.lensStrip,
            { top: contentTop, bottom: bottomPad, left: lensStripLeft(screenW) },
          ]}
          pointerEvents="box-none"
        >
          <CameraLensStrip
            activeEffect={cameraEffect}
            onSelectEffect={onSelectEffect}
            disabled={isRecording}
          />
        </View>
      )}
    </View>
  );
}
