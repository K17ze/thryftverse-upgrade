import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';

/**
 * ScreenBoundaryLayout is the structural error net attached to every
 * navigator's `layout` prop — ~150 screens depend on it, yet it had no
 * failure-path test. These tests pin the contract the resilience audit
 * (P2-2) flagged as untested: a render throw must produce the local
 * fallback (not a white screen), telemetry must fire, and "Try again" must
 * genuinely re-mount the children.
 */

vi.mock('../lib/telemetry', () => ({
  trackTelemetryEvent: vi.fn(),
}));

vi.mock('../platform/monitoring/sentry', () => ({
  Sentry: {
    captureException: vi.fn(),
    addBreadcrumb: vi.fn(),
    captureMessage: vi.fn(),
  },
  isSentryAvailable: () => false,
  setSentryUser: vi.fn(),
}));

vi.mock('../theme/ThemeContext', () => {
  const mockColors = {
    background: '#0A0A0A',
    surface: '#141414',
    surfaceElevated: '#242424',
    surfaceAlt: '#1C1C1C',
    textPrimary: '#FFFFFF',
    textSecondary: '#A3A3A3',
    textMuted: '#7A7A7A',
    textInverse: '#0A0A0A',
    border: '#262626',
    borderSubtle: '#1E1E1E',
    brand: '#F4F0E8',
    brandSubtle: 'rgba(244,240,232,0.08)',
    success: '#215634',
    warning: '#8B6500',
    danger: '#9b0202',
    overlay: 'rgba(0,0,0,0.6)',
  };
  const ctx = {
    themePreference: 'dark' as const,
    resolvedTheme: 'dark' as const,
    colors: mockColors,
    isDark: true,
    setThemePreference: () => {},
  };
  return {
    useAppTheme: () => ctx,
    AppThemeProvider: ({ children }: { children?: React.ReactNode }) => children,
  };
});

// FlagshipState pulls in reanimated, haptics, AppIcon and the copy registry —
// none of which are under test here. The boundary contract is "fallback
// rendered with working retry/go-back actions", so the mock renders the same
// prop-driven surface (title, subtitle, labelled action buttons) with plain
// host elements the test can press.
vi.mock('../components/flagship', () => {
  // NOTE: no `require('react-native')` here — a bare require inside a mock
  // factory bypasses Vitest's module mocks and reaches React Native's real
  // Flow source. String host types render identically under
  // react-test-renderer and keep the mocked surface honest.
  const React = require('react');
  const FlagshipState = ({
    title,
    subtitle,
    actionLabel,
    onAction,
    secondaryActionLabel,
    onSecondaryAction,
    children,
  }: {
    title?: string;
    subtitle?: string;
    actionLabel?: string;
    onAction?: () => void;
    secondaryActionLabel?: string;
    onSecondaryAction?: () => void;
    children?: React.ReactNode;
  }) =>
    React.createElement(
      'View',
      null,
      React.createElement('Text', null, title),
      subtitle ? React.createElement('Text', null, subtitle) : null,
      actionLabel && onAction
        ? React.createElement(
            'Pressable',
            { onPress: onAction, accessibilityLabel: actionLabel },
            React.createElement('Text', null, actionLabel),
          )
        : null,
      secondaryActionLabel && onSecondaryAction
        ? React.createElement(
            'Pressable',
            { onPress: onSecondaryAction, accessibilityLabel: secondaryActionLabel },
            React.createElement('Text', null, secondaryActionLabel),
          )
        : null,
      children,
    );
  return { FlagshipState };
});

import { ScreenBoundaryLayout } from '../components/ScreenErrorBoundary';
import { trackTelemetryEvent } from '../lib/telemetry';

/** A child whose render throws while `shouldCrash` is set. React's
 *  concurrent renderer can invoke a component more than once per pass, so a
 *  "throw only the first time" counter is consumed by the renderer's own
 *  retry and masks the crash — the flag must stay armed until the test
 *  disarms it (modelling "the crash cause is gone", e.g. bad data refetched). */
function createCrashChild() {
  const state = { shouldCrash: true };
  function CrashChild(): React.ReactElement {
    if (state.shouldCrash) {
      throw new Error('render blew up');
    }
    return React.createElement(Text, null, 'Recovered content');
  }
  return {
    CrashChild,
    disarm: () => {
      state.shouldCrash = false;
    },
  };
}

function SafeChild(): React.ReactElement {
  return React.createElement(Text, null, 'Healthy screen content');
}

/** Captures the harness navigation recorder so "Go back" can be asserted. */
let capturedNavigation: { goBack: ReturnType<typeof vi.fn> } | null = null;
function NavProbe(): null {
  capturedNavigation = useNavigation() as unknown as { goBack: ReturnType<typeof vi.fn> };
  return null;
}

function pressableWithLabel(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): TestRenderer.ReactTestInstance {
  const found = renderer.root.findAll(
    (node) =>
      node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  );
  expect(found, `expected a Pressable labelled "${label}"`).toHaveLength(1);
  return found[0];
}

describe('ScreenBoundaryLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedNavigation = null;
  });

  it('renders children when nothing throws', () => {
    let renderer: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      renderer = TestRenderer.create(
        React.createElement(ScreenBoundaryLayout, null, React.createElement(SafeChild)),
      );
    });
    expect(JSON.stringify(renderer?.toJSON())).toContain('Healthy screen content');
    expect(trackTelemetryEvent).not.toHaveBeenCalled();
  });

  it('renders the fallback and reports telemetry when a child throws', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { CrashChild } = createCrashChild();

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      renderer = TestRenderer.create(
        React.createElement(ScreenBoundaryLayout, null, React.createElement(CrashChild)),
      );
    });

    const jsonStr = JSON.stringify(renderer?.toJSON());
    expect(jsonStr).toContain("This screen couldn't load");
    expect(jsonStr).toContain('Try again, or go back to the previous screen.');
    expect(jsonStr).toContain('Try again');
    expect(jsonStr).toContain('Go back');
    // The layout net labels uncaught screens honestly rather than inventing
    // a route name.
    expect(trackTelemetryEvent).toHaveBeenCalledWith(
      'screen_error_boundary',
      expect.objectContaining({ screen_name: 'UnnamedScreen' }),
    );

    consoleSpy.mockRestore();
  });

  it('"Try again" clears the error and re-mounts the children', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { CrashChild, disarm } = createCrashChild();

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      renderer = TestRenderer.create(
        React.createElement(ScreenBoundaryLayout, null, React.createElement(CrashChild)),
      );
    });
    expect(JSON.stringify(renderer?.toJSON())).toContain("This screen couldn't load");

    // The crash cause is gone — the fresh mount the retry produces renders.
    disarm();
    const retry = pressableWithLabel(renderer!, 'Try again');
    act(() => {
      retry.props.onPress();
    });

    // The recovery counter re-mounts children under a fresh key — the
    // crash-once child now renders its recovered output.
    expect(JSON.stringify(renderer?.toJSON())).toContain('Recovered content');
    expect(JSON.stringify(renderer?.toJSON())).not.toContain("This screen couldn't load");

    consoleSpy.mockRestore();
  });

  it('"Go back" clears the error and invokes navigation.goBack', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { CrashChild, disarm } = createCrashChild();

    let renderer: TestRenderer.ReactTestRenderer | undefined;
    act(() => {
      renderer = TestRenderer.create(
        React.createElement(
          ScreenBoundaryLayout,
          null,
          React.createElement(NavProbe),
          React.createElement(CrashChild),
        ),
      );
    });
    expect(JSON.stringify(renderer?.toJSON())).toContain("This screen couldn't load");
    expect(capturedNavigation).not.toBeNull();

    disarm();
    const goBack = pressableWithLabel(renderer!, 'Go back');
    act(() => {
      goBack.props.onPress();
    });

    expect(capturedNavigation!.goBack).toHaveBeenCalledTimes(1);
    // Error state is cleared on the way out — children re-mount.
    expect(JSON.stringify(renderer?.toJSON())).toContain('Recovered content');

    consoleSpy.mockRestore();
  });
});
