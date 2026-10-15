import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const device = vi.hoisted(() => ({ os: 'ios', check: vi.fn<() => Promise<boolean>>() }));
vi.mock('react-native', () => ({ Platform: { get OS() { return device.os; } } }));
vi.mock('expo-apple-authentication', () => ({ isAvailableAsync: device.check }));
import { useAppleSignInAvailability } from '../hooks/login/useAppleSignInAvailability';

function Probe() {
  return React.createElement('availability', { available: useAppleSignInAvailability() });
}

describe('native Apple sign-in availability', () => {
  beforeEach(() => { device.os = 'ios'; device.check.mockReset(); });

  it('keeps unsupported Android flows unavailable without requesting native iOS APIs', async () => {
    device.os = 'android';
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Probe />); });
    expect(tree.root.findByType('availability' as React.ElementType).props.available).toBe(false);
    expect(device.check).not.toHaveBeenCalled();
    await act(async () => tree.unmount());
  });

  it('waits for the device capability response before offering the flow', async () => {
    let resolve!: (available: boolean) => void;
    device.check.mockReturnValue(new Promise<boolean>((done) => { resolve = done; }));
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Probe />); });
    expect(tree.root.findByType('availability' as React.ElementType).props.available).toBe(false);
    await act(async () => resolve(true));
    expect(tree.root.findByType('availability' as React.ElementType).props.available).toBe(true);
    await act(async () => tree.unmount());
  });

  it('fails closed when the native capability probe rejects', async () => {
    device.check.mockRejectedValue(new Error('Native capability unavailable'));
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Probe />); });
    expect(tree.root.findByType('availability' as React.ElementType).props.available).toBe(false);
    await act(async () => tree.unmount());
  });
});
