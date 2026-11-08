import { describe, expect, it } from 'vitest';
import type { CreatorLayer } from './layers';
import type { CreatorPage } from './pages';
import { baseLayer } from './baseLayer';
import { duplicatePageGraph } from './duplicatePage';

describe('duplicatePageGraph', () => {
  it('clones page-owned layer graphs and remaps clip, pin, and keyframe references', () => {
    const media: CreatorLayer = {
      ...baseLayer('media_source', 0),
      type: 'media',
      keyframes: [{ id: 'media_key', layerId: 'media_source', property: 'scale', timeMs: 0, value: 1.2, easing: 'linear' }],
      payload: { mediaUri: 'file:///photo.jpg', mediaType: 'image', contentFit: 'cover', opacity: 1 },
    };
    const overlay: CreatorLayer = {
      ...baseLayer('caption_source', 1),
      type: 'text',
      clipId: 'media_source',
      pin: { layerId: 'media_source', anchor: { x: 0.25, y: 0.75 } },
      keyframes: [{ id: 'caption_key', layerId: 'caption_source', property: 'opacity', timeMs: 0, value: 0.5, easing: 'linear' }],
      payload: { text: 'On this clip', textStyle: 'clean', textColor: '#fff', alignment: 'center', opacity: 1 },
    };
    const adjustment: CreatorLayer = {
      ...baseLayer('adjustment_source', 2),
      type: 'adjustment',
      payload: { effects: [], scope: { clipIds: ['media_source'] }, enabled: true, opacity: 1 },
    };
    const source: CreatorPage = { id: 'page_source', layers: [media, overlay, adjustment], durationMs: 7000 };

    const copy = duplicatePageGraph(source);
    const [copiedMedia, copiedOverlay, copiedAdjustment] = copy.layers;
    expect(copy.id).not.toBe(source.id);
    expect(copiedMedia.id).not.toBe(media.id);
    expect(copiedOverlay.id).not.toBe(overlay.id);
    expect(copiedOverlay.clipId).toBe(copiedMedia.id);
    expect(copiedOverlay.pin?.layerId).toBe(copiedMedia.id);
    expect(copiedOverlay.keyframes?.[0]).toMatchObject({ layerId: copiedOverlay.id, value: 0.5 });
    expect(copiedOverlay.keyframes?.[0].id).not.toBe(overlay.keyframes?.[0].id);
    expect(copiedMedia.keyframes?.[0]).toMatchObject({ layerId: copiedMedia.id, value: 1.2 });
    expect(copiedMedia.keyframes?.[0].id).not.toBe(media.keyframes?.[0].id);
    if (copiedAdjustment.type !== 'adjustment') throw new Error('Expected adjustment layer');
    expect(copiedAdjustment.payload.scope).toEqual({ clipIds: [copiedMedia.id] });
    expect(copiedOverlay.payload).not.toBe(overlay.payload);
    if (copiedOverlay.type !== 'text' || overlay.type !== 'text') throw new Error('Expected text layer');
    copiedOverlay.payload.text = 'Edited copy';
    expect(overlay.payload.text).toBe('On this clip');
  });
});
