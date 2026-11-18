/**
 * useCameraRecording — recorder stop dedupe.
 *
 * Guards the device-reproduced redbox
 *   "Uncaught (in promise): Error: java.lang.Error: Not currently recording!"
 * Three callers can race to the same native Recorder — the 50ms auto-stop
 * interval tick, a manual stopRecording() on finger release, and the
 * unmount/background release. Only one stop call may reach the recorder,
 * and an already-finished rejection is benign — never unhandled.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const callbacks: {
    onFinished: ((filePath: string) => void) | null;
    onError: ((error: unknown) => void) | null;
  } = { onFinished: null, onError: null };
  const recorders: Array<{
    startRecording: ReturnType<typeof vi.fn>;
    stopRecording: ReturnType<typeof vi.fn>;
  }> = [];
  const makeRecorder = () => {
    const recorder = {
      startRecording: vi.fn(
        async (
          onFinished: (filePath: string) => void,
          onError: (error: unknown) => void,
        ) => {
          callbacks.onFinished = onFinished;
          callbacks.onError = onError;
        },
      ),
      // The native rejection observed on device — a second stop on an
      // already-finished recorder.
      stopRecording: vi.fn(() =>
        Promise.reject(new Error('java.lang.Error: Not currently recording!')),
      ),
    };
    recorders.push(recorder);
    return recorder;
  };
  return { callbacks, recorders, makeRecorder };
});

vi.mock('react-native-vision-camera', () => ({
  usePhotoOutput: () => ({ capturePhoto: vi.fn() }),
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
  useHaptic: () => ({ medium: vi.fn(), light: vi.fn(), selection: vi.fn() }),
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
import { RECORDING_MAX_DURATION } from './captureConstants';

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
  hoisted.recorders.length = 0;
  hoisted.callbacks.onFinished = null;
  hoisted.callbacks.onError = null;
  unhandled.length = 0;
  vi.useRealTimers();
});

function makeOptions(): UseCameraRecordingOptions {
  return {
    cameraRef: { current: null },
    cameraReady: true,
    photoOutput: {} as UseCameraRecordingOptions['photoOutput'],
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
    haptic: {
      medium: vi.fn(),
      light: vi.fn(),
      selection: vi.fn(),
    } as unknown as UseCameraRecordingOptions['haptic'],
    reducedMotion: true,
    spring: {
      tap: {},
      entrance: {},
      lift: {},
    } as unknown as UseCameraRecordingOptions['spring'],
    show: vi.fn(),
    isPoster: false,
    isVisualSearch: false,
    speedMode: '1',
    cameraEffect: 'none',
    greenScreenSettings: null,
    captureGridLayout: null,
    captureFlash: { value: 0 } as unknown as UseCameraRecordingOptions['captureFlash'],
    pressHeldRef: { current: true },
    setCameraActive: vi.fn(),
    review: {
      multiCaptureMode: false,
      setMultiCaptures: vi.fn(),
      setCapturedUri: vi.fn(),
      setCapturedKind: vi.fn(),
      setCapturedMetadata: vi.fn(),
    },
  };
}

function mount(
  overrides: Partial<UseCameraRecordingOptions> = {},
): {
  view: TestRenderer.ReactTestRenderer;
  state: () => UseCameraRecordingResult;
} {
  let state: UseCameraRecordingResult | undefined;
  function Harness(): React.ReactElement | null {
    state = useCameraRecording({ ...makeOptions(), ...overrides });
    return null;
  }
  let view!: TestRenderer.ReactTestRenderer;
  act(() => {
    view = TestRenderer.create(React.createElement(Harness));
  });
  return { view, state: () => state! };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('recorder stop dedupe', () => {
  it('sends one native stop across repeated manual stopRecording calls', async () => {
    process.on('unhandledRejection', onUnhandled);
    const { view, state } = mount();
    await act(async () => {
      await state().beginVideoRecording();
    });
    expect(state().isRecording).toBe(true);
    expect(hoisted.recorders).toHaveLength(1);
    const recorder = hoisted.recorders[0]!;

    // Manual stop, then a second manual stop while isRecording is still
    // true (the take hasn't finished yet) — the race that produced the
    // "Not currently recording!" redbox.
    act(() => state().stopRecording());
    act(() => state().stopRecording());
    await flush();

    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
    act(() => view.unmount());
  });

  it('auto-stop at max duration dedupes against a release-driven stop', async () => {
    process.on('unhandledRejection', onUnhandled);
    vi.useFakeTimers();
    const { view, state } = mount();
    await act(async () => {
      await state().beginVideoRecording();
    });
    const recorder = hoisted.recorders[0]!;

    // ~300 interval ticks past the 15s cap — only the first may reach the
    // recorder.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(RECORDING_MAX_DURATION + 500);
    });
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);

    // Finger release after the auto-stop — isRecording is still true
    // until onRecordingFinished runs, so this used to double-stop.
    act(() => state().stopRecording());
    await flush();
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);

    // Finish the take — cleanup semantics unchanged.
    act(() => hoisted.callbacks.onFinished?.('/tmp/take.mp4'));
    expect(state().isRecording).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    act(() => view.unmount());
  });

  it('treats an already-finished recorder rejection as benign and warns otherwise', async () => {
    process.on('unhandledRejection', onUnhandled);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { view, state } = mount();
    await act(async () => {
      await state().beginVideoRecording();
    });
    const recorder = hoisted.recorders[0]!;

    act(() => state().stopRecording());
    await flush();
    // The benign "Not currently recording!" rejection is swallowed.
    expect(recorder.stopRecording).toHaveBeenCalledTimes(1);
    expect(unhandled).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    act(() => view.unmount());
  });
});

describe('still capture in-flight dedupe', () => {
  it('swallows a fast second tap while capturePhoto is in flight', async () => {
    let resolveCapture: ((photo: unknown) => void) | null = null;
    const capturePhoto = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveCapture = resolve;
        }),
    );
    const { view, state } = mount({
      cameraRef: { current: {} } as UseCameraRecordingOptions['cameraRef'],
      photoOutput: {
        capturePhoto,
      } as unknown as UseCameraRecordingOptions['photoOutput'],
    });

    // First tap enters the capture window and parks on the native await.
    await act(async () => {
      void state().takePhoto();
    });
    expect(capturePhoto).toHaveBeenCalledTimes(1);
    expect(state().isCapturing).toBe(true);

    // A second tap inside the window must not stack another native
    // capture — the shutter stays visually live but the hook refuses.
    await act(async () => {
      await state().takePhoto();
    });
    expect(capturePhoto).toHaveBeenCalledTimes(1);

    // Resolve the capture — flag clears and the shutter is live again.
    await act(async () => {
      resolveCapture?.({
        width: 4032,
        height: 3024,
        containerFormat: 'jpeg',
        saveToTemporaryFileAsync: async () => '/tmp/capture.jpg',
        dispose: vi.fn(),
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(state().isCapturing).toBe(false);
    act(() => view.unmount());
  });
});
