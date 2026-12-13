/**
 * NotificationPreferencesScreen — grouped notification tree contract.
 *
 * The screen is the canonical notification preference editor. These tests
 * pin the structure the audit asked for:
 *  - each category is its own header + rows section, and an empty group never
 *    renders;
 *  - every per-channel toggle keeps firing its persisted handler;
 *  - the master switch is a server-persisted pause gate: pausing writes only
 *    masterEnabled (per-channel values stay untouched) and makes the
 *    per-channel rows inert, so nothing else can persist while paused;
 *  - a toggle row is one accessibility stop: the row carries the switch
 *    semantics and the visual switch is hidden from the accessibility tree.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import enJson from '../i18n/locales/en.json';
import { AppGlyph } from '../components/common/AppGlyph';
import { PUSH_NOTIFICATION_GROUPS } from '../preferences/settingsPreferences';

// ── Translation resolution against the shipped English locale ────────────
const t = (key: string, options?: Record<string, unknown>) => {
  const parts = key.split('.');
  let node: unknown = enJson.notifications;
  for (const part of parts.slice(0, -1)) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  const last = parts[parts.length - 1];
  const resolved = (node as Record<string, unknown> | undefined)?.[last];
  let text = typeof resolved === 'string'
    ? resolved
    : typeof options?.defaultValue === 'string'
      ? options.defaultValue
      : key;
  if (options) {
    for (const [name, value] of Object.entries(options)) {
      text = text.replaceAll(`{{${name}}}`, String(value));
    }
  }
  return text;
};

vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t, i18n: { language: 'en' } }),
}));

// ── Controllable preference context ──────────────────────────────────────
const state = vi.hoisted(() => ({
  toggles: {
    orderUpdates: true,
    auctionAlerts: true,
    offers: true,
    priceDrops: true,
    messages: true,
    followers: true,
    wishlist: true,
    news: true,
  } as Record<string, boolean>,
  quietHours: { enabled: false, startHour: 22, endHour: 8 },
  setPushNotificationToggle: vi.fn(),
  setAllPushNotificationToggles: vi.fn(),
  setQuietHours: vi.fn(),
  getPreferences: vi.fn(),
  updatePreferences: vi.fn(),
  previewSelections: [] as string[],
  show: vi.fn(),
}));

vi.mock('../context/SettingsPreferencesContext', () => ({
  useSettingsPreferences: () => ({
    pushNotificationToggles: state.toggles,
    setPushNotificationToggle: state.setPushNotificationToggle,
    setAllPushNotificationToggles: state.setAllPushNotificationToggles,
    quietHours: state.quietHours,
    setQuietHours: state.setQuietHours,
  }),
}));

vi.mock('../services/notificationsApi', () => ({
  getNotificationPreferences: (...args: unknown[]) => state.getPreferences(...args),
  updateNotificationPreferences: (...args: unknown[]) => state.updatePreferences(...args),
  sendTestPushNotification: vi.fn(async () => ({ eventId: 'test-event' })),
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

vi.mock('../hooks/useMotionConfig', () => ({
  useMotionConfig: () => ({
    spring: { tap: {}, press: {} },
    duration: { touch: 0, pressRelease: 0 },
    isEnabled: false,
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
}));

vi.mock('../components/BottomSheetPicker', () => ({
  BottomSheetPicker: ({ title, selectedValue }: { title: string; selectedValue: string }) => {
    if (title === 'Notification preview') state.previewSelections.push(selectedValue);
    return null;
  },
}));

// The real primitives under test.
import NotificationPreferencesScreen from '../screens/NotificationPreferencesScreen';
import { SettingsRow } from '../components/settings/SettingsRow';
import { SettingsSection } from '../components/settings/SettingsSection';

const GROUP_TITLES = {
  orders: 'Orders & Shopping',
  social: 'Social',
  news: 'News',
} as const;

const EXPECTED_ROWS: Record<string, string[]> = {
  orders: ['Order updates', 'Auction alerts', 'Offers received', 'Price drops'],
  social: ['New messages', 'New followers', 'Wishlist activity'],
  news: ['Thryftverse news'],
};

function allHosts(root: ReactTestInstance, predicate: (node: ReactTestInstance) => boolean) {
  return root.findAll((node) => typeof node.type === 'string' && predicate(node));
}

function isHiddenFromAccessibility(node: ReactTestInstance): boolean {
  let current: ReactTestInstance | null = node.parent;
  while (current) {
    if (current.props?.accessibilityElementsHidden === true) return true;
    if (current.props?.importantForAccessibility === 'no-hide-descendants') return true;
    current = current.parent;
  }
  return false;
}

function visibleSwitches(renderer: ReactTestRenderer): ReactTestInstance[] {
  return allHosts(
    renderer.root,
    (node) =>
      node.props.accessibilityRole === 'switch' &&
      !isHiddenFromAccessibility(node),
  );
}

function switchByLabel(renderer: ReactTestRenderer, label: string): ReactTestInstance {
  const match = visibleSwitches(renderer).find((node) =>
    String(node.props.accessibilityLabel ?? '').startsWith(label),
  );
  if (!match) throw new Error(`No visible switch labelled "${label}"`);
  return match;
}

function sections(renderer: ReactTestRenderer): ReactTestInstance[] {
  return renderer.root.findAllByType(SettingsSection);
}

function rowsIn(section: ReactTestInstance): ReactTestInstance[] {
  return section.findAllByType(SettingsRow);
}

function sectionByTitle(renderer: ReactTestRenderer, title: string): ReactTestInstance {
  const match = sections(renderer).find((section) => section.props.title === title);
  if (!match) throw new Error(`No section titled "${title}"`);
  return match;
}

async function renderScreen(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <NotificationPreferencesScreen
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
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.toggles = {
    orderUpdates: true,
    auctionAlerts: true,
    offers: true,
    priceDrops: true,
    messages: true,
    followers: true,
    wishlist: true,
    news: true,
  };
  state.quietHours = { enabled: false, startHour: 22, endHour: 8 };
  state.previewSelections = [];
  state.getPreferences.mockResolvedValue({
    preferences: {},
    quietHours: undefined,
    previewPolicy: undefined,
  });
  state.updatePreferences.mockResolvedValue(undefined);
});

describe('NotificationPreferencesScreen — grouped sections', () => {
  it.each([
    ['true', 'hidden', 'Hidden'],
    ['false', 'full', 'Show content'],
  ])('uses server preview policy %s over legacy cache', async (legacyCache, serverPolicy, selectedLabel) => {
    vi.mocked(AsyncStorage.getItem).mockResolvedValueOnce(legacyCache);
    state.getPreferences.mockResolvedValueOnce({
      preferences: {},
      quietHours: undefined,
      previewPolicy: serverPolicy as 'full' | 'hidden',
    });

    await renderScreen();

    expect(state.previewSelections.at(-1)).toBe(selectedLabel);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('@thryftverse/notif_prefs_show_preview', serverPolicy);
  });

  it('hides unconfirmed defaults on read failure and retries the server read', async () => {
    state.getPreferences.mockRejectedValueOnce(new Error('network unavailable'));
    const renderer = await renderScreen();

    expect(renderer.root.findAll((node) => node.props.children === 'Notification preferences could not be loaded. Your settings have not been changed.').length).toBeGreaterThan(0);
    expect(renderer.root.findAllByType(SettingsRow)).toHaveLength(0);
    expect(state.setPushNotificationToggle).not.toHaveBeenCalled();
    expect(state.updatePreferences).not.toHaveBeenCalled();

    const retry = renderer.root.findByProps({ accessibilityLabel: 'Retry loading notification preferences' });
    await act(async () => {
      retry.props.onPress();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(state.getPreferences).toHaveBeenCalledTimes(2);
    expect(visibleSwitches(renderer)).toHaveLength(10);
  });

  it('ignores a preference response that resolves after the screen unmounts', async () => {
    let resolvePreferences!: (value: {
      preferences: Record<string, boolean>;
      quietHours?: undefined;
      previewPolicy?: undefined;
    }) => void;
    state.getPreferences.mockReturnValueOnce(new Promise((resolve) => {
      resolvePreferences = resolve;
    }));
    const renderer = await renderScreen();
    await act(async () => { renderer.unmount(); });

    await act(async () => {
      resolvePreferences({ preferences: { orderUpdates: false } });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(state.setPushNotificationToggle).not.toHaveBeenCalled();
  });

  it('renders the master first and each non-empty category as its own header + rows', async () => {
    const renderer = await renderScreen();

    const renderedSections = sections(renderer);
    expect(renderedSections.length).toBeGreaterThanOrEqual(5);

    // Master stays at the top.
    expect(renderedSections[0].props.title).toBe('Delivery');
    expect(rowsIn(renderedSections[0])[0].props.title).toBe('Push notifications');

    for (const group of PUSH_NOTIFICATION_GROUPS) {
      const section = sectionByTitle(renderer, GROUP_TITLES[group.key]);
      const rowTitles = rowsIn(section).map((row) => row.props.title);
      expect(rowTitles).toEqual(EXPECTED_ROWS[group.key]);
    }

    // No empty group ships: every category section owns at least one row.
    for (const title of Object.values(GROUP_TITLES)) {
      expect(rowsIn(sectionByTitle(renderer, title)).length).toBeGreaterThan(0);
    }
  });

  it('announces each section header as a header', async () => {
    const renderer = await renderScreen();

    const headerTexts = allHosts(
      renderer.root,
      (node) => node.type === ('Text' as unknown) && node.props.accessibilityRole === 'header',
    ).map((node) => node.props.children);

    for (const title of ['Delivery', ...Object.values(GROUP_TITLES), 'Quiet hours', 'Lock screen']) {
      expect(headerTexts).toContain(title.toUpperCase());
    }
  });

  it('keeps every category row in the group its definition declares', async () => {
    const renderer = await renderScreen();

    const renderedRows = renderer.root
      .findAllByType(SettingsRow)
      .map((row) => row.props.title);

    const expectedToggleRows = [
      'Order updates',
      'Auction alerts',
      'Offers received',
      'Price drops',
      'New messages',
      'New followers',
      'Wishlist activity',
      'Thryftverse news',
    ];

    for (const row of expectedToggleRows) {
      expect(renderedRows).toContain(row);
    }
  });
});

describe('NotificationPreferencesScreen — toggle wiring', () => {
  it('fires the persisted category handler for every per-channel toggle', async () => {
    const renderer = await renderScreen();

    const definitions = [
      ['Order updates', 'orderUpdates'],
      ['Auction alerts', 'auctionAlerts'],
      ['Offers received', 'offers'],
      ['Price drops', 'priceDrops'],
      ['New messages', 'messages'],
      ['New followers', 'followers'],
      ['Wishlist activity', 'wishlist'],
      ['Thryftverse news', 'news'],
    ] as const;

    for (const [label, key] of definitions) {
      state.setPushNotificationToggle.mockClear();
      state.updatePreferences.mockClear();

      await press(switchByLabel(renderer, label));

      expect(state.setPushNotificationToggle).toHaveBeenCalledWith(key, false);
      expect(state.updatePreferences).toHaveBeenCalledWith({
        preferences: { [key]: false },
      });
    }
  });

  it('keeps the quiet-hours and master handlers wired', async () => {
    const renderer = await renderScreen();

    state.setQuietHours.mockClear();
    state.updatePreferences.mockClear();
    await press(switchByLabel(renderer, 'Do Not Disturb'));

    expect(state.setQuietHours).toHaveBeenCalledWith({ enabled: true });
    expect(state.updatePreferences).toHaveBeenCalledWith(
      expect.objectContaining({
        quietHours: expect.objectContaining({ enabled: true }),
      }),
    );

    state.setAllPushNotificationToggles.mockClear();
    state.updatePreferences.mockClear();
    await press(switchByLabel(renderer, 'Push notifications'));

    expect(switchByLabel(renderer, 'Push notifications').props.accessibilityLabel).toContain('off');
    // The master is a real server-persisted pause (G5): it writes ONLY the
    // masterEnabled flag plus an echo of the stored per-channel values —
    // never a bulk toggle rewrite.
    expect(state.setAllPushNotificationToggles).not.toHaveBeenCalled();
    expect(state.setPushNotificationToggle).not.toHaveBeenCalled();
    expect(state.updatePreferences).toHaveBeenCalledTimes(1);
    expect(state.updatePreferences).toHaveBeenCalledWith({
      preferences: { ...state.toggles },
      masterEnabled: false,
    });
  });
});

describe('NotificationPreferencesScreen — master pause gate', () => {
  it('pauses without rewriting stored per-channel values and makes category rows inert', async () => {
    const renderer = await renderScreen();
    const before = { ...state.toggles };

    const bell = () => rowsIn(sectionByTitle(renderer, 'Delivery'))[0].findByType(AppGlyph);
    expect(bell().props.name).toBe('notification-bell');
    await press(switchByLabel(renderer, 'Push notifications'));
    expect(bell().props.name).toBe('notification-muted');

    // The master persists as a server-side pause flag: exactly one write,
    // carrying masterEnabled:false and an echo of the untouched per-channel
    // values — no stored value flips, no bulk write.
    expect(state.setAllPushNotificationToggles).not.toHaveBeenCalled();
    expect(state.setPushNotificationToggle).not.toHaveBeenCalled();
    expect(state.toggles).toEqual(before);
    expect(state.updatePreferences).toHaveBeenCalledTimes(1);
    expect(state.updatePreferences).toHaveBeenCalledWith({
      preferences: { ...before },
      masterEnabled: false,
    });

    for (const label of [
      'Order updates',
      'Auction alerts',
      'Offers received',
      'Price drops',
      'New messages',
      'New followers',
      'Wishlist activity',
      'Thryftverse news',
    ]) {
      const sectionTitle = Object.entries(EXPECTED_ROWS).find(([, rows]) => rows.includes(label))?.[0];
      const section = sectionByTitle(renderer, GROUP_TITLES[sectionTitle as keyof typeof GROUP_TITLES]);
      const row = rowsIn(section).find((candidate) => candidate.props.title === label)!;
      expect(row.props.disabled).toBe(true);

      const control = switchByLabel(renderer, label);
      expect(control.props.accessibilityState).toMatchObject({ disabled: true });
      expect(control.props.onPress).toBeUndefined();

      // Even a direct handler invocation cannot persist while paused.
      await act(async () => {
        row.props.onToggle?.(false);
        await Promise.resolve();
      });
    }

    // Still exactly the one master-pause write — the inert rows added none.
    expect(state.updatePreferences).toHaveBeenCalledTimes(1);
    expect(state.setPushNotificationToggle).not.toHaveBeenCalled();
  });

  it('resumes with the stored mix intact and re-enables persistence', async () => {
    const renderer = await renderScreen();

    await press(switchByLabel(renderer, 'Push notifications'));
    await press(switchByLabel(renderer, 'Push notifications'));

    expect(switchByLabel(renderer, 'Push notifications').props.accessibilityLabel).toContain('on');

    state.setPushNotificationToggle.mockClear();
    state.updatePreferences.mockClear();
    await press(switchByLabel(renderer, 'New messages'));

    expect(state.setPushNotificationToggle).toHaveBeenCalledWith('messages', false);
    expect(state.updatePreferences).toHaveBeenCalledWith({
      preferences: { messages: false },
    });
  });
});

describe('NotificationPreferencesScreen — one accessibility stop per row', () => {
  it('exposes exactly one visible switch per toggle row and hides the visual control', async () => {
    const renderer = await renderScreen();

    const switches = visibleSwitches(renderer);
    // Master + eight categories + Do Not Disturb.
    expect(switches).toHaveLength(10);

    for (const control of switches) {
      expect(String(control.props.accessibilityLabel)).toMatch(/, (on|off)$/);
      expect(typeof control.props.accessibilityState?.checked).toBe('boolean');
      expect(control.props.onPress).toBeTypeOf('function');

      const nestedVisibleSwitches = control.findAll(
        (node) =>
          node !== control &&
          typeof node.type === 'string' &&
          node.props.accessibilityRole === 'switch' &&
          !isHiddenFromAccessibility(node),
      );
      expect(nestedVisibleSwitches).toHaveLength(0);
    }

    // Each visual switch still exists for touch, but is hidden from assistive
    // tech so it cannot be announced a second time.
    const hiddenSwitchControls = allHosts(
      renderer.root,
      (node) =>
        node.props.accessibilityRole === 'switch' &&
        isHiddenFromAccessibility(node),
    );
    expect(hiddenSwitchControls).toHaveLength(10);
  });
});
