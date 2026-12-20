/**
 * EmailNotificationsScreen — delivery-truth contract (wave 96).
 *
 * The screen persisted per-category email choices that no emitter read; the
 * essential group is now wired (security alerts, order updates — backend
 * lib/emailNotifications.ts). These tests lock the honesty of the row
 * grammar:
 *
 *  - a WIRED, unlocked category (order updates) renders a live switch whose
 *    toggle persists through the real update endpoint;
 *  - the LOCKED category (security alerts) states "Always on" with an inert
 *    switch — non-optional by product policy;
 *  - every UNWIRED category states "Not available yet" and renders NO switch
 *    and no press handler — a control that cannot perform its action is
 *    removed, not disabled (AGENTS.md §11);
 *  - the old screen-wide "nothing is delivered" banner is gone — it is no
 *    longer true for the wired group.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import enJson from '../i18n/locales/en.json';

// ── Translation resolution against the shipped English locale ────────────
const t = (key: string) => {
  const parts = key.split('.');
  let node: unknown = enJson.notifications;
  for (const part of parts) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  return typeof node === 'string' ? node : key;
};

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t, i18n: { language: 'en' } }),
}));

// ── Controllable email-preference service ────────────────────────────────
const state = vi.hoisted(() => ({
  fetchPreferences: vi.fn(),
  updatePreferences: vi.fn(),
  show: vi.fn(),
}));

vi.mock('../services/accountApi', () => ({
  fetchEmailPreferences: (...args: unknown[]) => state.fetchPreferences(...args),
  updateEmailPreferences: (...args: unknown[]) => state.updatePreferences(...args),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: state.show }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(),
    medium: vi.fn(),
    heavy: vi.fn(),
    selection: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
  }),
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    isDark: false,
    colors: {
      background: '#ffffff',
      surface: '#f7f7f7',
      surfaceAlt: '#f0f0f0',
      surfaceElevated: '#ffffff',
      textPrimary: '#111111',
      textSecondary: '#555555',
      textMuted: '#777777',
      textInverse: '#ffffff',
      border: '#dddddd',
      borderSubtle: '#eeeeee',
      rowPressed: '#f2f2f2',
      brand: '#2d68ff',
      danger: '#cc0000',
      dangerText: '#cc0000',
      successText: '#008855',
      warningText: '#996600',
      input: '#f5f5f5',
      overlay: 'rgba(0,0,0,0.4)',
    },
  }),
}));

vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children }: { children?: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  FlagshipHeader: () => null,
  FlagshipState: () => null,
}));

// Not rendered on the populated path; stubbed so its import graph stays out.
vi.mock('../components/EmptyState', () => ({
  EmptyState: () => null,
}));

// The real primitives under test.
import EmailNotificationsScreen from '../screens/EmailNotificationsScreen';
import { SettingsRow } from '../components/settings/SettingsRow';

const DEFAULT_PREFERENCES = {
  orderUpdates: true,
  messageNotifications: true,
  priceDropAlerts: true,
  newListingsFromFollowing: true,
  marketing: false,
  securityAlerts: true,
  distributionNotices: true,
  corporateActionNotices: true,
  auctionAlerts: true,
};

function isHiddenFromAccessibility(node: ReactTestInstance): boolean {
  let current: ReactTestInstance | null = node.parent;
  while (current) {
    if (current.props?.accessibilityElementsHidden === true) return true;
    if (current.props?.importantForAccessibility === 'no-hide-descendants') return true;
    current = current.parent;
  }
  return false;
}

/** The visible switch hosts (the row's pressable carries the switch role;
 *  the visual AppSwitch inside is hidden from the accessibility tree). */
function visibleSwitches(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root
    .findAll((node) => typeof node.type === 'string')
    .filter(
      (node) =>
        node.props.accessibilityRole === 'switch' &&
        !isHiddenFromAccessibility(node),
    );
}

function rowByTitle(renderer: ReactTestRenderer, title: string): ReactTestInstance {
  const match = renderer.root
    .findAllByType(SettingsRow)
    .find((row) => row.props.title === title);
  if (!match) throw new Error(`No row titled "${title}"`);
  return match;
}

function switchByTitle(renderer: ReactTestRenderer, title: string): ReactTestInstance {
  const match = visibleSwitches(renderer).find((node) =>
    String(node.props.accessibilityLabel ?? '').startsWith(title),
  );
  if (!match) throw new Error(`No visible switch labelled "${title}"`);
  return match;
}

async function renderScreen(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <EmailNotificationsScreen
        navigation={{ goBack: vi.fn() } as never}
        route={{} as never}
      />,
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return renderer;
}

async function press(node: ReactTestInstance): Promise<void> {
  await act(async () => {
    node.props.onPress?.();
    // Flush the optimistic set, the endpoint round-trip and (on failure)
    // the revert + toast.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.fetchPreferences.mockResolvedValue({ ...DEFAULT_PREFERENCES });
  state.updatePreferences.mockResolvedValue(undefined);
});

describe('EmailNotificationsScreen — wired categories are real controls', () => {
  it('order updates renders a live switch that persists through the endpoint', async () => {
    const renderer = await renderScreen();
    const row = rowByTitle(renderer, 'Order updates');

    expect(row.props.onToggle).toBeTypeOf('function');
    expect(row.props.disabled).toBeFalsy();
    expect(row.props.toggleValue).toBe(true);

    await press(switchByTitle(renderer, 'Order updates'));

    expect(state.updatePreferences).toHaveBeenCalledWith({ orderUpdates: false });
  });

  it('security alerts states Always on with an inert switch', async () => {
    const renderer = await renderScreen();
    const row = rowByTitle(renderer, 'Security alerts');

    expect(row.props.value).toBe('Always on');
    expect(row.props.disabled).toBe(true);
  });
});

describe('EmailNotificationsScreen — unwired categories state their truth', () => {
  const UNWIRED = [
    'Messages',
    'Price drops',
    'New listings',
    'Auction alerts',
    'Distribution notices',
    'Corporate actions',
    'Promotions',
  ] as const;

  it.each(UNWIRED)('%s shows Not available yet with no switch', async (title) => {
    const renderer = await renderScreen();
    const row = rowByTitle(renderer, title);

    expect(row.props.value).toBe('Not available yet');
    // No switch, no press handler — a control that cannot perform its
    // action is not rendered as one.
    expect(row.props.onToggle).toBeUndefined();
    expect(row.props.toggleValue).toBeUndefined();
    expect(
      visibleSwitches(renderer).some((node) =>
        String(node.props.accessibilityLabel ?? '').startsWith(title),
      ),
    ).toBe(false);
  });

  it('the screen-wide nothing-is-delivered banner is gone', async () => {
    const renderer = await renderScreen();
    const bodyTexts = renderer.root
      .findAll((node) => node.type === ('Text' as unknown))
      .map((node) => String(node.props.children));

    // The old banner body's distinctive phrase — "no notification emails
    // are sent today" — must not survive anywhere on the screen.
    expect(bodyTexts.some((text) => text.includes('sent today'))).toBe(false);
  });

  it('an update failure reverts the optimistic toggle and toasts', async () => {
    state.updatePreferences.mockRejectedValueOnce(new Error('offline'));
    const renderer = await renderScreen();

    await press(switchByTitle(renderer, 'Order updates'));

    expect(state.show).toHaveBeenCalled();
    // The optimistic flip reverted.
    expect(rowByTitle(renderer, 'Order updates').props.toggleValue).toBe(true);
  });
});
