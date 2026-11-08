/**
 * The touch-target floor, measured against the reference apps instead of asserted.
 *
 * Why 48 and not 44: the compiled resource tables of the four reference APKs were read
 * entry by entry (.flagship/w89/arsc-dimensions.mjs -> reference-dimension-tables.txt).
 * In the 40-64dp band the most frequent value in every one of them is 48dp - 52 entries
 * in Depop, 58 in eBay, 80 in Pinterest, 60 in Snapchat - while 44dp appears at 8, 3, 43
 * and 25. This repository already declared 48 as IconHitTarget.preferred and 44 as
 * IconHitTarget.min; the gap was that only the floor was ever used. That is closed here:
 * the shared icon-button primitive and the glyph slop derive from the preferred value,
 * while visible chrome (36pt containment, 32pt chips) is unchanged on purpose, because a
 * larger target is not supposed to become a larger grey box.
 *
 * Open debt this test deliberately does not hide: Control.hit (44) is still used as a
 * visible box size in roughly 800 style declarations. Changing that would move layout on
 * hundreds of screens and is a separate, deliberately-sized changeset - see the note in
 * designTokens.ts and the implementation log.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { Control, Space } from '../theme/designTokens';
import { IconHitTarget } from '../theme/iconTokens';
import { AppIconButton } from '../components/common/AppIconButton';
import { FilterChipsBar } from '../components/auctionhome/FilterChipsBar';
import type { AuctionFilterChip } from '../hooks/auctionhome';
import type { ReactTestInstance } from 'react-test-renderer';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      surfaceAlt: '#F2F2F2',
      brand: '#123456',
      border: '#DDDDDD',
    },
    isDark: false,
  }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
// The shared setup mock covers the animation hooks but not the cleanup path
// AnimatedPressable runs on unmount, which is exactly where a hit area is decided.
vi.mock('react-native-reanimated', () => {
  const Reanimated = { createAnimatedComponent: (component: unknown) => component };
  return {
    __esModule: true,
    default: Reanimated,
    ...Reanimated,
    useSharedValue: (initial: unknown) => React.useRef({ value: initial }).current,
    useAnimatedStyle: (fn: unknown) => (typeof fn === 'function' ? (fn as () => unknown)() : {}),
    withSpring: (to: unknown) => to,
    withTiming: (to: unknown) => to,
    cancelAnimation: vi.fn(),
    // motionTokens builds its easing table from this export at module load.
    Easing: {
      linear: (v: number) => v,
      ease: (v: number) => v,
      quad: (v: number) => v,
      cubic: (v: number) => v,
      sin: (v: number) => v,
      in: (fn: unknown) => fn,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      bezier: () => (v: number) => v,
      steps: () => (v: number) => v,
    },
  };
});

const flatten = (input: unknown): Record<string, unknown> => {
  if (Array.isArray(input)) {
    return input.reduce((acc, part) => ({ ...acc, ...flatten(part) }), {} as Record<string, unknown>);
  }
  return input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
};

const resolveStyle = (styleProp: unknown): Record<string, unknown> =>
  flatten(typeof styleProp === 'function' ? (styleProp as (s: { pressed: boolean }) => unknown)({ pressed: false }) : styleProp);

describe('touch-target floor', () => {
  it('restores the icon button scale if it becomes disabled while pressed', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AppIconButton name="heart" accessibilityLabel="Save" />);
    });
    const pressableType = 'Pressable' as unknown as React.ElementType;
    act(() => renderer.root.findByType(pressableType).props.onPressIn());
    act(() => {
      renderer.update(<AppIconButton name="heart" accessibilityLabel="Save" testID="pressed" />);
    });
    expect(resolveStyle(renderer.root.findByType(pressableType).props.style).transform).toEqual([{ scale: 0.97 }]);
    act(() => {
      renderer.update(<AppIconButton name="heart" accessibilityLabel="Save" disabled />);
    });
    // Render once more to read the mocked animated style after the effect.
    act(() => {
      renderer.update(<AppIconButton name="heart" accessibilityLabel="Save" disabled testID="disabled" />);
    });
    expect(resolveStyle(renderer.root.findByType(pressableType).props.style).transform).toEqual([{ scale: 1 }]);
  });
  it('keeps 44 as the floor and 48 as the value default controls actually use', () => {
    expect(IconHitTarget.min).toBe(44);
    expect(IconHitTarget.preferred).toBe(48);
  });

  it('derives the glyph slop from the preferred target for both glyph sizes', () => {
    const compact = Control.iconCompact + Control.glyphHitSlop * 2;
    const standard = Control.icon + Control.glyphHitSlop * 2;
    expect(compact).toBe(IconHitTarget.preferred);
    expect(standard).toBeGreaterThanOrEqual(IconHitTarget.preferred);
  });

  it('gives the shared icon button a 48pt target without enlarging its visible chrome', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AppIconButton name="heart" containerVariant="contained" accessibilityLabel="Save item" accessibilityHint="Adds this item to your saved closet" testID="save" />,
      );
    });
    const pressable = (renderer.root as unknown as { findByType: (t: string) => ReactTestInstance }).findByType('Pressable');
    const hit = resolveStyle(pressable.props.style);
    expect(hit.width).toBe(IconHitTarget.preferred);
    expect(hit.height).toBe(IconHitTarget.preferred);
    const visual = flatten((pressable.children?.[0] as ReactTestInstance | undefined)?.props?.style ?? {});
    expect(visual.width).toBe(Control.chrome);
    expect(Number(visual.width)).toBeLessThan(IconHitTarget.preferred);
    act(() => renderer.unmount());
  });

  it('lifts a 32pt removable filter chip to the 48pt target inside the row this bar owns', () => {
    const chips: AuctionFilterChip[] = [
      { key: 'category-sneakers', type: 'category', label: 'Sneakers', value: 'sneakers' },
      { key: 'priceMax-40', type: 'priceMax', label: 'Under 40', value: '40' },
    ];
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <FilterChipsBar chips={chips} resultCount={12} onRemoveChip={vi.fn()} onClearAll={vi.fn()} />,
      );
    });
    const pressables = renderer.root.findAll((node) => typeof node.props.hitSlop === 'object' && node.props.hitSlop !== null);
    expect(pressables.length).toBeGreaterThanOrEqual(chips.length + 1);
    for (const pressable of pressables) {
      const slop = pressable.props.hitSlop as { top: number; bottom: number; left: number; right: number };
      const visible = resolveStyle(pressable.props.style);
      const minHeight = Number(visible.minHeight);
      expect(minHeight).toBe(Control.chromeCompact);
      // Reachable height, not painted height.
      expect(minHeight + slop.top + slop.bottom).toBeGreaterThanOrEqual(IconHitTarget.preferred);
      // Horizontal reach stays inside the rail gap so two chips cannot steal each other's taps.
      expect(slop.left * 2).toBeLessThanOrEqual(Space.xs);
      expect(slop.right * 2).toBeLessThanOrEqual(Space.xs);
    }
    act(() => renderer.unmount());
  });

  it('keeps the chip bar free of hardcoded control dimensions', () => {
    const source = readFileSync(resolve(__dirname, '../components/auctionhome/FilterChipsBar.tsx'), 'utf8');
    expect(source).toContain('minHeight: Control.chromeCompact');
    expect(source).toContain('minHeight: IconHitTarget.preferred');
    expect(source).not.toMatch(/minHeight:\s*\d+/);
  });
});
