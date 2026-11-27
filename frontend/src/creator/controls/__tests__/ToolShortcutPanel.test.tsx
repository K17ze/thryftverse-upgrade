import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, it, expect, vi } from 'vitest';
import { ToolShortcutPanel } from '../ToolShortcutPanel';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { ContextToolRailModel } from '../ContextToolRail';

vi.mock('../../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#000',
      textMuted: '#666',
      brand: '#007AFF',
      border: '#ccc',
      dangerText: '#FF3B30',
    },
  }),
}));

vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../../components/AnimatedPressable', () => {
  return { AnimatedPressable: () => null };
});

describe('ToolShortcutPanel', () => {
  it('mounts collapsed, expands on press, shows switch unchecked, handles save error', async () => {
    const setPinned = vi.fn().mockRejectedValue(new Error('save failed'));
    const reload = vi.fn();
    const model: ContextToolRailModel['shortcuts'] = {
      choices: [
        { id: 'draw', label: 'Draw', canPin: true },
      ],
      pinnedIds: new Set<string>(),
      maxPinned: 3,
      loading: false,
      loadFailed: false,
      reload,
      setPinned,
    };

    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<ToolShortcutPanel model={model} />);
    });

    // Find the expand/collapse toggle button (first AnimatedPressable)
    const pressables = renderer!.root.findAllByType(AnimatedPressable);
    expect(pressables.length).toBeGreaterThan(0);

    // First pressable should be the expand trigger
    const expandButton = pressables[0];
    await act(async () => {
      expandButton.props.onPress?.();
    });

    // After expanding, find a switch element with accessibilityRole 'switch' and checked false
    const switches = renderer!.root.findAll((node) => {
      if (typeof node === 'object' && node.type === AnimatedPressable) {
        return node.props.accessibilityRole === 'switch';
      }
      return false;
    });

    expect(switches.length).toBeGreaterThan(0);
    const switchNode = switches[0];
    expect(switchNode.props.accessibilityState?.checked).toBe(false);

    // Click the switch to pin 'draw'
    await act(async () => {
      await switchNode.props.onPress?.();
    });

    // Assert setPinned was called with ('draw', true)
    expect(setPinned).toHaveBeenCalledWith('draw', true);

    // After failed save, switch should still be unchecked
    const switchesAfter = renderer!.root.findAll((node) => {
      if (typeof node === 'object' && node.type === AnimatedPressable) {
        return node.props.accessibilityRole === 'switch';
      }
      return false;
    });
    expect(switchesAfter[0].props.accessibilityState?.checked).toBe(false);

    // Assert error text is rendered
    const texts = renderer!.root.findAll((node) => {
      if (typeof node === 'object' && Array.isArray(node.children)) {
        return node.children.includes('shortcuts.saveError');
      }
      return false;
    });
    expect(texts.length).toBeGreaterThan(0);

    await act(async () => {
      renderer!.unmount();
    });
  });

  it('renders pinned item with canPin false as checked and removable, unpins on click', async () => {
    const setPinned = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn();
    const model: ContextToolRailModel['shortcuts'] = {
      choices: [
        { id: 'draw', label: 'Draw', canPin: false },
      ],
      pinnedIds: new Set<string>(['draw']),
      maxPinned: 1,
      loading: false,
      loadFailed: false,
      reload,
      setPinned,
    };

    let renderer: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<ToolShortcutPanel model={model} />);
    });

    // Find the expand/collapse toggle button (first AnimatedPressable)
    const pressables = renderer!.root.findAllByType(AnimatedPressable);
    expect(pressables.length).toBeGreaterThan(0);

    const expandButton = pressables[0];
    await act(async () => {
      expandButton.props.onPress?.();
    });

    // Find the switch for 'draw'
    const switches = renderer!.root.findAll((node) => {
      if (typeof node === 'object' && node.type === AnimatedPressable) {
        return node.props.accessibilityRole === 'switch';
      }
      return false;
    });

    expect(switches.length).toBeGreaterThan(0);
    const switchNode = switches[0];

    // Since it's pinned, checked should be true
    expect(switchNode.props.accessibilityState?.checked).toBe(true);

    // canPin is false but the item is already pinned, so disabled should be false (can unpin)
    expect(switchNode.props.disabled).toBe(false);

    // Click to unpin
    await act(async () => {
      await switchNode.props.onPress?.();
    });

    expect(setPinned).toHaveBeenCalledWith('draw', false);

    await act(async () => {
      renderer!.unmount();
    });
  });
});
