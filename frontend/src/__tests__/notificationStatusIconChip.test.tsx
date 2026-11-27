import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { IconSize } from '../theme/iconTokens';
import { Radius, Space } from '../theme/designTokens';
import { withAlpha } from '../utils/color';
import type { NotificationEventV2 } from '../services/notificationsApi';
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));

// CachedImage pulls expo-linear-gradient, which reaches react-native's Flow
// entry through Node's own loader — the boundary dependencyResolution.test.ts
// documents. The placeholder path the row base composes it for is not what
// this suite reads, so the module is stubbed rather than aliased.
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('test-control', props),
}));
import { NotificationStatusIcon } from '../components/notifications/NotificationRowBase';
import { SocialNotificationRow } from '../components/notifications/SocialNotificationRow';

const render = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(el);
  });
  return tree;
};

// Host elements ('Ionicons', 'View') are strings in the test surface, not
// ElementTypes — the suite reads them through an untyped root, same as
// iconographySystem.test.tsx's `findByType('Ionicons')` lookups.
const rootOf = (tree: TestRenderer.ReactTestRenderer) => tree.root as any;

// Same style-array flattening iconographySystem.test.tsx uses — the chip
// declares its geometry statically and its tint inline, so the contract is
// the merged record, not one entry of it.
const flatten = (input: unknown): Record<string, unknown> =>
  Array.isArray(input)
    ? input.reduce((acc, s) => ({ ...acc, ...flatten(s) }), {})
    : input && typeof input === 'object'
      ? (input as Record<string, unknown>)
      : {};

const chipViews = (tree: TestRenderer.ReactTestRenderer) =>
  rootOf(tree)
    .findAllByType('View')
    .map((v: any) => flatten(v.props.style))
    .filter((s: Record<string, unknown>) => s.width === Space.xlXxl && s.borderRadius === Radius.full);

describe('NotificationStatusIcon event chip', () => {
  it('renders the accent glyph on a tinted circular disc by default', () => {
    const accent = LIGHT_COLORS.successText;
    const tree = render(<NotificationStatusIcon icon="cash-outline" accentColor={accent} />);

    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.name).toBe('cash-outline');
    expect(glyph.props.color).toBe(accent);
    expect(glyph.props.size).toBe(IconSize.lg);

    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].height).toBe(Space.xlXxl);
    // The disc is the SAME accent at ~14% alpha — derived, so every category
    // keeps its own hue and the tint follows the theme's light/dark variant.
    expect(chips[0].backgroundColor).toBe(withAlpha(accent, 0.14));
  });

  it('declares the glyph decorative — the row owns the label', () => {
    const tree = render(
      <NotificationStatusIcon icon="trophy-outline" accentColor={LIGHT_COLORS.warningText} />,
    );
    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.accessibilityElementsHidden).toBe(true);
    expect(glyph.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('keeps the legacy bare-glyph escape: chip={false} renders no disc', () => {
    const accent = LIGHT_COLORS.dangerText;
    const tree = render(
      <NotificationStatusIcon icon="alert-circle-outline" accentColor={accent} chip={false} />,
    );
    expect(chipViews(tree)).toHaveLength(0);
    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.color).toBe(accent);
    expect(glyph.props.accessibilityElementsHidden).toBe(true);
  });

  it('falls back to a neutral disc when the accent is not #rrggbb', () => {
    // A disc in the glyph's own colour would swallow the glyph; a named
    // colour that withAlpha cannot tint takes the neutral surface instead.
    const tree = render(<NotificationStatusIcon icon="wallet-outline" accentColor="tomato" />);
    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].backgroundColor).toBe(LIGHT_COLORS.surfaceAlt);
    expect(rootOf(tree).findByType('Ionicons').props.color).toBe('tomato');
  });
});

describe('notification row interaction ownership', () => {
  it('updates the visual and spoken unread state from the feed and exposes separate actions', () => {
    const event = {
      eventType: 'new_follower',
      title: 'New follower',
      readAt: null,
      actorRef: { displayName: 'Alex', avatarUrl: 'https://example.com/avatar.png' },
    } as NotificationEventV2;
    const open = vi.fn();
    const profile = vi.fn();
    const action = vi.fn();
    const row = (isUnread: boolean) => (
      <SocialNotificationRow
        event={event}
        time="2h"
        isUnread={isUnread}
        onPress={open}
        onActorPress={profile}
        inlineActions={[{ id: 'review', label: 'Review', onPress: action }]}
      />
    );
    const tree = render(row(true));
    const getControls = () => tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button');
    const controls = getControls();
    expect(controls).toHaveLength(3);
    expect(controls[1].props.accessibilityLabel).toMatch(/unread/i);
    expect(controls[1].findAll((node) => node.props.accessibilityRole === 'button' && node !== controls[1])).toHaveLength(0);
    const unreadMarkers = () => tree.root.findAll((node) =>
      typeof node.type === 'string' && node.props.testID === 'notification-unread-indicator');
    expect(unreadMarkers()).toHaveLength(1);
    act(() => controls[2].props.onPress());
    act(() => controls[0].props.onPress());
    expect(open).not.toHaveBeenCalled();
    expect(profile).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledOnce();
    act(() => tree.update(row(false)));
    expect(getControls()[1].props.accessibilityLabel).not.toMatch(/unread/i);
    expect(unreadMarkers()).toHaveLength(0);
    act(() => tree.unmount());
  });
});
