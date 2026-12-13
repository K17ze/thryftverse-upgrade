import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { IconSize } from '../theme/iconTokens';
import { AppGlyph } from '../components/common/AppGlyph';
import { Radius, Space } from '../theme/designTokens';
import { withAlpha } from '../utils/color';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));

// NotificationRowBase imports CachedImage, which pulls expo-linear-gradient
// through Node's loader — stubbed exactly as notificationStatusIconChip.test.tsx
// does; this suite reads the wrapper, not the thumbnail path.
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
import {
  StatusIconChip,
  STATUS_ICON_CHIP_ALPHA } from '../components/common/StatusIconChip';
import { NotificationStatusIcon } from '../components/notifications/NotificationRowBase';

const render = (el: React.ReactElement): TestRenderer.ReactTestRenderer => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(el);
  });
  return tree;
};

// Host elements ('Ionicons', 'View') are strings in the test surface — the
// suite reads them through an untyped root, same as
// notificationStatusIconChip.test.tsx / iconographySystem.test.tsx.
const rootOf = (tree: TestRenderer.ReactTestRenderer) => tree.root as any;

// Same style-array flattening the notification chip suite uses — the chip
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

describe('StatusIconChip shared status disc', () => {
  it('renders the accent glyph centred on a 40pt disc tinted by the accent', () => {
    const accent = LIGHT_COLORS.successText;
    const tree = render(<StatusIconChip icon="checkmark-circle" accentColor={accent} />);

    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.name).toBe('checkmark-circle');
    expect(glyph.props.color).toBe(accent);
    expect(glyph.props.size).toBe(IconSize.lg);

    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].height).toBe(Space.xlXxl);
    // The disc is the SAME accent at the exported chip alpha — derived, so
    // every status family keeps its own hue.
    expect(chips[0].backgroundColor).toBe(withAlpha(accent, STATUS_ICON_CHIP_ALPHA));
    expect(STATUS_ICON_CHIP_ALPHA).toBe(0.14);
  });

  it('honours a smaller glyph size inside the same disc geometry', () => {
    const tree = render(
      <StatusIconChip icon="car-outline" accentColor={LIGHT_COLORS.brand} size="sm" />,
    );
    expect(rootOf(tree).findByType('Ionicons').props.size).toBe(IconSize.sm);
    expect(chipViews(tree)).toHaveLength(1);
  });

  it('falls back to a neutral disc when the accent is not #rrggbb', () => {
    // A disc in the glyph's own colour would swallow the glyph; a named
    // colour that withAlpha cannot tint takes the neutral surface instead.
    const tree = render(<StatusIconChip icon="wallet-outline" accentColor="tomato" />);
    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].backgroundColor).toBe(LIGHT_COLORS.surfaceAlt);
    expect(rootOf(tree).findByType('Ionicons').props.color).toBe('tomato');
  });

  it('keeps the bare-glyph escape: chip={false} renders no disc', () => {
    const accent = LIGHT_COLORS.dangerText;
    const tree = render(
      <StatusIconChip icon="alert-circle-outline" accentColor={accent} chip={false} />,
    );
    expect(chipViews(tree)).toHaveLength(0);
    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.color).toBe(accent);
  });

  it('declares the glyph decorative — the row/banner owns the label', () => {
    const tree = render(
      <StatusIconChip icon="trophy-outline" accentColor={LIGHT_COLORS.warningText} />,
    );
    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.accessibilityElementsHidden).toBe(true);
    expect(glyph.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('declares the glyph decorative in the bare-glyph path too', () => {
    const tree = render(
      <StatusIconChip icon="time-outline" accentColor={LIGHT_COLORS.brand} chip={false} />,
    );
    const glyph = rootOf(tree).findByType('Ionicons');
    expect(glyph.props.accessibilityElementsHidden).toBe(true);
  });
});

describe('NotificationStatusIcon → StatusIconChip wrapper', () => {
  // The 4 notification row presenters keep their import; the chip is the
  // same shared primitive underneath, so the disc contract must not drift.
  it('renders the identical disc through the notification API', () => {
    const accent = LIGHT_COLORS.brand;
    const tree = render(<NotificationStatusIcon icon="cash-outline" accentColor={accent} />);
    const chips = chipViews(tree);
    expect(chips).toHaveLength(1);
    expect(chips[0].backgroundColor).toBe(withAlpha(accent, STATUS_ICON_CHIP_ALPHA));
    expect(tree.root.findByType(AppGlyph).props.name).toBe('cash-notes');
  });
});
