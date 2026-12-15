/**
 * CreatorToolButton — pinned-state indicator.
 *
 * The rail promotes pinned tools to the front of the strip; the button
 * owes the user a visible pin dot so the promotion reads as intentional,
 * not as an arbitrary reorder.
 */
import React from 'react';
import { View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { ActivityIndicator } from 'react-native';

import { CreatorToolButton } from '../CreatorToolButton';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

const colors = {
  textPrimary: '#111111', textSecondary: '#666666', textMuted: '#999999',
  brand: '#2D68FF', brandLight: 'rgba(45,104,255,0.12)',
  danger: '#FF3B30', success: '#34C759', warning: '#FF9500',
  dangerText: '#FF3B30', successText: '#34C759', warningText: '#FF9500',
  surface: '#FFFFFF', surfaceAlt: '#F5F5F5', surfaceElevated: '#EEEEEE',
  border: '#E5E5E5', textInverse: '#FFFFFF',
  scrimTextPrimary: '#FFFFFF', scrimTextSecondary: 'rgba(255,255,255,0.72)',
  scrimTextTertiary: 'rgba(255,255,255,0.5)',
};

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

vi.mock('../../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), rigid: vi.fn(), soft: vi.fn(),
    success: vi.fn(), error: vi.fn(), warning: vi.fn(), selection: vi.fn(),
    patterns: {}, playPattern: vi.fn(),
  }),
}));

vi.mock('../../../hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

function renderButton(props: Partial<React.ComponentProps<typeof CreatorToolButton>> = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <CreatorToolButton
        icon="star"
        label="Draw"
        accessibilityLabel="Draw"
        onPress={vi.fn()}
        {...props}
      />,
    );
  });
  return tree;
}

describe('CreatorToolButton busy state', () => {
  // A busy tool is occupied, not broken. The glyph slot used to render
  // nothing while loading, which left an empty cell — the control looked
  // like it had lost its icon rather than like it was working. The spinner
  // occupies the glyph's own box so the cell neither blanks nor shifts.
  it('keeps the glyph slot occupied while busy', () => {
    const tree = renderButton({ loading: true });
    const spinner = tree.root.findByType(ActivityIndicator);
    expect(spinner).toBeTruthy();
  });

  it('shows no spinner while idle', () => {
    const tree = renderButton({ loading: false });
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  });

  it('reports the busy state to assistive tech as disabled', () => {
    const tree = renderButton({ loading: true });
    const pressable = tree.root.findByType(AnimatedPressable);
    expect(pressable.props.accessibilityState?.disabled).toBe(true);
  });

  it('does not report a merely-disabled tool as busy', () => {
    const tree = renderButton({ disabled: true, loading: false });
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  });
});

describe('CreatorToolButton pinned indicator', () => {
  // react-native-web forwards testID onto the rendered host as well as the
  // composite, so a present pin matches more than once — assert presence,
  // not an exact count.
  it('renders the pin dot when pinned', () => {
    const tree = renderButton({ pinned: true });
    expect(tree.root.findAllByProps({ testID: 'creator-tool-button-pin' }).length).toBeGreaterThan(0);
    act(() => tree.unmount());
  });

  it('renders no pin dot by default', () => {
    const tree = renderButton();
    expect(tree.root.findAllByProps({ testID: 'creator-tool-button-pin' })).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('paints the pin dot with the theme-independent scrim ink, not the flipping brand', () => {
    // The rail floats over an always-dark scrim dock. The pin must read in both
    // themes, so it takes the fixed scrim white — colors.brand resolved to
    // near-black in light mode and vanished on the dock.
    const tree = renderButton({ pinned: true });
    const pin = tree.root.findAllByProps({ testID: 'creator-tool-button-pin' })[0];
    const style = pin.props.style;
    const entries = Array.isArray(style) ? style : [style];
    const fill = entries.find((s) => s && typeof s === 'object' && 'backgroundColor' in s);
    expect((fill as { backgroundColor?: string })?.backgroundColor).toBe(colors.scrimTextPrimary);
    expect((fill as { backgroundColor?: string })?.backgroundColor).not.toBe(colors.brand);
    act(() => tree.unmount());
  });
});

describe('CreatorToolButton single selected grammar', () => {
  it('mirrors the same active boolean into accessibilityState.selected', () => {
    const tree = renderButton({ active: true, testID: 'selected-probe' });
    const nodes = tree.root.findAllByProps({ testID: 'selected-probe' });
    expect(nodes.length).toBeGreaterThan(0);
    const stateNode = nodes.find((node) => node.props.accessibilityState);
    expect(stateNode?.props.accessibilityState.selected).toBe(true);
    act(() => tree.unmount());
  });

  it('leaves accessibilityState.selected unset when inactive', () => {
    const tree = renderButton({ active: false, testID: 'inactive-probe' });
    const nodes = tree.root.findAllByProps({ testID: 'inactive-probe' });
    expect(nodes.length).toBeGreaterThan(0);
    const stateNode = nodes.find((node) => node.props.accessibilityState);
    expect(stateNode?.props.accessibilityState.selected).toBeUndefined();
    act(() => tree.unmount());
  });
});
