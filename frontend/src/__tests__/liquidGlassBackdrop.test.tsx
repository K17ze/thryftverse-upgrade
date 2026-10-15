import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { View, Text } from 'react-native';
import { DARK_COLORS, LIGHT_COLORS } from '../constants/colors';

const device = vi.hoisted(() => ({
  os: 'android', version: '35', supported: false, dark: false,
  read: vi.fn<() => Promise<boolean>>(),
  remove: vi.fn(),
  preferenceChanged: null as ((enabled: boolean) => void) | null,
}));
vi.mock('react-native', async () => {
  const native = await import('./reactNativeTestSurface');
  return {
    ...native,
    Platform: { ...native.Platform, get OS() { return device.os; }, get Version() { return device.version; } },
    AccessibilityInfo: {
      ...native.AccessibilityInfo,
      isReduceTransparencyEnabled: device.read,
      addEventListener: (_event: string, callback: (enabled: boolean) => void) => {
        device.preferenceChanged = callback;
        return { remove: device.remove };
      },
    },
  };
});
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: device.dark ? DARK_COLORS : LIGHT_COLORS, isDark: device.dark }),
}));
vi.mock('../context/AccessibilityPreferencesContext', () => ({
  useAccessibilityPreferences: () => ({ reducedMotion: false }),
}));
vi.mock('expo-blur', () => ({ BlurView: (props: Record<string, unknown>) => React.createElement('blur-material', props) }));
vi.mock('@callstack/liquid-glass', () => ({
  get isLiquidGlassSupported() { return device.supported; },
  LiquidGlassView: (props: Record<string, unknown>) => React.createElement('glass-material', props),
}));
import { LiquidGlassBackdrop } from '../components/LiquidGlassBackdrop';

const host = (name: string) => name as React.ElementType;
async function renderBackdrop(props: React.ComponentProps<typeof LiquidGlassBackdrop> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<LiquidGlassBackdrop {...props}><Text>Actions retained</Text></LiquidGlassBackdrop>); });
  return tree;
}
function expectOpaque(tree: TestRenderer.ReactTestRenderer, color: string) {
  expect(tree.root.findAllByType(host('glass-material'))).toHaveLength(0);
  expect(tree.root.findAllByType(host('blur-material'))).toHaveLength(0);
  expect(materialStyle(tree).backgroundColor).toBe(color);
  expect(JSON.stringify(tree.toJSON())).toContain('Actions retained');
}
function materialStyle(tree: TestRenderer.ReactTestRenderer) {
  return Object.assign({}, ...tree.root.findByType(View).props.style.flat(Infinity));
}

describe('platform and accessibility material boundaries', () => {
  beforeEach(() => {
    device.os = 'android'; device.version = '35'; device.supported = false; device.dark = false;
    device.read.mockReset().mockResolvedValue(false);
    device.remove.mockReset(); device.preferenceChanged = null;
  });

  it.each([false, true])('keeps Android chrome opaque over content in dark=%s', async (dark) => {
    device.dark = dark;
    const tree = await renderBackdrop();
    expectOpaque(tree, (dark ? DARK_COLORS : LIGHT_COLORS).background);
    expect(device.read).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });

  it('does not infer native glass capability from iOS 26 alone', async () => {
    device.os = 'ios'; device.version = '26'; device.supported = false;
    const tree = await renderBackdrop({ intensity: 80, tint: 'dark' });
    expect(tree.root.findAllByType(host('glass-material'))).toHaveLength(0);
    expect(tree.root.findByType(host('blur-material')).props).toMatchObject({ intensity: 80, tint: 'dark' });
    await act(async () => tree.unmount());
  });

  it('waits for the actual iOS preference before introducing supported glass', async () => {
    device.os = 'ios'; device.supported = true;
    let resolve!: (enabled: boolean) => void;
    device.read.mockReturnValue(new Promise((done) => { resolve = done; }));
    const tree = await renderBackdrop({ interactive: true, effect: 'clear' });
    expectOpaque(tree, LIGHT_COLORS.background);
    await act(async () => resolve(false));
    expect(tree.root.findByType(host('glass-material')).props).toMatchObject({ interactive: true, effect: 'clear', colorScheme: 'light' });
    await act(async () => tree.unmount());
    expect(device.remove).toHaveBeenCalledOnce();
  });

  it('honors preference changes without an older initial read overwriting them', async () => {
    device.os = 'ios'; device.supported = true;
    let resolve!: (enabled: boolean) => void;
    device.read.mockReturnValue(new Promise((done) => { resolve = done; }));
    const tree = await renderBackdrop();
    await act(async () => device.preferenceChanged?.(false));
    expect(tree.root.findAllByType(host('glass-material'))).toHaveLength(1);
    await act(async () => resolve(true));
    expect(tree.root.findAllByType(host('glass-material'))).toHaveLength(1);
    await act(async () => device.preferenceChanged?.(true));
    expectOpaque(tree, LIGHT_COLORS.background);
    await act(async () => tree.unmount());
  });

  it('keeps a readable surface if the preference request fails, and recovers on a real event', async () => {
    device.os = 'ios'; device.supported = true;
    device.read.mockRejectedValue(new Error('Native preference unavailable'));
    const tree = await renderBackdrop();
    expectOpaque(tree, LIGHT_COLORS.background);
    await act(async () => device.preferenceChanged?.(false));
    expect(tree.root.findAllByType(host('glass-material'))).toHaveLength(1);
    await act(async () => tree.unmount());
  });

  it('preserves parent-owned overlay dimming and inline geometry when requested', async () => {
    const tree = await renderBackdrop({ absoluteFill: false, fallbackColor: 'transparent', style: [{ height: 48 }, { padding: 8 }] });
    expectOpaque(tree, 'transparent');
    expect(materialStyle(tree)).toMatchObject({ height: 48, padding: 8 });
    await act(async () => tree.unmount());
  });
});
