import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const track = vi.hoisted(() => vi.fn());
vi.mock('../lib/telemetry', () => ({ trackTelemetryEvent: track }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('retry-control', props),
}));
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { AnimatedPressable } from '../components/AnimatedPressable';

describe('sync retry recovery', () => {
  beforeEach(() => track.mockClear());

  it('reports one impression and blocks queued activation while a retry is busy', async () => {
    const retry = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    const render = (isRetrying: boolean) => <SyncRetryBanner
      message="Some sellers could not be refreshed. Try again."
      telemetryContext="following" onRetry={retry} isRetrying={isRetrying}
    />;
    await act(async () => { tree = TestRenderer.create(render(false)); });
    const control = () => tree.root.findByType(AnimatedPressable);
    act(() => control().props.onPress());
    expect(retry).toHaveBeenCalledOnce();
    await act(async () => tree.update(render(true)));
    expect(control().props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(control().props.accessibilityLabel).toBe('Retrying...');
    act(() => control().props.onPress());
    expect(retry).toHaveBeenCalledOnce();
    await act(async () => tree.update(render(false)));
    expect(control().props.accessibilityState).toEqual({ disabled: false, busy: false });
    act(() => control().props.onPress());
    expect(retry).toHaveBeenCalledTimes(2);
    expect(track.mock.calls.filter(([event]) => event === 'sync_retry_banner_impression')).toHaveLength(1);
    expect(track.mock.calls.filter(([event]) => event === 'sync_retry_tapped')).toHaveLength(2);
    await act(async () => tree.unmount());
  });

  it('keeps explicitly disabled recovery unavailable without reporting a retry', async () => {
    const retry = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<SyncRetryBanner
      message="Reconnect to retry." onRetry={retry} disabled telemetryContext="offline"
    />); });
    const control = tree.root.findByType(AnimatedPressable);
    expect(control.props.accessibilityState).toEqual({ disabled: true, busy: false });
    act(() => control.props.onPress());
    expect(retry).not.toHaveBeenCalled();
    expect(track.mock.calls.filter(([event]) => event === 'sync_retry_tapped')).toHaveLength(0);
    await act(async () => tree.unmount());
  });
});
