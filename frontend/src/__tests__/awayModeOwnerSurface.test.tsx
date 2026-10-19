/**
 * Owner-side away-mode surfaces (Depop vacation-mode parity).
 *
 * Covers:
 *  - isSellerAwayNow — the client mirror of backend lib/sellerAway.ts
 *    (isEffectivelyAway): flag on + no/past/future/unparseable return date.
 *  - AwayModeBanner — real-state copy only ("Back {date}" rendered solely
 *    from the published date; an expired flag reads as ended, not paused).
 *  - AwayModeSheet — toggle → API write path, return-date persistence,
 *    away-message authoring (users.away_message contract), and the honest
 *    "what buyers see" preview that never quotes uncommitted drafts.
 */
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Theme mock (same token shape as sellerAwaySurfaces.test.tsx) ──
vi.mock('../theme/ThemeContext', () => {
  const React = require('react');
  const mockColors = {
    background: '#ffffff',
    surface: '#f5f5f5',
    surfaceElevated: '#ffffff',
    surfaceAlt: '#f0f0f0',
    textPrimary: '#000000',
    textSecondary: '#666666',
    textMuted: '#999999',
    textInverse: '#ffffff',
    border: '#e0e0e0',
    borderSubtle: '#f0f0f0',
    brand: '#0066cc',
    input: '#f5f5f5',
    rowPressed: '#eeeeee',
    successText: '#00aa44',
    warningText: '#aa6600',
    dangerText: '#cc0000',
    overlay: 'rgba(0,0,0,0.4)',
  };
  const ctx = {
    themePreference: 'light' as const,
    resolvedTheme: 'light' as const,
    colors: mockColors,
    isDark: false,
    setThemePreference: () => {},
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('ThemeProvider', null, children),
    useAppTheme: () => ctx,
  };
});

// ── i18n mock resolving the real en.json myProfile namespace — asserts
//    rendered copy equals shipped strings and fails on missing keys. ──
vi.mock('../i18n/useAppTranslation', () => {
  const en = require('../i18n/locales/en.json');
  const t = (key: string, opts?: Record<string, unknown>) => {
    const scoped = key.includes(':') ? key.split(':')[1] : key;
    const root = key.startsWith('common:') ? en.common : en.myProfile;
    let node: unknown = root;
    for (const part of scoped.split('.')) {
      node = (node as Record<string, unknown> | undefined)?.[part];
    }
    let str = typeof node === 'string' ? node : key;
    if (opts) {
      for (const [k, v] of Object.entries(opts)) {
        str = str.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return str;
  };
  return { useAppTranslation: () => ({ t, i18n: { language: 'en' } }) };
});

vi.mock('../components/common/AppIcon', () => ({
  AppIcon: () => null,
}));

vi.mock('../components/BottomSheet', () => ({
  BottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    (visible ? children : null),
}));

// Toggle mock exposes a pressable switch so tests can drive onValueChange.
// Host element names are used because `require('react-native')` inside a
// vi.mock factory bypasses the test-surface alias and parses RN's Flow
// source under Node.
vi.mock('../components/PremiumToggle', () => {
  const React = require('react');
  return {
    PremiumToggle: ({ value, onValueChange, accessibilityLabel }: any) =>
      React.createElement('Pressable', {
        onPress: () => onValueChange(!value),
        accessibilityRole: 'switch',
        accessibilityLabel,
        accessibilityState: { checked: value },
        testID: 'holiday-mode-toggle',
      }),
  };
});

// Date-picker mock — a single press commits a fixed future date.
vi.mock('../components/primitives/AppDatePicker', () => {
  const React = require('react');
  return {
    AppDatePicker: ({ onChange }: any) =>
      React.createElement(
        'Pressable',
        { onPress: () => onChange(new Date('2030-06-15T00:00:00.000Z')), testID: 'return-date-picker' },
        React.createElement('Text', null, 'Pick return date'),
      ),
  };
});

import { isSellerAwayNow } from '../components/myprofile/awayMode';
import { AwayModeBanner } from '../components/myprofile/AwayModeBanner';
import { AwayModeSheet, AWAY_MESSAGE_MAX_LENGTH } from '../components/myprofile/AwayModeSheet';

const FUTURE = '2030-06-15T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = (node as TestRenderer.ReactTestInstance).children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') {
        instances.push(child);
      } else if (child && typeof child === 'object') {
        instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
      }
    }
  }
  return instances;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

function hasText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).some((t) => t.includes(text));
}

function press(renderer: TestRenderer.ReactTestRenderer, testID: string): void {
  const node = renderer.root.findByProps({ testID });
  act(() => node.props.onPress());
}

// ── isSellerAwayNow — the client mirror of backend lib/sellerAway.ts ──

describe('isSellerAwayNow', () => {
  const now = new Date('2026-10-14T12:00:00.000Z');

  it('is false when the flag is off regardless of a stored date', () => {
    expect(isSellerAwayNow(false, null, now)).toBe(false);
    expect(isSellerAwayNow(false, FUTURE, now)).toBe(false);
    expect(isSellerAwayNow(undefined, null, now)).toBe(false);
  });

  it('is true while flagged on with no declared return date', () => {
    expect(isSellerAwayNow(true, null, now)).toBe(true);
  });

  it('is true while flagged on with a future return date', () => {
    expect(isSellerAwayNow(true, FUTURE, now)).toBe(true);
  });

  // Read-time expiry: the same rule buyers' projections use, so a stale
  // pause can never outlive the date the seller published.
  it('expires when the declared return date has passed', () => {
    expect(isSellerAwayNow(true, PAST, now)).toBe(false);
  });

  it('treats an unparseable stored date as no declared return — never as expired', () => {
    expect(isSellerAwayNow(true, 'not-a-date', now)).toBe(true);
  });
});

// ── AwayModeBanner — owner-facing away indicator ──

describe('AwayModeBanner', () => {
  it('renders the paused state and the real published return date', () => {
    const onPress = vi.fn();
    const renderer = renderTree(
      <AwayModeBanner onPress={onPress} returnDate={FUTURE} />,
    );
    expect(hasText(renderer, 'Holiday mode is on')).toBe(true);
    expect(hasText(renderer, 'Back')).toBe(true);
    expect(hasText(renderer, 'seller account is paused')).toBe(true);
    const banner = renderer.root.findByProps({ accessibilityRole: 'button' });
    expect(banner.props.accessibilityLabel).toBe('Holiday mode is on — tap to manage');
    act(() => banner.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders no return-date copy when the seller never published one', () => {
    const renderer = renderTree(
      <AwayModeBanner onPress={() => {}} returnDate={null} />,
    );
    expect(hasText(renderer, 'Holiday mode is on')).toBe(true);
    expect(hasText(renderer, 'Back')).toBe(false);
  });

  it('reads as ended — not paused — when the return date already passed', () => {
    const renderer = renderTree(
      <AwayModeBanner onPress={() => {}} ended />,
    );
    expect(hasText(renderer, 'Holiday mode ended')).toBe(true);
    expect(hasText(renderer, 'your shop is live')).toBe(true);
    // Claiming "paused" while buyers see the shop live would be untruthful.
    expect(hasText(renderer, 'Holiday mode is on')).toBe(false);
  });
});

// ── AwayModeSheet — owner management surface ──

function makeSheetProps(overrides: Partial<Parameters<typeof AwayModeSheet>[0]> = {}) {
  return {
    visible: true,
    onDismiss: vi.fn(),
    holidayMode: true,
    holidayModeUntil: FUTURE,
    awayMessage: null,
    onToggle: vi.fn(),
    onChangeReturnDate: vi.fn(),
    onSaveAwayMessage: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
}

describe('AwayModeSheet', () => {
  it('shows the paused status, buyer preview and declared return date', () => {
    const props = makeSheetProps({ awayMessage: 'Back on the 15th' });
    const renderer = renderTree(<AwayModeSheet {...props} />);
    expect(hasText(renderer, 'Holiday mode')).toBe(true);
    expect(hasText(renderer, 'Paused until')).toBe(true);
    expect(hasText(renderer, 'What buyers see')).toBe(true);
    expect(hasText(renderer, 'This shop is on holiday')).toBe(true);
    // The stored away message is quoted verbatim — what buyers see.
    expect(hasText(renderer, 'Back on the 15th')).toBe(true);
    expect(hasText(renderer, 'Back')).toBe(true);
  });

  it('shows the honest default buyer copy when no away message is set', () => {
    const renderer = renderTree(<AwayModeSheet {...makeSheetProps()} />);
    expect(hasText(renderer, 'The seller is away right now.')).toBe(true);
  });

  it('toggle-off persists through the write path and dismisses the sheet', () => {
    const props = makeSheetProps();
    const renderer = renderTree(<AwayModeSheet {...props} />);
    press(renderer, 'holiday-mode-toggle');
    expect(props.onToggle).toHaveBeenCalledWith(false);
    expect(props.onDismiss).toHaveBeenCalledTimes(1);
  });

  it('picking a return date persists an ISO instant', () => {
    const props = makeSheetProps({ holidayModeUntil: null });
    const renderer = renderTree(<AwayModeSheet {...props} />);
    press(renderer, 'return-date-picker');
    expect(props.onChangeReturnDate).toHaveBeenCalledWith('2030-06-15T00:00:00.000Z');
  });

  it('commits the away message on end-editing; empty input clears it', () => {
    const props = makeSheetProps();
    const renderer = renderTree(<AwayModeSheet {...props} />);
    const input = renderer.root.findByProps({ testID: 'away-message-input' });
    expect(input.props.maxLength).toBe(AWAY_MESSAGE_MAX_LENGTH);
    act(() => input.props.onChangeText('  Gone fishing  '));
    act(() => input.props.onEndEditing());
    expect(props.onSaveAwayMessage).toHaveBeenCalledWith('Gone fishing');

    const propsStored = makeSheetProps({ awayMessage: 'Gone fishing' });
    const renderer2 = renderTree(<AwayModeSheet {...propsStored} />);
    const input2 = renderer2.root.findByProps({ testID: 'away-message-input' });
    act(() => input2.props.onChangeText('   '));
    act(() => input2.props.onEndEditing());
    expect(propsStored.onSaveAwayMessage).toHaveBeenCalledWith(null);
  });

  it('reads ended truthfully when the stored flag outlived the return date', () => {
    const props = makeSheetProps({ holidayModeUntil: PAST });
    const renderer = renderTree(<AwayModeSheet {...props} />);
    expect(hasText(renderer, 'your shop is live again')).toBe(true);
    expect(hasText(renderer, 'buyers can purchase as usual')).toBe(true);
    // Never quotes a past date as a future return to buyers.
    expect(hasText(renderer, 'This shop is on holiday')).toBe(false);
  });

  it('routes to the full privacy-settings surface', () => {
    const props = makeSheetProps();
    const renderer = renderTree(<AwayModeSheet {...props} />);
    const link = renderer.root.findByProps({ accessibilityLabel: 'All privacy settings' });
    act(() => link.props.onPress());
    expect(props.onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
