/**
 * Eyedropper spatial-sampler acceptance — criteria (b), (c), (d), (e).
 *
 * (a) pixel-exactness is gated in spatialSampling.test.ts against fixture
 * points; this file drives the component around that core:
 *
 *  - (b) a video source samples the frame the decoder produced at the
 *        supplied frame time — the seek is asserted in seconds, and the
 *        sampled pixels come from the decoded frame, not a thumbnail;
 *  - (c) exactly one commit per release; cancel commits nothing; a release
 *        in the letterbox commits nothing;
 *  - (d) the sampling state and the sampled hex are announced through a
 *        live region, and the palette-swatch fallback remains;
 *  - (e) the pan handlers are worklets that only write shared values: a
 *        drag of 50 moves performs zero additional pixel reads and zero
 *        commits — the expensive JS work happens once at decode and once
 *        at release.
 *
 * The skia surface, the RNGH gesture system, and the video decoder are
 * native behaviour and are stood in per-file, the pattern the crop-gesture
 * and camera-lens tests use. What is asserted here is the app's own
 * reaction: seek values, read counts, commit counts, announced copy.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Window: 200×200 surface; the fixture is 100×50 → scale 2, drawn
// 200×100, letterbox bands of 50px top and bottom. The sampling math is
// then exact: surface (x, y) with y ≥ 50 reads image ((x)/2, (y-50)/2).
vi.mock('react-native', async () => {
  const actual = await import('../../../__tests__/reactNativeTestSurface');
  const useWindowDimensions = () => ({ width: 200, height: 200, scale: 3, fontScale: 1 });
  return {
    ...actual,
    default: { ...actual.default, useWindowDimensions },
    useWindowDimensions,
  };
});

// ── Reanimated: shared values are mutable boxes that RECORD their writes
// (the mock recreates a box per render, so a test cannot hold the same
// reference across renders — the write log is the honest observation);
// the reaction fires on a microtask so "a frame decoded" lands outside
// render (calling it synchronously during render would setSession
// mid-render).
const sharedValueWrites = vi.hoisted(() => [] as unknown[]);
vi.mock('react-native-reanimated', () => {
  const ReactRuntime = require('react');
  const React = ReactRuntime.default ?? ReactRuntime;
  const createMock = (name: string) =>
    React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement(name, { ref, ...props }));
  return {
    default: {
      View: createMock('ReanimatedView'),
      Text: createMock('ReanimatedText'),
    },
    useSharedValue: (v: unknown) => {
      const box: { value: unknown } = { value: v };
      return new Proxy(box, {
        set(target, property, next) {
          if (property === 'value') sharedValueWrites.push(next);
          (target as Record<string, unknown>)[property as string] = next;
          return true;
        },
      });
    },
    useDerivedValue: (fn: () => unknown) => ({ value: fn() }),
    useAnimatedStyle: () => ({}),
    useAnimatedReaction: (read: () => unknown, react: (v: unknown) => void) => {
      queueMicrotask(() => react(read()));
    },
    runOnJS: (fn: (...args: unknown[]) => unknown) => fn,
  };
});

// ── RNGH: capture the pan callbacks so the test can drive the gesture.
const panCallbacks = vi.hoisted(() => ({
  handlers: {} as Record<string, ((event?: { x: number; y: number }) => void) | undefined>,
}));
vi.mock('react-native-gesture-handler', () => {
  const chain: Record<string, unknown> = {};
  const gesture = new Proxy(chain, {
    get(target, property: string) {
      if (property in target) return target[property];
      return (callback?: (event?: { x: number; y: number }) => void) => {
        if (callback) panCallbacks.handlers[property] = callback;
        return gesture;
      };
    },
  });
  return {
    Gesture: { Pan: () => gesture },
    GestureDetector: ({ children }: { children?: React.ReactNode }) => children ?? null,
  };
});

// ── Fixtures. The image encodes its own coordinates (r=x, g=y,
// b=(x+y)%256) so every sampled value is independently verifiable; the
// video frame is a distinct flat colour so a sample provably came from
// the FRAME, never from the image fixture.
const skiaMocks = vi.hoisted(() => ({
  /** When true, MakeImageFromEncoded fails — the honest-degradation test. */
  failDecode: { value: false },
  imageReadPixels: vi.fn((): Uint8Array => {
    const width = 100;
    const height = 50;
    const pixels = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        pixels[offset] = x % 256;
        pixels[offset + 1] = y % 256;
        pixels[offset + 2] = (x + y) % 256;
        pixels[offset + 3] = 255;
      }
    }
    return pixels;
  }),
  frameReadPixels: vi.fn((): Uint8Array => {
    const pixels = new Uint8Array(100 * 50 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 200;
      pixels[i + 1] = 100;
      pixels[i + 2] = 50;
      pixels[i + 3] = 255;
    }
    return pixels;
  }),
  currentFrame: { value: null as unknown },
  lastVideoOptions: null as {
    seek: { value: number | null };
    paused: { value: boolean };
  } | null,
}));

vi.mock('@shopify/react-native-skia', () => ({
  // The loader tests `'Skia' in mod` — the namespace must be present.
  Skia: {
    Data: { fromURI: vi.fn(async () => ({})) },
    Image: {
      MakeImageFromEncoded: vi.fn(() => {
        if (skiaMocks.failDecode.value) return null;
        return {
          getImageInfo: () => ({ width: 100, height: 50 }),
          readPixels: skiaMocks.imageReadPixels,
        };
      }),
    },
  },
  Canvas: 'SkiaCanvas',
  Image: 'SkiaImage',
  useVideo: vi.fn((source: string | null, options: { seek: { value: number | null }; paused: { value: boolean } }) => {
    skiaMocks.lastVideoOptions = options;
    return {
      currentFrame: source ? skiaMocks.currentFrame : { value: null },
      currentTime: { value: 0 },
      duration: 0,
      framerate: 0,
      rotation: 0,
      size: { width: 0, height: 0 },
    };
  }),
}));

// ── App boundaries: translator (key + params so the announced hex is
// assertable), theme, haptics, icons, press primitive, palette extraction.
const shared = vi.hoisted(() => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: shared.t }),
}));
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111', textSecondary: '#555', textMuted: '#999',
      brand: '#00f', dangerText: '#f00', successText: '#0a0',
      border: '#ddd', borderSubtle: '#eee',
      scrimTextPrimary: '#fff', scrimTextSecondary: '#ccc',
      mediaOverlayScrim: 'rgba(0,0,0,0.85)',
    },
  }),
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
const haptic = vi.hoisted(() => ({ light: vi.fn(), selection: vi.fn(), medium: vi.fn() }));
vi.mock('../../../hooks/useHaptic', () => ({ useHaptic: () => haptic }));

// AnimatedPressable is the press primitive — capture props instead of
// rendering; the assertions are about which controls exist and what they
// do when pressed.
const pressProps: Array<Record<string, unknown>> = [];
vi.mock('../../../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => {
    pressProps.push(props);
    return null;
  },
}));

const paletteMocks = vi.hoisted(() => ({
  extract: vi.fn(async () => [
    { color: { space: 'srgb' as const, r: 0.2, g: 0.4, b: 0.6, a: 1 }, weight: 0.5 },
    { color: { space: 'srgb' as const, r: 0.9, g: 0.8, b: 0.1, a: 1 }, weight: 0.5 },
  ]),
  fallback: vi.fn(() => []),
}));
vi.mock('../MediaPalette', () => ({
  extractMediaPalette: paletteMocks.extract,
  fallbackPalette: paletteMocks.fallback,
}));

import { Eyedropper, type SamplingSource } from '../Eyedropper';

const imageSource: SamplingSource = { uri: 'file:///media/photo.jpg', kind: 'image' };
const videoSource: SamplingSource = { uri: 'file:///media/clip.mp4', kind: 'video', frameMs: 2500 };

function renderedTexts(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => typeof node.props?.children === 'string')
    .map((node) => node.props.children as string);
}

function pressableByLabel(label: string): Record<string, unknown> | undefined {
  return pressProps.find((p) => p.accessibilityLabel === label);
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    // The Skia namespace resolves through a dynamic import (the bundle's
    // synchronous require path is unavailable under the harness) — drain
    // macrotasks so the module-runner promise settles inside act().
    for (let i = 0; i < 5; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  });
}

async function mountAndOpen(source: SamplingSource | undefined) {
  const onPick = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <Eyedropper mediaUris={[source?.uri ?? 'file:///media/a.jpg']} onPick={onPick} samplingSource={source} />,
    );
  });
  await flush();
  const trigger = pressableByLabel('color.sampleColor');
  expect(trigger, 'the spatial trigger renders when a sampling source is present').toBeTruthy();
  act(() => {
    void (trigger!.onPress as () => void)();
  });
  await flush();
  return { renderer, onPick };
}

beforeEach(() => {
  vi.clearAllMocks();
  pressProps.length = 0;
  panCallbacks.handlers = {};
  sharedValueWrites.length = 0;
  skiaMocks.currentFrame.value = null;
  skiaMocks.lastVideoOptions = null;
  skiaMocks.failDecode.value = false;
});

describe('Eyedropper — spatial sampler', () => {
  it('opens the sampler, decodes once, and renders the skia surface', async () => {
    const { renderer } = await mountAndOpen(imageSource);
    // One decode per open: readPixels ran exactly once.
    expect(skiaMocks.imageReadPixels).toHaveBeenCalledTimes(1);
    // The surface drew the decoded image contain-fit into the window.
    const skiaImage = renderer.root.findAll(
      (node) => (node.type as unknown) === 'SkiaImage' && node.props.fit === 'contain',
    );
    expect(skiaImage.length).toBeGreaterThan(0);
    expect(skiaImage[0]!.props.width).toBe(200);
    expect(skiaImage[0]!.props.height).toBe(200);
    renderer.unmount();
  });

  it('commits exactly one color on release, from the pixel under the finger', async () => {
    const { renderer, onPick } = await mountAndOpen(imageSource);
    const readsBefore = skiaMocks.imageReadPixels.mock.calls.length;

    // Drive the gesture: begin, 50 moves, release over image pixel (50, 0).
    // Surface (100.5, 50.5) → image (50.25, 0.25) → pixel (50, 0).
    act(() => {
      panCallbacks.handlers.onBegin?.({ x: 100.5, y: 50.5 });
      for (let i = 0; i < 50; i += 1) {
        panCallbacks.handlers.onChange?.({ x: 100.5, y: 50.5 });
      }
    });
    // (e) No per-frame JS work: the moves committed nothing and read no
    // pixels — the only JS reads were the decode and (about to be) the
    // release.
    expect(onPick).not.toHaveBeenCalled();
    expect(skiaMocks.imageReadPixels).toHaveBeenCalledTimes(readsBefore);

    act(() => {
      panCallbacks.handlers.onFinalize?.();
    });
    await flush();

    expect(onPick).toHaveBeenCalledTimes(1);
    const color = onPick.mock.calls[0]![0];
    expect(color.space).toBe('srgb');
    expect(color.r).toBeCloseTo(50 / 255, 4);
    expect(color.g).toBe(0);
    expect(color.b).toBeCloseTo(50 / 255, 4);
    expect(color.a).toBe(1);
    // The commit flashed the hex through the live region.
    const texts = renderedTexts(renderer);
    expect(texts.some((text) => text.startsWith('color.sampledColor') && text.includes('#320032'))).toBe(true);
    renderer.unmount();
  });

  it('commits nothing when the release lands in the letterbox', async () => {
    const { renderer, onPick } = await mountAndOpen(imageSource);
    act(() => {
      panCallbacks.handlers.onBegin?.({ x: 100, y: 10 });
      panCallbacks.handlers.onFinalize?.();
    });
    await flush();
    // Surface y=10 is above the drawn image (bands are 0..50) — no pixel
    // exists there, so nothing is committed rather than a scrim color.
    expect(onPick).not.toHaveBeenCalled();
    renderer.unmount();
  });

  it('cancel commits nothing', async () => {
    const { renderer, onPick } = await mountAndOpen(imageSource);
    const cancel = pressableByLabel('color.cancelSampling');
    expect(cancel).toBeTruthy();
    act(() => {
      void (cancel!.onPress as () => void)();
    });
    await flush();
    expect(onPick).not.toHaveBeenCalled();
    // The sampler closed: the surface is gone.
    const surfaces = renderer.root.findAll((node) => (node.type as unknown) === 'SkiaCanvas');
    expect(surfaces).toHaveLength(0);
    renderer.unmount();
  });

  it('announces the sampling state, then the sampled hex, and keeps the palette fallback', async () => {
    const { renderer, onPick } = await mountAndOpen(imageSource);
    await flush();
    // While sampling, the live region announces the state.
    expect(renderedTexts(renderer)).toContain('color.sampling');
    // The palette-swatch fallback remains inside the sampler (a11y path).
    const paletteSwatches = pressProps.filter((p) =>
      typeof p.accessibilityLabel === 'string' && p.accessibilityLabel.startsWith('color.pickColor'));
    expect(paletteSwatches.length).toBeGreaterThan(0);

    // Picking from the palette commits that color and closes the sampler.
    act(() => {
      void (paletteSwatches[0]!.onPress as () => void)();
    });
    await flush();
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick.mock.calls[0]![0]).toEqual({ space: 'srgb', r: 0.2, g: 0.4, b: 0.6, a: 1 });
    renderer.unmount();
  });

  it('a video source seeks to the displayed frame and samples the decoded frame', async () => {
    // The frame is available the moment the decoder is attached.
    skiaMocks.currentFrame.value = {
      getImageInfo: () => ({ width: 100, height: 50 }),
      readPixels: skiaMocks.frameReadPixels,
    };
    const { renderer, onPick } = await mountAndOpen(videoSource);
    await flush();

    // (b) The decoder was asked for the frame at the supplied time —
    // 2500ms expressed in the seconds the video API takes. The seek is
    // observed through the shared-value write log: the mock recreates
    // boxes per render, so the component's seek write is the assertion
    // surface. 2.5 is unique to the seek among this test's writes.
    expect(sharedValueWrites).toContain(2.5);
    expect(skiaMocks.lastVideoOptions?.paused.value).toBe(true);
    // The pixels came from the decoded FRAME, not the image fixture.
    expect(skiaMocks.frameReadPixels).toHaveBeenCalled();
    expect(skiaMocks.imageReadPixels).not.toHaveBeenCalled();

    // Surface (100.5, 50.5) over the flat frame color.
    act(() => {
      panCallbacks.handlers.onBegin?.({ x: 100.5, y: 50.5 });
      panCallbacks.handlers.onFinalize?.();
    });
    await flush();
    expect(onPick).toHaveBeenCalledTimes(1);
    const frameColor = onPick.mock.calls[0]![0];
    expect(frameColor.space).toBe('srgb');
    expect(frameColor.r).toBeCloseTo(200 / 255, 4);
    expect(frameColor.g).toBeCloseTo(100 / 255, 4);
    expect(frameColor.b).toBeCloseTo(50 / 255, 4);
    expect(frameColor.a).toBe(1);
    renderer.unmount();
  });

  it('a decode failure degrades honestly to the palette path', async () => {
    skiaMocks.failDecode.value = true;
    const { renderer, onPick } = await mountAndOpen(imageSource);
    // The honest failure copy renders; the palette fallback still works.
    expect(renderedTexts(renderer)).toContain('color.sampleFailed');
    const paletteSwatches = pressProps.filter((p) =>
      typeof p.accessibilityLabel === 'string' && p.accessibilityLabel.startsWith('color.pickColor'));
    expect(paletteSwatches.length).toBeGreaterThan(0);
    act(() => {
      void (paletteSwatches[0]!.onPress as () => void)();
    });
    await flush();
    expect(onPick).toHaveBeenCalledTimes(1);
    skiaMocks.failDecode.value = false;
    renderer.unmount();
  });
});

describe('Eyedropper — palette path (no sampling source)', () => {
  it('keeps the historical palette trigger and panel behaviour', async () => {
    const onPick = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <Eyedropper mediaUris={['file:///media/a.jpg']} onPick={onPick} />,
      );
    });
    await flush();
    const trigger = pressableByLabel('color.eyedropper');
    expect(trigger, 'without a sampling source the trigger is the palette one').toBeTruthy();
    act(() => {
      void (trigger!.onPress as () => Promise<void>)();
    });
    await flush();
    // The panel opened with the extracted swatches.
    const swatches = pressProps.filter((p) =>
      typeof p.accessibilityLabel === 'string' && p.accessibilityLabel.startsWith('color.pickColor'));
    expect(swatches.length).toBeGreaterThan(0);
    act(() => {
      void (swatches[0]!.onPress as () => void)();
    });
    await flush();
    expect(onPick).toHaveBeenCalledTimes(1);
    renderer.unmount();
  });
});
