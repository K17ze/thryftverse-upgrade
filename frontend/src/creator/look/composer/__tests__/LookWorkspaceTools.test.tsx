import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
// Importing i18n runs its module-level initI18n(), so t() resolves real
// locale strings (e.g. "More options") rather than returning the key.
import '../../../../i18n/i18n';
import { ContextToolRail } from '../../../controls/ContextToolRail';
import type { ToolContext, ToolGroup } from '../../../core/toolRegistry';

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

vi.mock('../../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors, isDark: false }),
}));

vi.mock('../../../../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), rigid: vi.fn(), soft: vi.fn(),
    success: vi.fn(), error: vi.fn(), warning: vi.fn(), selection: vi.fn(),
    patterns: {}, playPattern: vi.fn(),
  }),
}));

vi.mock('../../../../hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

// The rail renders a LinearGradient scrim band; the native gradient module
// has no harness alias in this environment, so the band is stubbed — the
// assertions below are about the tool column, not the gradient pixels.
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

// Pinned-tool resolution is shared with ContextToolRail; stubbed here so
// the column is deterministic (the pinning path itself is exercised by
// the 'pinned' case below through the same seam).
const pinnedState = vi.hoisted(() => ({ pinned: [] as { toolId: string }[] }));
vi.mock('../../../core/personalization/usePinnedTools', () => ({
  usePinnedTools: () => ({
    pinned: pinnedState.pinned,
    recent: [],
    pinTool: vi.fn(), unpinTool: vi.fn(), togglePin: vi.fn(),
    recordUse: vi.fn(), isPinned: () => false, loading: false,
  }),
}));

const groups: ToolGroup[] = [
  {
    context: 'look-default',
    primary: [
      { id: 'look-text', label: 'Text', icon: 'text', glyph: 'text', onPress: vi.fn(), accessibilityLabel: 'Add text', badge: 2 },
      { id: 'look-items', label: 'Items', icon: 'bag-outline', glyph: 'product-tag', onPress: vi.fn(), accessibilityLabel: 'Items' },
      { id: 'look-add-photo', label: 'Photo', icon: 'images-outline', onPress: vi.fn(), accessibilityLabel: 'Add photo' },
      { id: 'look-layout', label: 'Layout', icon: 'grid-outline', onPress: vi.fn(), accessibilityLabel: 'Layout' },
    ],
    overflow: [
      { id: 'look-stickers', label: 'Stickers', icon: 'happy-outline', glyph: 'sticker', onPress: vi.fn(), accessibilityLabel: 'Add stickers' },
    ],
  },
  {
    context: 'look-multi-select',
    primary: [
      { id: 'look-multi-front', label: 'Front', icon: 'arrow-up', onPress: vi.fn(), accessibilityLabel: 'Bring to front' },
      { id: 'look-multi-delete', label: 'Delete', icon: 'trash-outline', onPress: vi.fn(), accessibilityLabel: 'Delete', disabled: true },
    ],
    overflow: [],
  },
];

function Probe({
  context,
  onOverflowPress,
}: {
  context: ToolContext;
  onOverflowPress: () => void;
}) {
  return (
    <ContextToolRail
      context={context}
      groups={groups}
      onOverflowPress={onOverflowPress}
      primaryLimit={Number.POSITIVE_INFINITY}
    />
  );
}

function renderRail(context: 'look-default' | 'look-multi-select', onOverflowPress = vi.fn()) {
  let tree: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <Probe context={context} onOverflowPress={onOverflowPress} />,
    );
  });
  return tree!;
}

/**
 * Cells expose their tool through the a11y label. react-native-web forwards
 * the Pressable props onto its rendered host, so one control matches the
 * predicate twice (composite + host). Keeping only the outermost match per
 * ancestor chain collapses each control to a single handle.
 */
const isCell = (n: TestRenderer.ReactTestInstance) =>
  typeof n.props?.accessibilityLabel === 'string' &&
  typeof n.props?.onPress === 'function';

const cells = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(isCell).filter((n) => {
    let p = n.parent;
    while (p) {
      if (isCell(p)) return false;
      p = p.parent;
    }
    return true;
  });

const pressables = (tree: TestRenderer.ReactTestRenderer, label: string) =>
  cells(tree).filter((n) => n.props.accessibilityLabel === label);

describe('Look workspace tool rail', () => {
  it('renders the context primary tools with visible labels', () => {
    const tree = renderRail('look-default');
    const labels = ['Add text', 'Items', 'Add photo', 'Layout'];
    for (const label of labels) {
      expect(pressables(tree, label).length, label).toBe(1);
    }
    const textHost = (n: TestRenderer.ReactTestInstance) =>
      (n.type as unknown as string) === 'Text';
    const visible = tree.root.findAll(textHost).map((n) => String(n.props.children));
    for (const word of ['Text', 'Items', 'Photo', 'Layout']) {
      expect(visible).toContain(word);
    }
  });

  it('orders cells as authored: Text, Items, Photo, Layout, then More', () => {
    const tree = renderRail('look-default');
    const order = cells(tree).map((n) => n.props.accessibilityLabel as string);
    expect(order).toEqual(['Add text', 'Items', 'Add photo', 'Layout', 'More options']);
  });

  it('presses a tool through to its handler', () => {
    const tree = renderRail('look-default');
    const cell = pressables(tree, 'Layout')[0];
    act(() => { cell.props.onPress(); });
    expect(groups[0].primary[3].onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps project tools reachable when selection has no overflow', () => {
    const withOverflow = renderRail('look-default');
    expect(pressables(withOverflow, 'More options').length).toBe(1);

    const without = renderRail('look-multi-select');
    expect(pressables(without, 'More options').length).toBe(1);
  });

  it('routes More presses to the overflow callback', () => {
    const onOverflowPress = vi.fn();
    const tree = renderRail('look-default', onOverflowPress);
    act(() => { pressables(tree, 'More options')[0].props.onPress(); });
    expect(onOverflowPress).toHaveBeenCalledTimes(1);
  });

  it('renders a tool badge beside the label', () => {
    const tree = renderRail('look-default');
    const textHost = (n: TestRenderer.ReactTestInstance) =>
      (n.type as unknown as string) === 'Text';
    const visible = tree.root.findAll(textHost).map((n) => String(n.props.children));
    expect(visible).toContain('2');
  });

  it('does not fire a disabled tool', () => {
    const tree = renderRail('look-multi-select');
    const cell = pressables(tree, 'Delete')[0];
    act(() => { cell.props.onPress(); });
    expect(groups[1].primary[1].onPress).not.toHaveBeenCalled();
  });

  it('surfaces a pinned tool ahead of the context tools', () => {
    pinnedState.pinned = [{ toolId: 'look-layout' }];
    try {
      const tree = renderRail('look-default');
      const order = cells(tree).map((n) => n.props.accessibilityLabel as string);
      expect(order[0]).toBe('Layout');
      expect(order.slice(1)).toEqual(['Add text', 'Items', 'Add photo', 'More options']);
    } finally {
      pinnedState.pinned = [];
    }
  });
});
