import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { CreatorLayer, CreatorPage } from '../core/projectStore/composition';
import { resolveAnimatedTransform } from '../engine/pinResolver';
import { useLayerPinning, type UseLayerPinningResult } from './useLayerPinning';

const keyframe = (
  id: string,
  layerId: string,
  property: 'position' | 'positionX' | 'positionY' | 'scale' | 'rotation' | 'opacity',
  timeMs: number,
  value: number,
) => ({ id, layerId, property, timeMs, value, easing: 'linear' as const });

describe('useLayerPinning unpin freeze', () => {
  it('freezes the resolved pose and removes dormant transform tracks while preserving opacity animation', () => {
    const target = {
      id: 'target', type: 'media', x: 0.5, y: 0.5, width: 0.5, height: 0.5,
      scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
      payload: { mediaUri: 'file:///target.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 },
      keyframes: [
        keyframe('target-x0', 'target', 'positionX', 0, 0.2),
        keyframe('target-x1', 'target', 'positionX', 1000, 0.8),
      ],
    } as unknown as CreatorLayer;
    const sticker = {
      id: 'sticker', type: 'text', x: 0.1, y: 0.4, width: 0.2, height: 0.2,
      scale: 1, rotation: 0, zIndex: 1, locked: false, hidden: false, opacity: 1,
      payload: { text: 'Pinned caption' },
      pin: { layerId: 'target', anchor: { x: 0.5, y: 0.5 } },
      keyframes: [
        keyframe('legacy-x0', 'sticker', 'position', 0, 0.1),
        keyframe('x0', 'sticker', 'positionX', 0, 0.1),
        keyframe('x1', 'sticker', 'positionX', 1000, 0.2),
        keyframe('y0', 'sticker', 'positionY', 0, 0.3),
        keyframe('y1', 'sticker', 'positionY', 1000, 0.4),
        keyframe('s0', 'sticker', 'scale', 0, 1),
        keyframe('s1', 'sticker', 'scale', 1000, 3),
        keyframe('r0', 'sticker', 'rotation', 0, 0),
        keyframe('r1', 'sticker', 'rotation', 1000, 90),
        keyframe('o0', 'sticker', 'opacity', 0, 1),
        keyframe('o1', 'sticker', 'opacity', 1000, 0.5),
      ],
    } as unknown as CreatorLayer;
    const page = { id: 'page', layers: [target, sticker] } as CreatorPage;
    const updateLayer = vi.fn();
    let pinning!: UseLayerPinningResult;

    function Harness() {
      pinning = useLayerPinning({
        page,
        canvasWidth: 1000,
        canvasHeight: 1000,
        clipTimeMs: 1000,
        updateLayer,
      });
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness />); });
    act(() => pinning.unpinLayer('sticker'));

    expect(updateLayer).toHaveBeenCalledTimes(1);
    const [updatedId, patch, label] = updateLayer.mock.calls[0];
    expect(updatedId).toBe('sticker');
    expect(label).toBe('pinning.unpinCommitLabel'); // i18n key — test env has no loaded resources
    expect(patch).toMatchObject({
      pin: undefined,
      x: 0.8,
      y: 0.5,
      scale: 3,
      rotation: 90,
      manuallyPositioned: true,
    });
    expect(patch.keyframes).toEqual([
      keyframe('o0', 'sticker', 'opacity', 0, 1),
      keyframe('o1', 'sticker', 'opacity', 1000, 0.5),
    ]);

    act(() => tree.unmount());
  });

  it('bakes a media motion transform once, disables that transform effect, and preserves other payload data', () => {
    const target = {
      id: 'target', type: 'media', x: 0.5, y: 0.5, width: 0.5, height: 0.5,
      scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
      payload: { mediaUri: 'file:///target.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 },
    } as unknown as CreatorLayer;
    const sticker = {
      id: 'sticker', type: 'media', x: 0.1, y: 0.4, width: 0.2, height: 0.2,
      scale: 1, rotation: 0, zIndex: 1, locked: false, hidden: false, opacity: 1,
      payload: {
        mediaUri: 'file:///sticker.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1,
        motionEffect: { id: 'handheld', intensity: 1 },
        preservedMediaMetadata: 'keep-me',
      },
      pin: { layerId: 'target', anchor: { x: 0.75, y: 0.25 } },
    } as unknown as CreatorLayer;
    const page = { id: 'page', layers: [target, sticker] } as CreatorPage;
    const updateLayer = vi.fn();
    let pinning!: UseLayerPinningResult;
    function Harness() {
      pinning = useLayerPinning({
        page,
        canvasWidth: 1000,
        canvasHeight: 1000,
        clipTimeMs: 1200,
        pageDurationMs: 5000,
        updateLayer,
      });
      return null;
    }

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness />); });
    const beforeUnpin = resolveAnimatedTransform(sticker, {
      clipTimeMs: 1200,
      pageDurationMs: 5000,
      viewport: { width: 1000, height: 1000 },
      layersById: new Map([[target.id, target], [sticker.id, sticker]]),
    });
    act(() => pinning.unpinLayer('sticker'));

    const [, patch] = updateLayer.mock.calls[0];
    expect(patch).toMatchObject({ x: beforeUnpin.x, y: beforeUnpin.y, scale: beforeUnpin.scale, rotation: beforeUnpin.rotationDeg });
    expect(patch.payload).toMatchObject({
      mediaUri: 'file:///sticker.jpg',
      preservedMediaMetadata: 'keep-me',
      motionEffect: undefined,
    });
    const frozenLayer = { ...sticker, ...patch } as CreatorLayer;
    const afterUnpin = resolveAnimatedTransform(frozenLayer, {
      clipTimeMs: 2400,
      pageDurationMs: 5000,
      viewport: { width: 1000, height: 1000 },
      layersById: new Map([[target.id, target], [sticker.id, frozenLayer]]),
    });
    expect(afterUnpin).toMatchObject({
      x: beforeUnpin.x,
      y: beforeUnpin.y,
      scale: beforeUnpin.scale,
      rotationDeg: beforeUnpin.rotationDeg,
    });

    act(() => tree.unmount());
  });
});
