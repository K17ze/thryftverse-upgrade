/**
 * The rail's busy-phase contract.
 *
 * `ToolDefinition.onPress` is `() => void` — the tool contract cannot await,
 * so a tool that starts real async work (auto-adjust's pixel analysis,
 * segmentation, transcription) has no way to report that it is occupied
 * through the press handler alone. `busy` is that channel.
 *
 * The defect this locks out is the one that shipped: the poster rail wired
 * the async `handleAutoAdjust` as an ordinary tool, the hook's re-entrancy
 * guard silently ate the second tap, and the button rendered as idle the
 * whole time — a control that looks tappable and does nothing
 * (AGENTS.md §13). Both halves are asserted here, because either alone is
 * not enough:
 *
 *   1. the rail must SHOW the work (the button's loading treatment), and
 *   2. the rail must DECLINE the press, so the handler's guard is never the
 *      only thing standing between the user and a dead tap.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CreatorToolButton } from '../../controls/CreatorToolButton';
import { ContextToolRail } from '../../controls/ContextToolRail';
import type { ToolDefinition, ToolGroup } from '../../core/toolRegistry';

// Capture the props the rail hands each button instead of rendering the real
// one — the contract under test is what the rail *passes*, not the button's
// own visuals (which have their own suite).
const pressed = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('../../controls/CreatorToolButton', () => ({
  CreatorToolButton: (props: Record<string, unknown>) => {
    pressed.props.push(props);
    return null;
  },
}));

vi.mock('../../core/personalization/usePinnedTools', () => ({
  usePinnedTools: () => ({ pinned: [], recordUse: vi.fn() }),
}));

vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

function railWith(tool: ToolDefinition) {
  const groups: ToolGroup[] = [{
    context: 'poster-photo-default',
    primary: [tool],
    overflow: [],
  }];
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ContextToolRail
        context="poster-photo-default"
        groups={groups}
        onOverflowPress={vi.fn()}
      />,
    );
  });
  return tree;
}

function buttonPropsFor(toolId: string): Record<string, unknown> {
  const found = pressed.props.find((p) => p.testID === `creator-rail-cell-${toolId}`);
  if (!found) throw new Error(`rail never rendered a button for ${toolId}`);
  return found;
}

/** Invoke the press the rail wired for one tool, read back off the captured
 *  props rather than the tree — the rail renders more than one button cell
 *  (the overflow trigger), so a tree lookup is ambiguous. */
function pressTool(toolId: string): void {
  const { onPress } = buttonPropsFor(toolId);
  act(() => {
    (onPress as () => void)();
  });
}

describe('ContextToolRail busy phase', () => {
  it('reports a busy tool to the button as loading', () => {
    pressed.props.length = 0;
    railWith({
      id: 'auto',
      icon: 'bulb-outline',
      label: 'Auto',
      accessibilityLabel: 'Auto',
      busy: true,
      onPress: vi.fn(),
    });
    expect(buttonPropsFor('auto').loading).toBe(true);
  });

  it('leaves an idle tool un-loaded', () => {
    pressed.props.length = 0;
    railWith({
      id: 'layers',
      icon: 'layers-outline',
      label: 'Layers',
      accessibilityLabel: 'Layers',
      onPress: vi.fn(),
    });
    expect(buttonPropsFor('layers').loading).toBeFalsy();
  });

  it('declines the press of a busy tool so the tap is never silently swallowed', () => {
    pressed.props.length = 0;
    const onPress = vi.fn();
    railWith({
      id: 'auto',
      icon: 'bulb-outline',
      label: 'Auto',
      accessibilityLabel: 'Auto',
      busy: true,
      onPress,
    });
    pressTool('auto');
    expect(onPress).not.toHaveBeenCalled();
  });

  it('still presses an idle tool', () => {
    pressed.props.length = 0;
    const onPress = vi.fn();
    railWith({
      id: 'layers',
      icon: 'layers-outline',
      label: 'Layers',
      accessibilityLabel: 'Layers',
      onPress,
    });
    pressTool('layers');
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});