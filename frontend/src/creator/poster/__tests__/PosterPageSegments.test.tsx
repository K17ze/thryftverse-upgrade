import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { TOP_BAR_HEIGHT } from '../../shared/safeZone';
import { PosterPageSegments, type PosterPageSegmentsProps } from '../composer/PosterPageSegments';

vi.mock('../../../components/AnimatedPressable', () => ({ AnimatedPressable: () => null }));
vi.mock('../../../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../components/common/AppIcon', () => ({ AppIcon: () => null }));

it('keeps the edit notice below the top bar and restores frame actions when editing ends', () => {
  const props = {
    styles: {}, colors: {}, topInset: 24,
    pages: [{ id: 'first' }, { id: 'second' }], activePageIndex: 0, pageCount: 2,
    goToPage: vi.fn(), haptic: { medium: vi.fn() }, setPageMenuIndex: vi.fn(), handleAddFrame: vi.fn(),
  } as unknown as PosterPageSegmentsProps;
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<PosterPageSegments {...props} navigationDisabled />); });
  expect(tree.root.findAllByType(AnimatedPressable)).toHaveLength(0);
  expect(tree.root.findAllByProps({ accessibilityLiveRegion: 'polite' })[0]?.props.children)
    .toBe('poster.timeline.finishEditingTextSwitchFrames');
  const noticeBand = tree.root.findAllByProps({ pointerEvents: 'none' })[0];
  expect(noticeBand?.props.style[1].top).toBe(props.topInset + TOP_BAR_HEIGHT);

  act(() => { tree.update(<PosterPageSegments {...props} />); });
  const [, secondFrame, addFrame] = tree.root.findAllByType(AnimatedPressable);
  expect(secondFrame.props.hitSlop).toBe(0);
  act(() => { secondFrame.props.onPress(); secondFrame.props.onLongPress(); addFrame.props.onPress(); });
  expect(props.goToPage).toHaveBeenCalledWith(1);
  expect(props.setPageMenuIndex).toHaveBeenCalledWith(1);
  expect(props.handleAddFrame).toHaveBeenCalledOnce();
  act(() => tree.unmount());
});
