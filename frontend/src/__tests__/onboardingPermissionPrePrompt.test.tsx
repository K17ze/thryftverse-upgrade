/**
 * Onboarding permission sequencing (wave2-C G8 — Snapchat U5, REA
 * 2026-12-12). The first-run flow must never fire the one-shot OS
 * notification prompt cold: "Get started" resolves whether an ask is needed,
 * interposes the value pre-prompt, and only the pre-prompt's "Allow" button —
 * carrying the in-flight spinner inside the button itself (ProgressButton
 * grammar) — spends the system dialog. "Not now" completes onboarding
 * without spending it, so a future contextual moment can still ask.
 */
import React from 'react';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ActivityIndicator } from 'react-native';

// Real copy drives the assertions ("Get started", "Enable push notifications?").
import '../i18n/i18n';

const {
  replaceMock,
  getPushPermissionStatusMock,
  requestPushPermissionWithContextDetailedMock,
} = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  getPushPermissionStatusMock: vi.fn(),
  requestPushPermissionWithContextDetailedMock: vi.fn(),
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    replace: replaceMock,
    navigate: vi.fn(),
    goBack: vi.fn(),
  }),
}));

vi.mock('../store/useStore', () => ({
  useStore: Object.assign(vi.fn(), {
    getState: () => ({
      hasCompletedOnboarding: false,
      setHasCompletedOnboarding: vi.fn(),
    }),
  }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    selection: vi.fn(),
  }),
}));

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));

vi.mock('../analytics/track', () => ({
  track: vi.fn(),
  trackFunnelStep: vi.fn(),
}));

vi.mock('../lib/pushPermission', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/pushPermission')>();
  return {
    ...actual,
    getPushPermissionStatus: (...args: unknown[]) =>
      getPushPermissionStatusMock(...args),
    requestPushPermissionWithContextDetailed: (...args: unknown[]) =>
      requestPushPermissionWithContextDetailedMock(...args),
  };
});

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      brand: '#0A66C2',
    },
    isDark: false,
  }),
}));

import OnboardingScreen from '../screens/OnboardingScreen';

function renderScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(OnboardingScreen));
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((n) => {
      const children = n.props.children;
      if (typeof children === 'string') return [children];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });
}

function findPressableByLabel(renderer: TestRenderer.ReactTestRenderer, label: string) {
  const matches = renderer.root.findAll(
    (node) =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  );
  expect(matches.length).toBeGreaterThan(0);
  return matches[0];
}

function spinners(renderer: TestRenderer.ReactTestRenderer): unknown[] {
  return renderer.root.findAll((node) => node.type === ActivityIndicator);
}

beforeEach(() => {
  vi.clearAllMocks();
  getPushPermissionStatusMock.mockResolvedValue({ status: 'undetermined', canAskAgain: true });
  requestPushPermissionWithContextDetailedMock.mockResolvedValue({ granted: true, canAskAgain: true });
});

describe('onboarding permission pre-prompt (Snapchat U5 sequencing)', () => {
  it('Get started with permission undetermined shows the value pre-prompt and does NOT fire the OS request', async () => {
    const renderer = renderScreen();
    expect(allText(renderer)).toContain('Get started');

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });

    // The OS request was never fired cold.
    expect(requestPushPermissionWithContextDetailedMock).not.toHaveBeenCalled();
    // The pre-prompt panel is up: value copy first, then the consent buttons.
    const texts = allText(renderer);
    expect(texts).toContain('Enable push notifications?');
    expect(texts).toContain('Get order updates, auction alerts, messages, and more — you control which categories.');
    expect(texts).toContain('Allow');
    expect(texts).toContain('Not now');
    act(() => renderer.unmount());
  });

  it('Get started with permission already granted skips the pre-prompt and completes onboarding', async () => {
    getPushPermissionStatusMock.mockResolvedValue({ status: 'granted', canAskAgain: true });
    const renderer = renderScreen();

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });

    expect(replaceMock).toHaveBeenCalledWith('Personalisation', { fromOnboarding: true });
    expect(allText(renderer)).not.toContain('Enable push notifications?');
    act(() => renderer.unmount());
  });

  it('Allow fires the OS request with in-button progress, and denial shows the recovery panel', async () => {
    // A deferred request: unresolved while we assert the in-flight state.
    let resolveRequest: (value: { granted: boolean; canAskAgain: boolean }) => void =
      () => {};
    requestPushPermissionWithContextDetailedMock.mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );
    const renderer = renderScreen();

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });
    await act(async () => {
      findPressableByLabel(renderer, 'Allow push notifications').props.onPress();
    });

    expect(requestPushPermissionWithContextDetailedMock).toHaveBeenCalledWith('settings');
    // The in-flight state lives inside the button, not an overlay.
    expect(spinners(renderer).length).toBeGreaterThan(0);

    // Resolve as denied — the recovery panel takes over.
    await act(async () => {
      resolveRequest({ granted: false, canAskAgain: true });
    });

    const texts = allText(renderer);
    expect(texts).toContain('Notifications off');
    expect(texts).toContain('Continue without');
    expect(texts).toContain('Try again');
    expect(spinners(renderer)).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('Allow with a grant completes onboarding', async () => {
    const renderer = renderScreen();

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });
    await act(async () => {
      findPressableByLabel(renderer, 'Allow push notifications').props.onPress();
    });

    expect(requestPushPermissionWithContextDetailedMock).toHaveBeenCalledWith('settings');
    expect(replaceMock).toHaveBeenCalledWith('Personalisation', { fromOnboarding: true });
    act(() => renderer.unmount());
  });

  it('Not now completes onboarding without firing the OS request', async () => {
    const renderer = renderScreen();

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });
    await act(async () => {
      findPressableByLabel(renderer, 'Skip push notifications for now').props.onPress();
    });

    expect(replaceMock).toHaveBeenCalledWith('Personalisation', { fromOnboarding: true });
    expect(requestPushPermissionWithContextDetailedMock).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('Get started when the permission status read rejects still shows the pre-prompt — the old catch-through', async () => {
    // handleContinue()'s catch leaves the status unknown when the read
    // itself throws; `ne 'granted'` holds for unknown, so the resolved walk
    // keeps the pre-prompt and the CTA is not stranded. The parity suite pins
    // this at resolver level — this is the same catch-through pinned at
    // render level: the press survives a rejecting permission API, the panel
    // comes up, and nothing fabricates completion. An unhandled rejection
    // would fail the run on its own.
    getPushPermissionStatusMock.mockRejectedValue(new Error('permission status read exploded'));

    const renderer = renderScreen();
    expect(allText(renderer)).toContain('Get started');

    await act(async () => {
      findPressableByLabel(renderer, 'Get started').props.onPress();
    });

    // The pre-prompt panel is up — the value copy first, then the consent
    // buttons — and onboarding did not complete (no navigation) while the
    // OS request stays unspent.
    const texts = allText(renderer);
    expect(texts).toContain('Enable push notifications?');
    expect(texts).toContain('Get order updates, auction alerts, messages, and more — you control which categories.');
    expect(texts).toContain('Allow');
    expect(texts).toContain('Not now');
    expect(replaceMock).not.toHaveBeenCalled();
    expect(requestPushPermissionWithContextDetailedMock).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});