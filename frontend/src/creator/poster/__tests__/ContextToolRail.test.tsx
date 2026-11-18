import React from 'react';
import { ScrollView } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { CreatorToolButton } from '../../controls/CreatorToolButton';
import { ContextToolRail } from '../ContextToolRail';

vi.mock('../../controls/CreatorToolButton', () => ({ CreatorToolButton: () => null }));
vi.mock('../../core/personalization/usePinnedTools', () => ({
  usePinnedTools: () => ({ pinned: [], recordUse: vi.fn() }),
}));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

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
  expect(more.props.accessibilityLabel).toBe('composer.moreOptions');
  act(() => { more.props.onPress(); primary.props.onPress(); });
  expect(openMore).toHaveBeenCalledOnce();
  expect(addText).toHaveBeenCalledOnce();
  act(() => tree.unmount());
});
