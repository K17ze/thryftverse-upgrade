// ── useCameraRecording ───────────────────────────────────────────────
// Owns the capture lifecycles of CreatorCamera: photo capture with
// self-timer countdown (takePhoto), press-and-hold video recording
// (beginVideoRecording/stopRecording + progress ring + elapsed clock),
// hands-free countdown → auto-record, and the interruption cleanups
// (unmount + app-background) that keep the native Recorder from
// orphaning a take. Extracted verbatim — hook order and dependency
// arrays are unchanged.

import { useRef, useState, useCallback, useEffect } from 'react';
import type { RefObject, Dispatch, SetStateAction } from 'react';
import {
  AppState,
  AppStateStatus,
  type StyleProp,
  type TextStyle } from 'react-native';
import {
  type CameraRef,
  usePhotoOutput,
  useVideoOutput } from 'react-native-vision-camera';
import { type SkiaCameraRef } from 'react-native-vision-camera-skia';
import {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withSequence,
  withDelay,
  type SharedValue,
  type AnimatedStyle } from 'react-native-reanimated';
import { useHaptic } from '../../hooks/useHaptic';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeStableId } from '../../utils/createStableId';
import { Motion } from '../../theme/motionTokens';
import { type GreenScreenRecipe } from '../../../modules/thryft-media-export/src/chromaKey';
import type { CameraEffectId } from '../core/camera/cameraEffects';
import { CreatorAnalytics } from '../shared/creatorAnalytics';
import type { CreatorInitialMedia, CreatorEntryIntent } from '../../navigation/types';
import type { CreatorCapturePermissions } from './useCreatorCapturePermissions';
import type { CapturedMediaMetadata, UseCameraReviewResult } from './useCameraReview';
import type { GridLayout } from '../../../modules/thryft-media-export/src/gridLayout';
import {
  RECORDING_MAX_DURATION,
  HANDS_FREE_COUNTDOWN,
  HANDS_FREE_DEFAULT_DURATION,
  HANDS_FREE_MAX_DURATION,
  PHOTOBOOTH_FRAME_COUNT,
  PHOTOBOOTH_BEAT_MS,
  BOOMERANG_DURATION_MS,
  DEFAULT_SPEED } from './captureConstants';

// ── Recorder stop dedupe ────────────────────────────────────────────
// "Not currently recording!" (Android) and already-finished errors are a
// benign race between our JS state and the native Recorder — the recorder
// can finish on its own (native max-duration cap, interruption) between
// our isRecording update and the stop call. They are never user-facing
// and must never surface as an unhandled promise rejection.
function isBenignStopError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /not currently recording|already (stopped|finish|complete)|no active record/i.test(message);
}

function getPhotoMimeType(containerFormat: string): string | undefined {
  switch (containerFormat.toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return 'image/jpeg';
    case 'heif':
    case 'heic':
      return 'image/heif';
    case 'png':
      return 'image/png';
    case 'dng':
      return 'image/x-adobe-dng';
    default:
      return undefined;
  }
}

export interface UseCameraRecordingOptions {
  cameraRef: RefObject<CameraRef | SkiaCameraRef | null>;
  cameraReady: boolean;
  photoOutput: ReturnType<typeof usePhotoOutput>;
  videoOutput: ReturnType<typeof useVideoOutput>;
  flash: 'off' | 'on' | 'auto';
  timerOption: number;
  capturePermissions: CreatorCapturePermissions;
  haptic: ReturnType<typeof useHaptic>;
  reducedMotion: boolean;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  show: ReturnType<typeof useToast>['show'];
  isPoster: boolean;
  isVisualSearch: boolean;
  speedMode: string;
  cameraEffect: CameraEffectId;
  greenScreenSettings: GreenScreenRecipe | null;
  /** Camera layout mode (N×N collage) — attached to captured media so the
   *  seeded layer tiles via the shared `gridLayout` payload field. */
  captureGridLayout: GridLayout | null;
  onCaptureBatch?: (captures: CreatorInitialMedia[], intent?: CreatorEntryIntent) => void;
  captureFlash: SharedValue<number>;
  /** Synchronous hold state — written by the shutter hold grammar in
   *  useCaptureGestures, read here so a pending mic-permission await can
   *  abort the recording start once the finger lifts. */
  pressHeldRef: RefObject<boolean>;
  setCameraActive: Dispatch<SetStateAction<boolean>>;
  review: Pick<
    UseCameraReviewResult,
    | 'multiCaptureMode'
    | 'setMultiCaptures'
    | 'setCapturedUri'
    | 'setCapturedKind'
    | 'setCapturedMetadata'
  >;
}

export interface UseCameraRecordingResult {
  isRecording: boolean;
  /** True while a still capture is in flight (capturePhoto → temp-file
   *  write). The shutter surfaces this as a busy state; taps during the
   *  window are swallowed by the isCapturingRef guard instead of firing
   *  a second native capture. */
  isCapturing: boolean;
  /** UI-thread mirror of isRecording so the dismiss gesture can fail fast
   *  on the gesture thread without a runOnJS hop per touch. */
  isRecordingSV: SharedValue<boolean>;
  recordingElapsed: number;
  isMutedRecording: boolean;
  recordingProgress: SharedValue<number>;
  recordingRingScale: SharedValue<number>;
  countdown: number | null;
  setCountdown: Dispatch<SetStateAction<number | null>>;
  photoCountdownTokenRef: RefObject<number>;
  handsFreeMode: boolean;
  handsFreeCountdown: number | null;
  toggleHandsFree: () => void;
  cancelHandsFreeCountdown: () => void;
  startHandsFreeCapture: () => Promise<void>;
  /** Photobooth capture mode — one shutter tap fires PHOTOBOOTH_FRAME_COUNT
   *  stills with a beat between each, then the whole strip hands to the
   *  entry flow (IG `PHOTOBOOTH` grammar). */
  photoboothMode: boolean;
  togglePhotobooth: () => void;
  /** True while a strip sequence is running (beats + captures). */
  photoboothActive: boolean;
  /** 0-based index of the in-flight frame while `photoboothActive`. */
  photoboothFrame: number;
  startPhotobooth: () => Promise<void>;
  cancelPhotobooth: () => void;
  /** Boomerang capture mode — one shutter tap records a short clip and
   *  hands a forward+reverse pair to the entry flow (IG `BOOMERANG`
   *  grammar via the existing `reversed` render pipeline). */
  boomerangMode: boolean;
  toggleBoomerang: () => void;
  startBoomerang: () => void;
  stopRecording: () => void;
  beginVideoRecording: (customMaxDuration?: number) => Promise<void>;
  takePhoto: () => Promise<void>;
  countdownTextStyle: StyleProp<AnimatedStyle<TextStyle>>;
}

export function useCameraRecording({
  cameraRef,
  cameraReady,
  photoOutput,
  videoOutput,
  flash,
  timerOption,
  capturePermissions,
  haptic,
  reducedMotion,
  spring,
  show,
  isPoster,
  isVisualSearch,
  speedMode,
  cameraEffect,
  greenScreenSettings,
  captureGridLayout,
  onCaptureBatch,
  captureFlash,
  pressHeldRef,
  setCameraActive,
  review,
}: UseCameraRecordingOptions): UseCameraRecordingResult {
  const { t } = useAppTranslation('creator');
  const {
    multiCaptureMode,
    setMultiCaptures,
    setCapturedUri,
    setCapturedKind,
    setCapturedMetadata,
  } = review;

  const [countdown, setCountdown] = useState<number | null>(null);
  // Cancellation token for the photo timer countdown — same grammar as the
  // hands-free token: any cancel path increments it and the loop exits.
  const photoCountdownTokenRef = useRef(0);

  // ── Hands-free capture mode ──
  // When enabled, tapping the shutter starts a 3-second countdown, then
  // recording begins automatically and stops at the configured duration.
  const [handsFreeMode, setHandsFreeMode] = useState(false);
  const [handsFreeCountdown, setHandsFreeCountdown] = useState<number | null>(null);
  // Cancellation token for the hands-free countdown — incremented by any
  // cancel path (toggle off, shutter tap, unmount, close). The async loop
  // checks the token after each tick instead of holding an unkillable timer.
  const handsFreeTokenRef = useRef(0);

  // ── Photobooth capture mode ──
  // One shutter tap fires a fixed strip of stills — a beat (haptic tick +
  // stepper pulse) before each shot, then the finished strip hands to the
  // entry flow as one CreatorInitialMedia[] batch, exactly like a gallery
  // multi-pick. `photoboothActive` is the running sequence;
  // `photoboothFrame` is the 0-based index of the in-flight shot that the
  // shutter's progress stepper renders.
  const [photoboothMode, setPhotoboothMode] = useState(false);
  const [photoboothActive, setPhotoboothActive] = useState(false);
  const [photoboothFrame, setPhotoboothFrame] = useState(0);
  // Cancellation token — same grammar as the hands-free/photo tokens:
  // any cancel path increments it and the async loop exits.
  const photoboothTokenRef = useRef(0);

  // ── Boomerang capture mode ──
  // One shutter tap records a capped take; the finished clip hands to the
  // entry flow as a forward+reverse pair so the timeline plays the bounce
  // through the existing `payload.reversed` pipeline on every surface.
  const [boomerangMode, setBoomerangMode] = useState(false);
  // Set just before a boomerang take starts so the recorder's
  // onRecordingFinished callback routes the clip to the pair commit
  // instead of the single-clip review/tray paths.
  const pendingBoomerangRef = useRef(false);

  // Recording state + ring progress
  const [isRecording, setIsRecording] = useState(false);
  // Still-capture in-flight window — set synchronously around the
  // capturePhoto → saveToTemporaryFileAsync await so a fast double-tap
  // cannot stack a second native capture on the same session.
  const [isCapturing, setIsCapturing] = useState(false);
  const isCapturingRef = useRef(false);
  const [recordingElapsed, setRecordingElapsed] = useState(0);
  // Muted recording indicator — true when recording video without audio
  // because microphone permission was denied or not granted.
  const [isMutedRecording, setIsMutedRecording] = useState(false);
  const recordingProgress = useSharedValue(0);
  const recordingRingScale = useSharedValue(1);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // UI-thread mirror of isRecording so the dismiss gesture can fail fast on
  // the gesture thread without a runOnJS hop per touch.
  const isRecordingSV = useSharedValue(false);
  useEffect(() => { isRecordingSV.value = isRecording; }, [isRecording, isRecordingSV]);
  // ── Native recording recorder ref (P0.1 — one recording lifecycle) ──
  // recorderRef is declared in beginVideoRecording scope above.
  // Countdown Reanimated values
  const countdownScale = useSharedValue(1.5);
  const countdownOpacity = useSharedValue(0);

  // ── Countdown: spring scale (1.5→1.0 bouncy) + fade ──
  const countdownTextStyle = useAnimatedStyle(() => ({
    opacity: countdownOpacity.value,
    transform: [{ scale: countdownScale.value }] }));

  // ── Hands-free mode toggle ──
  const cancelHandsFreeCountdown = useCallback(() => {
    handsFreeTokenRef.current += 1;
    setHandsFreeCountdown(null);
  }, []);

  const cancelPhotobooth = useCallback(() => {
    photoboothTokenRef.current += 1;
    setPhotoboothActive(false);
    setPhotoboothFrame(0);
  }, []);

  const toggleHandsFree = useCallback(() => {
    haptic.selection();
    setHandsFreeMode((p) => !p);
    // Capture modes are exclusive (IG's mode rail grammar): arming
    // hands-free stands down an armed photobooth/boomerang mode.
    setPhotoboothMode(false);
    setBoomerangMode(false);
    // Cancel any in-progress hands-free countdown
    cancelHandsFreeCountdown();
    // A running photobooth strip keeps its own token-cancel grammar.
    cancelPhotobooth();
  }, [haptic, cancelHandsFreeCountdown, cancelPhotobooth]);

  const togglePhotobooth = useCallback(() => {
    haptic.selection();
    setPhotoboothMode((p) => !p);
    setHandsFreeMode(false);
    setBoomerangMode(false);
    cancelHandsFreeCountdown();
    cancelPhotobooth();
  }, [haptic, cancelHandsFreeCountdown, cancelPhotobooth]);

  const toggleBoomerang = useCallback(() => {
    haptic.selection();
    setBoomerangMode((p) => !p);
    setHandsFreeMode(false);
    setPhotoboothMode(false);
    cancelHandsFreeCountdown();
    cancelPhotobooth();
  }, [haptic, cancelHandsFreeCountdown, cancelPhotobooth]);

  // ── P0.1: One unified recording lifecycle ────────────────────────
  // vision-camera V5 uses a callback-based Recorder: createRecorder() →
  // startRecording(onFinished, onError) → stopRecording(). The onFinished
  // callback receives a filePath (filesystem path, not file:// URI).
  // We prepend "file://" for downstream consumers that expect URIs.
  const recorderRef = useRef<import('react-native-vision-camera').Recorder | null>(null);
  // The Recorder instance a stop was already requested for. Three callers
  // can race to the same recorder — the 50ms auto-stop interval tick, a
  // manual stopRecording() (finger release), and the unmount/background
  // release — and a second native stopRecording() rejects with
  // "Not currently recording!". Keyed on the Recorder instance so a later
  // recording's new recorder is unaffected.
  const stopRequestedForRef = useRef<import('react-native-vision-camera').Recorder | null>(null);

  const requestRecorderStop = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder || stopRequestedForRef.current === recorder) return;
    stopRequestedForRef.current = recorder;
    // Defer a microtask so even a synchronous throw lands in the catch —
    // a recorder that already finished on the native side rejects with
    // "Not currently recording!", which is benign (see isBenignStopError).
    void Promise.resolve()
      .then(() => recorder.stopRecording())
      .catch((error: unknown) => {
        if (!isBenignStopError(error)) {
          console.warn('[camera] recorder.stopRecording failed:', error);
        }
      });
  }, []);

  const stopRecording = useCallback(() => {
    if (!isRecording) return;
    haptic.medium();
    // Stop native recording — this triggers the onRecordingFinished callback.
    // Deduped: an auto-stop tick or release-driven stop may already be in
    // flight on the same recorder.
    requestRecorderStop();
  }, [isRecording, haptic, requestRecorderStop]);

  const beginVideoRecording = useCallback(async (customMaxDuration?: number) => {
    // isCapturingRef covers the still-capture window — a hold that lands
    // while capturePhoto is in flight must not stack a recorder start.
    if (!cameraReady || isRecording || isCapturingRef.current || !videoOutput) return;

    // ── P0: Microphone permission ownership ────────────────────────
    // On the first transition from shutter press to video intent,
    // request microphone permission before recording. If denied,
    // record muted video and show a visible "muted" indicator.
    //
    // VisionCamera v5: "Enabling Audio requires microphone permission."
    // The videoOutput's enableAudio flag is baked in at creation time
    // by useVideoOutput (useMemo on enableAudio). If mic was NOT granted
    // at the last render, the videoOutput in this closure has
    // enableAudio: false. Even if requestMic() grants permission during
    // this call, the current videoOutput still records muted — React
    // hasn't re-rendered yet to create a new videoOutput with
    // enableAudio: true. The NEXT recording will have audio after
    // re-render. We set isMutedRecording truthfully so the user sees
    // the mic-off indicator on this first recording.
    let willRecordMuted = !capturePermissions.shouldRecordAudio;
    if (!capturePermissions.micGranted && capturePermissions.micState !== 'blocked') {
      // Request mic permission on first video attempt — this updates
      // micState so the next render creates a videoOutput with audio.
      await capturePermissions.requestMic();
    }
    // If the shutter was released while the mic prompt was pending, the
    // hold grammar ended — starting now would record past the release and
    // leave an orphaned take. Hands-free (customMaxDuration) needs no hold.
    if (customMaxDuration === undefined && !pressHeldRef.current) return;
    setIsMutedRecording(willRecordMuted);

    haptic.medium(); // medium on recording start
    setIsRecording(true);
    setRecordingElapsed(0);
    recordingProgress.value = 0;
    // Ring scale pulse on start
    if (!reducedMotion) {
      recordingRingScale.value = withSequence(
        withSpring(1.15, spring.tap),
        withSpring(1, spring.entrance),
      );
    }
    // Use custom duration (hands-free) or fall back to the standard max
    const maxDuration = Math.min(customMaxDuration ?? RECORDING_MAX_DURATION, HANDS_FREE_MAX_DURATION);
    const startTime = Date.now();
    recordingTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTime;
      // Update the shared value every tick (no re-render) for the progress ring.
      // Update React state at a coarser 200ms cadence for the timer text —
      // 5 updates/sec is smooth enough for a "0:03" display while avoiding
      // 20 re-renders/sec (the old 50ms interval caused jank on low-end devices).
      recordingProgress.value = Math.min(1, elapsed / maxDuration);
      if (elapsed % 200 < 50) {
        setRecordingElapsed(elapsed);
      }
      if (elapsed >= maxDuration) {
        // Auto-stop at max duration — drive the recorder directly. A stale
        // `stopRecording` closure here can observe isRecording=false and
        // silently never fire, letting the take run past the cap. Deduped
        // against a manual/release stop via requestRecorderStop.
        requestRecorderStop();
      }
    }, 50);

    // Create a Recorder and start recording with callbacks
    try {
      const recorder = await videoOutput.createRecorder({});
      recorderRef.current = recorder;
      await recorder.startRecording(
        (filePath) => {
          // onRecordingFinished — filePath is a filesystem path
          const uri = `file://${filePath}`;
          const durationMs = Math.max(1, Date.now() - startTime);
          haptic.medium();
          // Capture flash — white overlay
          if (!reducedMotion) {
            captureFlash.value = withSequence(
              withTiming(0.8, { duration: Motion.duration.touch, easing: Motion.easing.entrance }),
              withTiming(0, { duration: Motion.duration.fast, easing: Motion.easing.exit }),
            );
          }
          const media: CreatorInitialMedia = {
            id: makeStableId('capture'),
            uri,
            kind: 'video',
            durationMs,
            mimeType: 'video/mp4' };
          if (cameraEffect !== 'none') {
            media.cameraEffect = cameraEffect;
          }
          if (speedMode !== DEFAULT_SPEED) {
            media.speed = parseFloat(speedMode);
          }
          if (greenScreenSettings) {
            // Same record on both sides, so the recipe moves intact rather than through a list of five
            // field names that a future sixth field would silently fall through.
            media.greenScreen = { ...greenScreenSettings };
          }
          if (captureGridLayout) {
            media.gridLayout = { ...captureGridLayout };
          }
          // ── Boomerang: the take hands to the entry flow as a
          // forward+reverse pair — the second leg carries `reversed` so
          // the timeline/export pipeline plays the bounce on every
          // surface. Committed as one unit; cancelling earlier would have
          // stopped the recorder instead. ──
          if (pendingBoomerangRef.current) {
            pendingBoomerangRef.current = false;
            const bounce: CreatorInitialMedia[] = [
              media,
              { ...media, id: makeStableId('capture'), reversed: true },
            ];
            if (onCaptureBatch && !isVisualSearch) {
              onCaptureBatch(bounce);
            } else {
              setMultiCaptures((prev) => [...prev, ...bounce]);
            }
          } else if (multiCaptureMode && !isVisualSearch) {
            // ── Multi-capture: accumulate directly to the staging tray ──
            setMultiCaptures((prev) => [...prev, media]);
          } else {
            setCapturedKind('video');
            setCapturedMetadata({ durationMs, mimeType: 'video/mp4' });
            setCapturedUri(uri);
          }
          CreatorAnalytics.captureVideo(isPoster ? 'poster' : 'look', Date.now() - startTime);
          // Cleanup UI state
          setIsRecording(false);
          setIsMutedRecording(false);
          if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
          }
          recordingProgress.value = withSpring(0, spring.entrance);
          recorderRef.current = null;
        },
        (_error) => {
          // onRecordingError
          pendingBoomerangRef.current = false;
          show(t('capture.toastRecordFailed'), 'error');
          setIsRecording(false);
          setIsMutedRecording(false);
          if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
          }
          recordingProgress.value = withSpring(0, spring.entrance);
          recorderRef.current = null;
        },
      );
    } catch {
      show(t('capture.toastRecordStartFailed'), 'error');
      setIsRecording(false);
      setIsMutedRecording(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      recordingProgress.value = withSpring(0, spring.entrance);
    }
  }, [cameraReady, isRecording, haptic, reducedMotion, recordingProgress, recordingRingScale, show, t, spring, captureFlash, isPoster, multiCaptureMode, isVisualSearch, speedMode, greenScreenSettings, cameraEffect, videoOutput, capturePermissions, pressHeldRef, setMultiCaptures, setCapturedKind, setCapturedMetadata, setCapturedUri, requestRecorderStop, onCaptureBatch, captureGridLayout]);

  // ── Hands-free countdown → auto-record ──
  // Starts a 3-second countdown with haptic ticks, then begins recording.
  // Recording auto-stops at HANDS_FREE_DEFAULT_DURATION. The user can
  // tap the shutter to stop early.
  const startHandsFreeCapture = useCallback(async () => {
    if (!cameraRef.current || isRecording || handsFreeCountdown !== null) return;
    haptic.medium(); // medium on countdown start
    const token = ++handsFreeTokenRef.current;

    for (let i = HANDS_FREE_COUNTDOWN; i > 0; i--) {
      setHandsFreeCountdown(i);
      // Reanimated spring countdown: scale 1.5→1.0 bouncy + fade in/out
      if (!reducedMotion) {
        countdownScale.value = 1.5;
        countdownOpacity.value = 0;
        countdownScale.value = withSpring(1, spring.lift);
        countdownOpacity.value = withSequence(
          withTiming(1, { duration: Motion.duration.fast }),
          withDelay(700, withTiming(0, { duration: Motion.duration.normal })),
        );
      } else {
        countdownScale.value = 1;
        countdownOpacity.value = 1;
        countdownOpacity.value = withDelay(800, withTiming(0, { duration: Motion.duration.instant }));
      }
      haptic.light(); // tick on each number
      await new Promise((r) => setTimeout(r, 1000));
      if (handsFreeTokenRef.current !== token) {
        // Cancelled mid-countdown — leave without starting a recording.
        setHandsFreeCountdown(null);
        return;
      }
    }
    setHandsFreeCountdown(null);

    // Begin recording with the hands-free duration
    beginVideoRecording(HANDS_FREE_DEFAULT_DURATION);
  }, [cameraRef, isRecording, handsFreeCountdown, haptic, reducedMotion, countdownScale, countdownOpacity, spring, beginVideoRecording]);

  // ── Boomerang capture ──
  // Tap fires one capped take; pendingBoomerangRef tells the recorder's
  // finish callback to emit the forward+reverse pair instead of a single
  // clip. The user can tap the shutter again to stop early — a shortened
  // take still bounces.
  const startBoomerang = useCallback(() => {
    if (!cameraReady || isRecording || photoboothActive || !videoOutput) return;
    pendingBoomerangRef.current = true;
    void beginVideoRecording(BOOMERANG_DURATION_MS);
  }, [cameraReady, isRecording, photoboothActive, videoOutput, beginVideoRecording]);

  // ── Shared photo media builder ──
  // One construction for every captured frame — takePhoto's multi-capture
  // and direct-to-edit paths, and each photobooth strip shot — so capture
  // metadata (effect, green screen, layout collage) is identical however
  // the photo was fired.
  const buildPhotoMedia = useCallback((
    uri: string,
    metadata: CapturedMediaMetadata,
  ): CreatorInitialMedia => {
    const media: CreatorInitialMedia = {
      id: makeStableId('capture'),
      uri,
      kind: 'image',
      ...metadata };
    if (cameraEffect !== 'none') {
      media.cameraEffect = cameraEffect;
    }
    if (greenScreenSettings) {
      media.greenScreen = { ...greenScreenSettings };
    }
    // Camera layout mode — seeds the shared gridLayout payload field so
    // the layer tiles N×N on every renderer (IG Layout-in-camera).
    if (captureGridLayout) {
      media.gridLayout = { ...captureGridLayout };
    }
    return media;
  }, [cameraEffect, greenScreenSettings, captureGridLayout]);

  // ── Photobooth: N-shot strip on one shutter tap ──
  // Each frame is a REAL VisionCamera capturePhoto preceded by a beat
  // (haptic tick + stepper advance). Captures accumulate locally and
  // commit as ONE batch at the end — a cancelled strip drops nothing
  // into the tray or the entry flow (the strip is atomic, IG grammar).
  const startPhotobooth = useCallback(async () => {
    if (!cameraRef.current || !cameraReady || isRecording || photoboothActive || isCapturingRef.current || !photoOutput) return;
    haptic.medium(); // medium on sequence start — same as takePhoto's shutter fire
    const token = ++photoboothTokenRef.current;
    setPhotoboothActive(true);
    setPhotoboothFrame(0);
    const frames: CreatorInitialMedia[] = [];
    let failed = false;
    try {
      for (let i = 0; i < PHOTOBOOTH_FRAME_COUNT; i++) {
        setPhotoboothFrame(i);
        haptic.light(); // tick on each beat
        // The beat is the recompose window — short, honest, and the only
        // pacing the stepper needs (Snap/IG show the strip filling, not a
        // numeric countdown).
        await new Promise((r) => setTimeout(r, PHOTOBOOTH_BEAT_MS));
        if (photoboothTokenRef.current !== token) return;
        const photo = await photoOutput.capturePhoto(
          { flashMode: flash },
          {},
        );
        if (photoboothTokenRef.current !== token) {
          photo.dispose();
          return;
        }
        const metadata: CapturedMediaMetadata = {
          width: photo.width,
          height: photo.height,
          mimeType: getPhotoMimeType(photo.containerFormat) };
        const filePath = await photo.saveToTemporaryFileAsync();
        photo.dispose();
        // Capture flash — the same per-shot completion signal takePhoto
        // gives; the haptic already fired at the beat.
        if (!reducedMotion) {
          captureFlash.value = withSequence(
            withTiming(0.8, { duration: Motion.duration.touch, easing: Motion.easing.entrance }),
            withTiming(0, { duration: Motion.duration.fast, easing: Motion.easing.exit })
          );
        }
        frames.push(buildPhotoMedia(`file://${filePath}`, metadata));
        haptic.medium(); // medium on each real capture
      }
    } catch {
      // A mid-strip failure discards the partial strip — a truncated
      // sequence is not the atomic unit the user armed (same discard
      // contract as cancel).
      failed = true;
      if (photoboothTokenRef.current === token) {
        show(t('capture.toastCaptureFailed'), 'error');
      }
    }
    if (photoboothTokenRef.current !== token) return;
    setPhotoboothActive(false);
    setPhotoboothFrame(0);
    if (failed || frames.length === 0) return;
    // Hand the strip to the entry flow exactly like a gallery multi-pick —
    // onCaptureBatch is the same path the staging tray's Done takes.
    if (onCaptureBatch && !isVisualSearch) {
      onCaptureBatch(frames);
    } else {
      setMultiCaptures((prev) => [...prev, ...frames]);
    }
  }, [cameraRef, cameraReady, isRecording, photoboothActive, photoOutput, haptic, flash, reducedMotion, captureFlash, buildPhotoMedia, show, t, onCaptureBatch, isVisualSearch, setMultiCaptures]);

  // ── Capture with optional timer ──
  const takePhoto = useCallback(async () => {
    // isCapturingRef swallows a fast second tap during the in-flight
    // capture window — the shutter stays visually live (busy state) but
    // cannot stack a second native capturePhoto on the session.
    if (!cameraRef.current || !cameraReady || countdown !== null || photoboothActive || isCapturingRef.current) return;

    if (timerOption > 0) {
      haptic.medium(); // medium on countdown start
      const token = ++photoCountdownTokenRef.current;
      for (let i = timerOption; i > 0; i--) {
        setCountdown(i);
        // Reanimated spring countdown: scale 1.5→1.0 bouncy + fade in/out
        if (!reducedMotion) {
          countdownScale.value = 1.5;
          countdownOpacity.value = 0;
          countdownScale.value = withSpring(1, spring.lift);
          countdownOpacity.value = withSequence(
            withTiming(1, { duration: Motion.duration.fast }),
            withDelay(700, withTiming(0, { duration: Motion.duration.normal })),
          );
        } else {
          countdownScale.value = 1;
          countdownOpacity.value = 1;
          countdownOpacity.value = withDelay(800, withTiming(0, { duration: Motion.duration.instant }));
        }
        haptic.light(); // tick on each number
        await new Promise((r) => setTimeout(r, 1000));
        if (photoCountdownTokenRef.current !== token) {
          // Cancelled mid-countdown — do not capture.
          setCountdown(null);
          return;
        }
      }
      setCountdown(null);
    }

    try {
      // Mark the capture window synchronously — the shutter's busy state
      // and every entry guard read this before the first await resolves.
      isCapturingRef.current = true;
      setIsCapturing(true);
      // Immediate haptic the instant the shutter fires — before the async
      // capture completes — so the user feels instant response.
      haptic.medium();
      const captureStart = Date.now();
      // vision-camera V5: capturePhoto returns an in-memory Photo object.
      // Save to temp file and dispose to free native memory.
      const photo = await photoOutput.capturePhoto(
        { flashMode: flash },
        {},
      );
      const photoMetadata: CapturedMediaMetadata = {
        width: photo.width,
        height: photo.height,
        mimeType: getPhotoMimeType(photo.containerFormat) };
      const filePath = await photo.saveToTemporaryFileAsync();
      const photoUri = `file://${filePath}`;
      photo.dispose();
      const captureLatencyMs = Date.now() - captureStart;
      if (photoUri) {
        // Capture flash — white overlay 0→0.8→0 over 200ms. This is the
        // capture completion feedback signal (the haptic already fired at
        // shutter press). Runs regardless of whether the capture goes
        // direct-to-editor or through the review overlay.
        if (!reducedMotion) {
          captureFlash.value = withSequence(
            withTiming(0.8, { duration: Motion.duration.touch, easing: Motion.easing.entrance }),
            withTiming(0, { duration: Motion.duration.fast, easing: Motion.easing.exit })
          );
        }
        setCapturedKind('image');
        setCapturedMetadata(photoMetadata);
        // ── Multi-capture: accumulate directly to the staging tray ──
        // When multi-capture is explicitly enabled, photo captures pile up
        // silently — no per-capture review overlay. The user finishes via
        // the Done button in the staging tray. Visual search is excluded
        // (different intent — single capture with a confirm step).
        if (multiCaptureMode && !isVisualSearch) {
          setMultiCaptures((prev) => [...prev, buildPhotoMedia(photoUri, photoMetadata)]);
        } else if (!!onCaptureBatch && !isVisualSearch) {
          // ── Single-capture direct-to-edit (poster/look) ──
          // Per .devin/surfaces/creator-poster.md: in poster/look mode
          // a single photo capture goes direct-to-editor with no quick-review
          // overlay — the capture commits and retake/undo lives in the editor,
          // preserving the continuous gesture. This path is reached when the
          // user has explicitly toggled multi-capture OFF in Tools.
          onCaptureBatch([buildPhotoMedia(photoUri, photoMetadata)]);
        } else {
          // Review overlay (visual search, or legacy single capture)
          setCapturedUri(photoUri);
        }
        // ── Capture latency telemetry ──
        // Tracks shutter-to-photo-ready time so we can monitor camera
        // performance regressions across devices and OS versions.
        CreatorAnalytics.capturePhoto(isPoster ? 'poster' : 'look', captureLatencyMs);
      }
    } catch {
      show(t('capture.toastCaptureFailed'), 'error');
    } finally {
      isCapturingRef.current = false;
      setIsCapturing(false);
    }
  }, [photoOutput, flash, cameraReady, countdown, photoboothActive, haptic, reducedMotion, show, t, timerOption, countdownScale, countdownOpacity, captureFlash, spring, onCaptureBatch, isVisualSearch, multiCaptureMode, isPoster, buildPhotoMedia, setCapturedKind, setCapturedMetadata, setCapturedUri, setMultiCaptures, cameraRef]);

  // ── Cleanup recording on unmount / interruption ──
  useEffect(() => {
    return () => {
      // Deactivate the camera first so the native CameraSession releases
      // the device immediately, before we stop recording. This prevents
      // "A resource failed to call release" finalizer warnings.
      setCameraActive(false);
      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      // Stop any active native recording to prevent orphaned recordings
      // (deduped — a manual/auto stop may already be in flight).
      if (recorderRef.current) {
        requestRecorderStop();
        recorderRef.current = null;
      }
      // Cancel any in-progress countdowns / capture sequences
      handsFreeTokenRef.current += 1;
      photoCountdownTokenRef.current += 1;
      photoboothTokenRef.current += 1;
      pendingBoomerangRef.current = false;
    };
  }, [setCameraActive, requestRecorderStop]);

  // ── Cleanup recording on app background ────────────────────────────
  // When the app goes to background (user switches apps, notification
  // overlay, etc.), stop any active recording immediately. An orphaned
  // recording promise on background can hang indefinitely on iOS.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'background' || state === 'inactive') {
        if (recorderRef.current) {
          requestRecorderStop();
        }
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
      }
    });
    return () => subscription.remove();
  }, [requestRecorderStop]);

  return {
    isRecording,
    isCapturing,
    isRecordingSV,
    recordingElapsed,
    isMutedRecording,
    recordingProgress,
    recordingRingScale,
    countdown,
    setCountdown,
    photoCountdownTokenRef,
    handsFreeMode,
    handsFreeCountdown,
    toggleHandsFree,
    cancelHandsFreeCountdown,
    startHandsFreeCapture,
    photoboothMode,
    togglePhotobooth,
    photoboothActive,
    photoboothFrame,
    startPhotobooth,
    cancelPhotobooth,
    boomerangMode,
    toggleBoomerang,
    startBoomerang,
    stopRecording,
    beginVideoRecording,
    takePhoto,
    countdownTextStyle,
  };
}
