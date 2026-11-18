import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { DrawLayerContent } from '../../canvas/layers/DrawLayerContent';
import { CreatorLayerSchema } from '../../core/projectStore/composition';
import type { EmojiStroke } from '../../core/drawing/EmojiStroke';

let preview: React.ComponentProps<typeof EmojiStroke>;
vi.mock('../../core/drawing/EmojiStroke', () => ({ EmojiStroke: (props: typeof preview) => { preview = props; return null; } }));
vi.mock('../../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('@shopify/react-native-skia', () => ({ Canvas: (props: { children: React.ReactNode }) =>
  React.createElement('canvas', {}, props.children), Path: () => null, Skia: {} }));

it('replays the persisted authored spacing without an output-pixel clamp', () => {
  const layer = CreatorLayerSchema.parse({ id: 'ink', type: 'draw', width: 1, height: 1, payload: {
    strokes: [{ tool: 'emoji', emoji: '🔥', sourceWidth: 20, width: 1, emojiSize: 2, emojiSpacing: 2,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] }] } });
  if (layer.type !== 'draw') throw new Error('Expected drawing');
  let view: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(<DrawLayerContent layer={layer} width={20} height={20} />); });
  expect(preview.spacing).toBe(2); expect(preview.size).toBe(2);
  expect(preview.points).toEqual([{ x: 2, y: 10 }, { x: 18, y: 10 }]);
  act(() => view!.unmount());
});
