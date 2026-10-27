/**
 * CameraCountdownOverlay — the center-screen countdown.
 *
 * What this guards: the self-timer and hands-free countdowns render the
 * same 3-2-1 glyph but arm different takes (one photo vs an auto-running
 * video). The overlay must name the pending action so the countdown
 * never reads as the wrong take, and it must announce ticks to the
 * screen reader rather than a bare number.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const colors = {
  scrimTextPrimary: '#FFFFFF', scrimTextSecondary: 'rgba(255,255,255,0.72)',
  shadow: '#000000',
};
vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

// Real i18n — the assertions below pin the real 'creator.capture.*'
// strings ('Photo', 'Photo in 3'), so a missing key fails here.
import '../../../i18n/i18n';
import { CameraCountdownOverlay, countdownAction } from './CameraCountdownOverlay';

function render(countdown: number | null, handsFreeCountdown: number | null) {
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CameraCountdownOverlay countdown={countdown} handsFreeCountdown={handsFreeCountdown} textStyle={{}} />,
    );
  });
  return tree!;
}

const texts = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll((n) => typeof n.props?.children !== 'undefined')
    .map((n) => String(n.props.children))
    .filter((s) => s !== 'undefined');

describe('countdownAction', () => {
  it('names the armed take and prefers the self-timer when both are set', () => {
    expect(countdownAction(3, null)).toBe('photo');
    expect(countdownAction(null, 2)).toBe('video');
    expect(countdownAction(1, 2)).toBe('photo');
    expect(countdownAction(null, null)).toBeNull();
  });
});

describe('CameraCountdownOverlay', () => {
  it('renders nothing until a countdown is armed', () => {
    const tree = render(null, null);
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  });

  it('labels the self-timer countdown as a photo', () => {
    const tree = render(3, null);
    const rendered = texts(tree);
    expect(rendered).toContain('3');
    expect(rendered).toContain('Photo');
    const digit = tree.root.find((n) => n.props.accessibilityLabel === 'Photo in 3');
    expect(digit.props.accessibilityLiveRegion).toBe('polite');
    act(() => tree.unmount());
  });

  it('labels the hands-free countdown as a video', () => {
    const tree = render(null, 2);
    const rendered = texts(tree);
    expect(rendered).toContain('2');
    expect(rendered).toContain('Video');
    expect(tree.root.find((n) => n.props.accessibilityLabel === 'Video in 2')).toBeTruthy();
    act(() => tree.unmount());
  });
});
