/**
 * CameraLensStrip — the per-shutter effect strip.
 *
 * What this guards: the strip's leading edge is anchored to measured
 * shutter geometry (a numeric `left` inset — Yoga resolves `left: '50%'`
 * on an absolute child against the parent's *inner* width, which placed
 * the first tile 63px early on the device dump and collided with the
 * shutter), every CAMERA_EFFECTS id renders a real preview disc (not an
 * icon glyph), and only the selected tile carries a label.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const colors = {
  scrimTextPrimary: '#FFFFFF',
  mediaOverlayScrim: 'rgba(0,0,0,0.4)',
};
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));
vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({ selection: vi.fn(), light: vi.fn(), medium: vi.fn() }),
}));
// ShutterButton's spring values are never exercised here, but the module
// imports reanimated — a worklet-free stand-in keeps the real module (and
// the real SHUTTER_SIZE) loadable.
vi.mock('react-native-reanimated', () => ({
  default: { createAnimatedComponent: (c: unknown) => c, View: 'ReanimatedView' },
  createAnimatedComponent: (c: unknown) => c,
  useSharedValue: (v: unknown) => ({ value: v }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  useAnimatedProps: (fn: () => unknown) => fn(),
  // AnimatedPressable cancels its press animations in its unmount cleanup; without this the
  // teardown of every tile threw.
  cancelAnimation: (_value: unknown) => {},
  withSpring: (v: unknown) => v,
  withTiming: (v: unknown) => v,
  withSequence: (...args: unknown[]) => args[args.length - 1],
  withDelay: (_d: number, v: unknown) => v,
  Easing: new Proxy({}, { get: () => () => (x: number) => x }),
}));
// Skia's native module isn't linked under vitest; the declarative nodes
// become host elements and the imperative surface returns truthy
// stand-ins so the develop-shader branch renders a Canvas per tile.
vi.mock('@shopify/react-native-skia', () => ({
  Canvas: 'SkiaCanvas',
  Rect: 'SkiaRect',
  Shader: 'SkiaShader',
  ImageShader: 'SkiaImageShader',
  Circle: 'SkiaCircle',
  Line: 'SkiaLine',
  FilterMode: { Linear: 'linear' },
  TileMode: { Clamp: 'clamp' },
  AlphaType: { Unpremul: 'unpremul' },
  ColorType: { RGBA_8888: 'rgba8888' },
  Skia: {
    RuntimeEffect: { Make: () => ({}) },
    Data: { fromBytes: () => ({}) },
    Image: { MakeImage: () => ({ width: () => 1089, height: () => 33 }) },
  },
}));

// Real i18n — the label assertions pin the real 'creator.camera.effects*'
// strings, so a missing key fails here.
import '../../../i18n/i18n';
import {
  CameraLensStrip,
  lensStripLeft,
  LENS_STRIP_GAP,
} from './CameraLensStrip';
import { CAMERA_EFFECTS } from './../camera/CameraEffectBar';
import type { CameraEffectId } from '../../core/camera/cameraEffects';
import { SHUTTER_SIZE } from './../camera/ShutterButton';
import { AccessibilityPreferencesProvider } from '../../../context/AccessibilityPreferencesContext';

function render(activeEffect: CameraEffectId) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      // The tiles are AnimatedPressable controls: the press primitive reads the app's
      // accessibility preferences for reduced motion, exactly as `App.tsx` supplies them to
      // every screen. Rendering the strip bare threw instead of measuring it, so the strip is
      // mounted inside the provider it actually runs under (the same treatment
      // `creator/look/composer/__tests__/LookOverflowMenu.test.tsx` gives its rows).
      <AccessibilityPreferencesProvider>
        <CameraLensStrip
          activeEffect={activeEffect}
          onSelectEffect={() => {}}
        />
      </AccessibilityPreferencesProvider>,
    );
  });
  return tree;
}

describe('lensStripLeft', () => {
  it('anchors the first tile at least 8dp right of the shutter edge', () => {
    // Any width: centre + half shutter + gap.
    expect(lensStripLeft(411.4286, 78, 8)).toBeCloseTo(252.7143, 3);
    expect(lensStripLeft(360) - (360 / 2 + SHUTTER_SIZE / 2)).toBe(LENS_STRIP_GAP);
    expect(lensStripLeft(320) - (320 / 2 + SHUTTER_SIZE / 2)).toBeGreaterThanOrEqual(8);
    // Invariant: the strip always starts ≥8dp past the shutter's right edge.
    for (const w of [280, 360, 411.4286, 430, 768]) {
      const stripStart = lensStripLeft(w);
      const shutterEdge = w / 2 + SHUTTER_SIZE / 2;
      expect(stripStart - shutterEdge).toBeGreaterThanOrEqual(8);
    }
  });

  it('matches the device-measured geometry (1080px @ 420dpi → 663px)', () => {
    // uiautomator: shutter [438,2127][642,2332]; first tile must start
    // right of 642px — the old '50%'+margin composition landed at 603px.
    const density = 420 / 160;
    const screenWidthDp = 1080 / density;
    expect(lensStripLeft(screenWidthDp) * density).toBeGreaterThan(642 + 8 * density - 1);
    expect(lensStripLeft(screenWidthDp) * density).toBeCloseTo(663.4, 0);
  });
});

describe('CameraLensStrip', () => {
  it('renders a preview disc and press target for every effect', () => {
    const tree = render('none');
    const canvases = tree.root.findAll(
      (n) => (n.type as unknown) === 'SkiaCanvas',
    );
    expect(canvases).toHaveLength(CAMERA_EFFECTS.length);
    for (const effect of CAMERA_EFFECTS) {
      const tile = tree.root.findByProps({ testID: `camera-lens-${effect.id}` });
      expect(tile.props.accessibilityRole).toBe('button');
      expect(tile.props.accessibilityState.selected).toBe(effect.id === 'none');
    }
    act(() => tree.unmount());
  });

  it('shows a label only under the selected tile', () => {
    const tree = render('vivid');
    // The label Text is the only node carrying numberOfLines — Pressables
    // and Skia discs never render text. RNW renders each Text as a
    // composite + host pair carrying the same props, so assert on the set
    // of rendered strings: one tile labelled means one string exists.
    const labelTexts = new Set(
      tree.root
        .findAll((n) => n.props?.numberOfLines === 1)
        .map((n) => n.props.children as string),
    );
    expect([...labelTexts]).toEqual(['Vivid']);
    act(() => tree.unmount());
  });

  it('marks only the selected tile in accessibilityState', () => {
    const tree = render('noir');
    for (const effect of CAMERA_EFFECTS) {
      const tile = tree.root.findByProps({ testID: `camera-lens-${effect.id}` });
      expect(tile.props.accessibilityState.selected).toBe(effect.id === 'noir');
    }
    const selected = tree.root.findByProps({ testID: 'camera-lens-noir' });
    expect(selected.props.accessibilityLabel).toContain('Noir');
    act(() => tree.unmount());
  });
});
