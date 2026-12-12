/**
 * Card-level watch toggle.
 *
 * eBay pins a heart on its saved-feed cell (32dp glyph, 8dp insets), because watch
 * is a browsing action — burying it in a detail overflow sheet loses the intent at
 * exactly the moment it forms. `/auctions/home` already emits a per-card
 * `isWatched`, so the card can render the control truthfully.
 *
 * This is a behaviour test, not a snapshot: the control must exist only when the
 * surface can act on it, it must announce itself as a switch with its real state,
 * and it must stay inert while a request is in flight so two taps cannot race.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AuctionGridCard } from '../components/auction/AuctionGridCard';

// A Proxy theme/typography pair: the card and its value lockup read many roles and
// colour keys, and enumerating them makes this test fail whenever a sibling
// component adds one. Values are deliberately unremarkable; nothing here asserts
// on styling.
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: (_t, key) => (key === 'background' || key === 'surface' ? '#fff' : '#111') }),
    isDark: false,
  }),
}));
vi.mock('../theme/typography.v2', () => {
  const role = { size: 14, lineHeight: 20, fontFamily: 'System', weight: '400', letterSpacing: 0 };
  return {
    TypographyV2: new Proxy({}, { get: () => role }),
    MAX_FONT_SCALE: new Proxy({}, { get: () => 2 }),
    TABULAR_FIGURE_FEATURES: { fontVariant: ['tabular-nums'] },
    numericNumericMetaStyle: {},
  };
});
// Mock the RN surface directly instead of partially importing it: this suite runs
// in the node environment where the real module's Flow-typed source is not
// transformable, and the card only needs host primitives.
vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, flatten: (s: unknown) => s },
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  I18nManager: { isRTL: false },
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: 'CachedImage' }));
// The countdown and value lockup pull motion/animation layers this suite does not
// exercise; the toggle contract lives entirely in the card's own chrome.
vi.mock('../components/auction/AuctionCountdown', () => ({ AuctionCountdown: 'AuctionCountdown' }));
vi.mock('../components/auction/AuctionValueLockup', () => ({ AuctionValueLockup: 'AuctionValueLockup' }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: 'AppIcon' }));

const baseProps = {
  title: 'Vintage denim jacket',
  imageUrl: 'https://example.test/a.jpg',
  primaryText: '24.60 1ZE',
  equivalentText: '£18.00',
  bidCount: 3,
  countdownText: '2h left',
  state: 'live' as const,
  onPress: () => {},
};

function findByRole(renderer: TestRenderer.ReactTestRenderer, role: string) {
  // Pressable is mocked as a host string component, so match on the prop rather
  // than on a composite type.
  return renderer.root.findAll(
    (node) => (node.props as { accessibilityRole?: string })?.accessibilityRole === role,
  );
}

describe('auction card watch toggle', () => {
  it('renders a switch with its real watch state when the surface can act on it', () => {
    const onToggleWatch = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionGridCard {...baseProps} isWatched onToggleWatch={onToggleWatch} />,
      );
    });
    const switches = findByRole(renderer, 'switch');
    expect(switches.length).toBe(1);
    expect(switches[0].props.accessibilityState.checked).toBe(true);
    expect(switches[0].props.accessibilityLabel).toBe('Remove from watchlist');

    act(() => switches[0].props.onPress());
    expect(onToggleWatch).toHaveBeenCalledTimes(1);
  });

  it('renders no watch control on a surface that cannot keep it truthful', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AuctionGridCard {...baseProps} isWatched />);
    });
    expect(findByRole(renderer, 'switch')).toHaveLength(0);
  });

  it('is inert while a watch request is in flight, so two taps cannot race', () => {
    const onToggleWatch = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionGridCard {...baseProps} isWatched={false} onToggleWatch={onToggleWatch} watchBusy />,
      );
    });
    const [toggle] = findByRole(renderer, 'switch');
    expect(toggle.props.accessibilityState.disabled).toBe(true);
    expect(toggle.props.accessibilityLabel).toBe('Add to watchlist');
  });
});
