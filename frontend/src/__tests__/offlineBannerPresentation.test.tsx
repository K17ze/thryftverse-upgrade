import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const connectivity = vi.hoisted(() => ({ isOffline: false }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => connectivity }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('retry-button', props),
}));
import { OfflineBanner } from '../components/OfflineBanner';

describe('offline recovery presentation', () => {
  it('appears on disconnection without asserting that cached content exists, then clears on reconnect', async () => {
    connectivity.isOffline = false;
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<OfflineBanner />); });
    expect(tree.toJSON()).toBeNull();
    connectivity.isOffline = true;
    await act(async () => tree.update(<OfflineBanner />));
    const alerts = tree.root.findAllByProps({ accessibilityRole: 'alert' });
    expect(alerts.some((alert) => alert.props.accessibilityLabel === 'You are offline. Check your connection.')).toBe(true);
    expect(JSON.stringify(tree.toJSON())).not.toContain('cached');
    connectivity.isOffline = false;
    await act(async () => tree.update(<OfflineBanner />));
    expect(tree.toJSON()).toBeNull();
    await act(async () => tree.unmount());
  });

  it.each([false, true])('preserves caller-provided context and a reachable retry action (compact=%s)', async (compact) => {
    connectivity.isOffline = true;
    const onRetry = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<OfflineBanner compact={compact} message="Offline — showing your saved items" onRetry={onRetry} />);
    });
    expect(tree.root.findAllByProps({ accessibilityRole: 'alert' }).some((alert) => alert.props.accessibilityLabel === 'Offline — showing your saved items')).toBe(true);
    const retry = tree.root.findByType('retry-button' as React.ElementType);
    expect(retry.props.accessibilityRole).toBe('button');
    await act(async () => retry.props.onPress());
    expect(onRetry).toHaveBeenCalledOnce();
    await act(async () => tree.unmount());
  });
});
