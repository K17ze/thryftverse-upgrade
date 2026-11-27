import React from 'react';
import { ScrollView } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { CreatorToolButton } from '../../controls/CreatorToolButton';
import { ContextToolRail } from '../../controls/ContextToolRail';
import type { ToolGroup } from '../../core/toolRegistry';

vi.mock('../../controls/CreatorToolButton', () => ({ CreatorToolButton: () => null }));

const pinnedState = vi.hoisted(() => ({ pinned: [] as { toolId: string }[] }));
vi.mock('../../core/personalization/usePinnedTools', () => ({
  usePinnedTools: () => ({ pinned: pinnedState.pinned, recordUse: vi.fn() }),
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

const baseGroups: ToolGroup[] = [{
  context: 'poster-photo-default',
  primary: [{ id: 'text', icon: 'text', label: 'Text', accessibilityLabel: 'Add text', onPress: vi.fn() }],
  overflow: [
    { id: 'stickers', icon: 'happy-outline', label: 'Stickers', accessibilityLabel: 'Add stickers', onPress: vi.fn() },
    { id: 'draw', icon: 'brush-outline', label: 'Draw', accessibilityLabel: 'Draw', onPress: vi.fn() },
  ],
}];

function renderRail(groups: ToolGroup[] = baseGroups) {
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

it('keeps More reachable when tools scroll and the active context has no overflow tools', () => {
  const openMore = vi.fn();
  const addText = vi.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <ContextToolRail
        context="poster-photo-default"
        groups={[{
          context: 'poster-photo-default',
          primary: [{ id: 'text', icon: 'text', label: 'Text', accessibilityLabel: 'Add text', onPress: addText }],
          overflow: [],
        }]}
        onOverflowPress={openMore}
      />,
    );
  });
  const strip = tree.root.findByType(ScrollView);
  const primary = strip.findByType(CreatorToolButton);
  const more = tree.root.findAllByType(CreatorToolButton).find((item) => item !== primary)!;
  expect(strip.props.horizontal).toBe(true);
  expect(primary.props.accessibilityLabel).toBe('Add text');
  expect(primary.props.label).toBe('Text');
  expect(more.props.accessibilityLabel).toBe('composer.moreOptions');
  act(() => { more.props.onPress(); primary.props.onPress(); });
  expect(openMore).toHaveBeenCalledOnce();
  expect(addText).toHaveBeenCalledOnce();
  act(() => tree.unmount());
});

describe('pinned tools', () => {
  it('promotes a pinned overflow tool to the rail front and marks it pinned', () => {
    pinnedState.pinned = [{ toolId: 'draw' }];
    try {
      const tree = renderRail();
      const strip = tree.root.findByType(ScrollView);
      const railButtons = strip.findAllByType(CreatorToolButton);
      // The pinned overflow tool leads the strip, ahead of the context primary.
      expect(railButtons[0].props.accessibilityLabel).toBe('Draw');
      expect(railButtons[0].props.pinned).toBe(true);
      const textButton = railButtons.find((b) => b.props.accessibilityLabel === 'Add text')!;
      expect(textButton.props.pinned).toBe(false);
      // The promoted tool renders once — never duplicated on the rail.
      expect(railButtons.filter((b) => b.props.accessibilityLabel === 'Draw')).toHaveLength(1);
      act(() => tree.unmount());
    } finally {
      pinnedState.pinned = [];
    }
  });

  it('marks a pinned primary tool without duplicating it', () => {
    pinnedState.pinned = [{ toolId: 'text' }];
    try {
      const tree = renderRail();
      const strip = tree.root.findByType(ScrollView);
      const railButtons = strip.findAllByType(CreatorToolButton);
      const textButtons = railButtons.filter((b) => b.props.accessibilityLabel === 'Add text');
      expect(textButtons).toHaveLength(1);
      expect(textButtons[0].props.pinned).toBe(true);
      act(() => tree.unmount());
    } finally {
      pinnedState.pinned = [];
    }
  });

  it('ignores pinned ids that are not available in the active context', () => {
    pinnedState.pinned = [{ toolId: 'not-a-real-tool' }];
    try {
      const tree = renderRail();
      const strip = tree.root.findByType(ScrollView);
      const railButtons = strip.findAllByType(CreatorToolButton);
      expect(railButtons.map((b) => b.props.accessibilityLabel)).toEqual(['Add text']);
      act(() => tree.unmount());
    } finally {
      pinnedState.pinned = [];
    }
  });

  it('marks tools active when compositionContext derives an active mode or state', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <ContextToolRail
          context="poster-photo-default"
          groups={[{
            context: 'poster-photo-default',
            primary: [
              { id: 'draw', icon: 'brush-outline', label: 'Draw', accessibilityLabel: 'Draw', onPress: vi.fn() },
              { id: 'crop', icon: 'crop-outline', label: 'Crop', accessibilityLabel: 'Crop', onPress: vi.fn() },
            ],
            overflow: [],
          }]}
          compositionContext={{ drawMode: true, cropMode: false }}
          onOverflowPress={vi.fn()}
        />,
      );
    });
    const strip = tree.root.findByType(ScrollView);
    const buttons = strip.findAllByType(CreatorToolButton);
    const drawBtn = buttons.find((b) => b.props.accessibilityLabel === 'Draw')!;
    const cropBtn = buttons.find((b) => b.props.accessibilityLabel === 'Crop')!;
    expect(drawBtn.props.active).toBe(true);
    expect(cropBtn.props.active).toBe(false);
    act(() => tree.unmount());
  });
});
