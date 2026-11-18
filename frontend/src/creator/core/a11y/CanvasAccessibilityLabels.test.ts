import { describe, expect, it } from 'vitest';
import type { CreatorLayer } from '../projectStore/composition';
import { getCanvasLayerForAction, promoteCanvasLayerSelection } from './CanvasAccessibilityLabels';

const layers = ['back', 'middle', 'front'].map((id) => ({ id })) as CreatorLayer[];

describe('canvas accessibility layer navigation', () => {
  it('advances and reverses in canvas painter order, wrapping at either end', () => {
    expect(getCanvasLayerForAction(layers, 'back', 'selectNextLayer')?.id).toBe('middle');
    expect(getCanvasLayerForAction(layers, 'middle', 'selectNextLayer')?.id).toBe('front');
    expect(getCanvasLayerForAction(layers, 'front', 'selectNextLayer')?.id).toBe('back');

    expect(getCanvasLayerForAction(layers, 'front', 'selectPreviousLayer')?.id).toBe('middle');
    expect(getCanvasLayerForAction(layers, 'middle', 'selectPreviousLayer')?.id).toBe('back');
    expect(getCanvasLayerForAction(layers, 'back', 'selectPreviousLayer')?.id).toBe('front');
  });

  it('starts at the first or last layer when no layer is selected', () => {
    expect(getCanvasLayerForAction(layers, null, 'selectNextLayer')?.id).toBe('back');
    expect(getCanvasLayerForAction(layers, null, 'selectPreviousLayer')?.id).toBe('front');
  });

  it('preserves explicit top and bottom actions and safely handles an empty canvas', () => {
    expect(getCanvasLayerForAction(layers, 'middle', 'selectTopLayer')?.id).toBe('front');
    expect(getCanvasLayerForAction(layers, 'middle', 'selectBottomLayer')?.id).toBe('back');
    expect(getCanvasLayerForAction([], null, 'selectNextLayer')).toBeNull();
    expect(getCanvasLayerForAction([], null, 'selectTopLayer')).toBeNull();
  });

  it('can navigate within a selected group and promote the primary without dropping members', () => {
    const selected = layers.filter((layer) => layer.id !== 'middle');
    expect(getCanvasLayerForAction(selected, 'back', 'selectNextLayer')?.id).toBe('front');
    expect(getCanvasLayerForAction(selected, 'front', 'selectTopLayer')?.id).toBe('front');
    expect(promoteCanvasLayerSelection(['back', 'front'], 'front')).toEqual(['front', 'back']);
    expect(promoteCanvasLayerSelection(['back', 'front'], 'middle')).toEqual(['middle']);
  });
});
