/**
 * Capture modes — photobooth strip, boomerang bounce pair, layout collage.
 *
 * Photobooth: one shutter tap fires PHOTOBOOTH_FRAME_COUNT real
 * capturePhoto calls with a beat between shots, then commits the whole
 * strip as one CreatorInitialMedia[] batch (same path as a gallery
 * multi-pick). A cancelled or failed strip commits nothing.
 *
 * Boomerang: one tap records a capped take whose finish callback hands a
 * forward+reverse pair to the entry flow — the second leg carries
 * `reversed` so the existing payload.reversed pipeline plays the bounce.
 *
 * Layout: `captureGridLayout` attaches the shared gridLayout payload
 * field to every built capture (the seeded layer tiles N×N).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const callbacks: {
    onFinished: ((filePath: string) => void) | null;
    onError: ((error: unknown) => void) | null;
  } = { onFinished: null, onError: null };
  const capturePhoto = vi.fn(async () => ({
    width: 3000,
    height: 4000,
    containerFormat: 'jpeg',
    saveToTemporaryFileAsync: async () => '/tmp/shot.jpg',
    dispose: () => {},
  }));
  const makeRecorder = () => ({
    startRecording: vi.fn(
      async (
        onFinished: (filePath: string) => void,
        onError: (error: unknown) => void,
      ) => {
        callbacks.onFinished = onFinished;
        callbacks.onError = onError;
      },
    ),
    stopRecording: vi.fn(() => Promise.resolve()),
  });
  const haptic = { medium: vi.fn(), light: vi.fn(), selection: vi.fn() };
  return { callbacks, capturePhoto, makeRecorder, haptic };
});

vi.mock('react-native-vision-camera', () => ({
  usePhotoOutput: () => ({ capturePhoto: hoisted.capturePhoto }),
  useVideoOutput: () => ({ createRecorder: vi.fn() }),
}));
vi.mock('react-native-reanimated', () => ({
  useSharedValue: (v: unknown) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  withSpring: (v: unknown) => v,
  withTiming: (v: unknown) => v,
  withSequence: (...args: unknown[]) => args[args.length - 1],
  withDelay: (_d: number, v: unknown) => v,
  Easing: new Proxy({}, { get: () => () => (x: number) => x }),
}));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => hoisted.haptic,
}));
vi.mock('../../hooks/useMotionConfig', () => ({
  useMotionConfig: () => ({ spring: { tap: {}, entrance: {}, lift: {} } }),
}));
vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn() }),
}));
vi.mock('../shared/creatorAnalytics', () => ({
  CreatorAnalytics: { captureVideo: vi.fn(), capturePhoto: vi.fn() },
}));

import {
  useCameraRecording,
  type UseCameraRecordingOptions,
  type UseCameraRecordingResult,
} from './useCameraRecording';
import {
  PHOTOBOOTH_FRAME_COUNT,
  PHOTOBOOTH_BEAT_MS,
} from './captureConstants';
import type { CreatorInitialMedia } from '../../navigation/types';

afterEach(() => {
  hoisted.callbacks.onFinished = null;
  hoisted.callbacks.onError = null;
  hoisted.capturePhoto.mockClear();
  hoisted.haptic.medium.mockClear();
  hoisted.haptic.light.mockClear();
  hoisted.haptic.selection.mockClear();
  vi.useRealTimers();
});

interface HarnessOverrides {
  onCaptureBatch?: (captures: CreatorInitialMedia[]) => void;
  captureGridLayout?: UseCameraRecordingOptions['captureGridLayout'];
  multiCaptureMode?: boolean;
}

function mount(overrides: HarnessOverrides = {}): {
  view: TestRenderer.ReactTestRenderer;
  state: () => UseCameraRecordingResult;
  batch: ReturnType<typeof vi.fn>;
  setMultiCaptures: ReturnType<typeof vi.fn>;
} {
  let state: UseCameraRecordingResult | undefined;
  const batch = vi.fn();
  const setMultiCaptures = vi.fn((updater: unknown) => {
    if (typeof updater === 'function') {
      (updater as (prev: CreatorInitialMedia[]) => CreatorInitialMedia[])([]);
    }
  });
  const options: UseCameraRecordingOptions = {
    cameraRef: { current: {} as never },
    cameraReady: true,
    photoOutput: {
      capturePhoto: hoisted.capturePhoto,
    } as unknown as UseCameraRecordingOptions['photoOutput'],
    videoOutput: {
      createRecorder: vi.fn(async () => hoisted.makeRecorder()),
    } as unknown as UseCameraRecordingOptions['videoOutput'],
    flash: 'off',
    timerOption: 0,
    capturePermissions: {
      shouldRecordAudio: true,
      micGranted: true,
      micState: 'granted',
      requestMic: async () => {},
    } as unknown as UseCameraRecordingOptions['capturePermissions'],
    haptic: hoisted.haptic as never,
    reducedMotion: true,
    spring: { tap: {}, entrance: {}, lift: {} } as never,
    show: vi.fn(),
    isPoster: true,
    isVisualSearch: false,
    speedMode: '1',
    cameraEffect: 'none',
    greenScreenSettings: null,
    captureGridLayout: overrides.captureGridLayout ?? null,
    // `undefined` is meaningful: an explicit absent batch handler routes
    // sequences to the staging tray (the `in` check keeps ?? from
    // silently substituting the spy for a deliberate undefined).
    ...('onCaptureBatch' in overrides
      ? { onCaptureBatch: overrides.onCaptureBatch }
      : { onCaptureBatch: batch }),
    captureFlash: { value: 0 } as never,
    pressHeldRef: { current: true },
    setCameraActive: vi.fn(),
    review: {
      multiCaptureMode: overrides.multiCaptureMode ?? false,
      setMultiCaptures,
      setCapturedUri: vi.fn(),
      setCapturedKind: vi.fn(),
      setCapturedMetadata: vi.fn(),
    },
  };
  function Harness(): React.ReactElement | null {
    state = useCameraRecording(options);
    return null;
  }
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(React.createElement(Harness));
  });
  return { view, state: () => state!, batch, setMultiCaptures };
}

describe('photobooth mode', () => {
  it('fires the full strip of real captures with beats, then commits one batch', async () => {
    vi.useFakeTimers();
    const { view, state, batch } = mount();
    act(() => { state().togglePhotobooth(); });
    expect(state().photoboothMode).toBe(true);

    let pending!: Promise<void>;
    act(() => { pending = state().startPhotobooth(); });
    expect(state().photoboothActive).toBe(true);
    expect(hoisted.haptic.medium).toHaveBeenCalledTimes(1); // sequence start

    for (let i = 0; i < PHOTOBOOTH_FRAME_COUNT; i++) {
      expect(state().photoboothFrame).toBe(i);
      // One beat (light tick) precedes every real capturePhoto call.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(PHOTOBOOTH_BEAT_MS + 10);
      });
      expect(hoisted.capturePhoto).toHaveBeenCalledTimes(i + 1);
    }
    await act(async () => { await pending; });

    expect(state().photoboothActive).toBe(false);
    expect(batch).toHaveBeenCalledTimes(1);
    const frames = batch.mock.calls[0]![0] as CreatorInitialMedia[];
    expect(frames).toHaveLength(PHOTOBOOTH_FRAME_COUNT);
    for (const frame of frames) {
      expect(frame.kind).toBe('image');
      expect(frame.uri).toBe('file:///tmp/shot.jpg');
      // Captures keep full-bleed — no fitNatural flag (camera grammar).
      expect(frame.fitNatural).toBeUndefined();
    }
    // Every frame carries its own stable id.
    expect(new Set(frames.map((f) => f.id)).size).toBe(PHOTOBOOTH_FRAME_COUNT);
    act(() => view.unmount());
  });

  it('commits nothing when the sequence is cancelled mid-strip', async () => {
    vi.useFakeTimers();
    const { view, state, batch } = mount();
    let pending!: Promise<void>;
    act(() => { pending = state().startPhotobooth(); });
    // Let one shot land, then cancel during the next beat.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PHOTOBOOTH_BEAT_MS + 10);
    });
    expect(hoisted.capturePhoto).toHaveBeenCalledTimes(1);
    act(() => { state().cancelPhotobooth(); });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PHOTOBOOTH_BEAT_MS * PHOTOBOOTH_FRAME_COUNT);
      await pending;
    });
    expect(state().photoboothActive).toBe(false);
    expect(hoisted.capturePhoto).toHaveBeenCalledTimes(1);
    expect(batch).not.toHaveBeenCalled();
    act(() => view.unmount());
  });

  it('falls back to the staging tray when no batch handler exists', async () => {
    vi.useFakeTimers();
    const batch = vi.fn();
    const { view, state, setMultiCaptures } = mount({ onCaptureBatch: undefined });
    void batch;
    let pending!: Promise<void>;
    act(() => { pending = state().startPhotobooth(); });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(
        PHOTOBOOTH_BEAT_MS * PHOTOBOOTH_FRAME_COUNT + 100,
      );
      await pending;
    });
    expect(setMultiCaptures).toHaveBeenCalledTimes(1);
    act(() => view.unmount());
  });

  it('photobooth and hands-free arm exclusively', () => {
    const { view, state } = mount();
    act(() => { state().togglePhotobooth(); });
    act(() => { state().toggleHandsFree(); });
    expect(state().handsFreeMode).toBe(true);
    expect(state().photoboothMode).toBe(false);
    act(() => { state().togglePhotobooth(); });
    expect(state().photoboothMode).toBe(true);
    expect(state().handsFreeMode).toBe(false);
    act(() => view.unmount());
  });
});

describe('boomerang mode', () => {
  it('hands a forward+reverse pair to the entry flow on finish', async () => {
    const { view, state, batch } = mount();
    act(() => { state().toggleBoomerang(); });
    expect(state().boomerangMode).toBe(true);
    await act(async () => { state().startBoomerang(); });
    expect(state().isRecording).toBe(true);

    // Finish the take — the pair commits as one batch.
    act(() => { hoisted.callbacks.onFinished?.('/tmp/take.mp4'); });
    expect(state().isRecording).toBe(false);
    expect(batch).toHaveBeenCalledTimes(1);
    const pair = batch.mock.calls[0]![0] as CreatorInitialMedia[];
    expect(pair).toHaveLength(2);
    expect(pair[0]!.kind).toBe('video');
    expect(pair[0]!.reversed).toBeUndefined();
    expect(pair[1]!.reversed).toBe(true);
    // Same source clip — the bounce is a render-pipeline read, not a
    // second take.
    expect(pair[1]!.uri).toBe(pair[0]!.uri);
    expect(pair[1]!.id).not.toBe(pair[0]!.id);
    act(() => view.unmount());
  });

  it('a failed take commits nothing and resets the pending flag', async () => {
    const { view, state, batch } = mount();
    await act(async () => { state().startBoomerang(); });
    act(() => { hoisted.callbacks.onError?.(new Error('disk full')); });
    expect(state().isRecording).toBe(false);
    expect(batch).not.toHaveBeenCalled();

    // A later normal take must not inherit the boomerang commit path.
    await act(async () => { await state().beginVideoRecording(); });
    act(() => { hoisted.callbacks.onFinished?.('/tmp/normal.mp4'); });
    expect(batch).not.toHaveBeenCalled();
    act(() => view.unmount());
  });
});

describe('layout capture mode', () => {
  it('attaches the shared gridLayout field to captured media', async () => {
    const { view, state, setMultiCaptures } = mount({
      captureGridLayout: { size: 3, introMs: 0 },
      multiCaptureMode: true,
    });
    await act(async () => { await state().takePhoto(); });
    expect(hoisted.capturePhoto).toHaveBeenCalledTimes(1);
    const updater = setMultiCaptures.mock.calls[0]![0] as (
      prev: CreatorInitialMedia[],
    ) => CreatorInitialMedia[];
    const [media] = updater([]);
    expect(media!.gridLayout).toEqual({ size: 3, introMs: 0 });
    act(() => view.unmount());
  });

  it('leaves gridLayout absent in the default framing', async () => {
    const { view, state, setMultiCaptures } = mount({ multiCaptureMode: true });
    await act(async () => { await state().takePhoto(); });
    const updater = setMultiCaptures.mock.calls[0]![0] as (
      prev: CreatorInitialMedia[],
    ) => CreatorInitialMedia[];
    const [media] = updater([]);
    expect(media!.gridLayout).toBeUndefined();
    act(() => view.unmount());
  });
});
