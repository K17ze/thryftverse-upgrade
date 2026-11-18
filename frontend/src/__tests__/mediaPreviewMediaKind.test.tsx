import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';

vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CachedImage', props),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

import { MediaPreview } from '../components/MediaPreview';

it('uses authoritative video kind for opaque URI badge, accessibility and CachedImage', async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<MediaPreview uri="opaque-video" mediaKind="video" onPress={vi.fn()} />);
  });
  const pressable = tree.root.findByType('Pressable' as React.ElementType);
  const image = tree.root.findByType('CachedImage' as React.ElementType);
  expect(pressable.props.accessibilityLabel).toBe('Play video');
  expect(image.props).toMatchObject({ uri: 'opaque-video', mediaKind: 'video', showPlayBadge: true });
  await act(async () => tree.unmount());
});

it('keeps URI inference when kind is omitted and honors explicit image kind', async () => {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<MediaPreview uri="clip.mp4" onPress={vi.fn()} />); });
  expect(tree.root.findByType('Pressable' as React.ElementType).props.accessibilityLabel).toBe('Play video');
  expect(tree.root.findByType('CachedImage' as React.ElementType).props.showPlayBadge).toBe(true);
  await act(async () => tree.unmount());

  await act(async () => {
    tree = TestRenderer.create(<MediaPreview uri="clip.mp4" mediaKind="image" onPress={vi.fn()} />);
  });
  const pressable = tree.root.findByType('Pressable' as React.ElementType);
  const image = tree.root.findByType('CachedImage' as React.ElementType);
  expect(pressable.props.accessibilityLabel).toBe('View image');
  expect(image.props).toMatchObject({ mediaKind: 'image', showPlayBadge: false });
  await act(async () => tree.unmount());
});
