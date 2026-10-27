/**
 * renderedViewDocument — live-layer and secondary-media contract.
 *
 * The baked artifact is the flattened source of truth for everything the
 * renderer burned in. The view page must:
 *
 * - keep dynamic stickers live — a countdown ticks every second in the
 *   editor (CountdownLayerContent), so a frozen baked readout must not be
 *   the only copy the viewer gets;
 * - drop secondary media layers when the artifact is a still image,
 *   because the still path composites EVERY visible media layer into the
 *   bake (keeping them would double-draw and double alpha-blend);
 * - keep secondary media layers when the artifact is a video — a video
 *   bake can only contain the primary clip, so dropping would lose the
 *   authored media entirely;
 * - still substitute the primary layer with the artifact and clear every
 *   baked edit field.
 */
import { describe, expect, it } from 'vitest';

import { pageWithRenderedMedia } from '../renderedViewDocument';
import type { CreatorLayer, CreatorPage } from '../../core/projectStore/composition';

function mediaLayer(overrides: Record<string, unknown> = {}, id = 'media_1'): CreatorLayer {
  return {
    id,
    type: 'media',
    x: 0.6,
    y: 0.4,
    width: 0.8,
    height: 0.7,
    scale: 1.4,
    rotation: 12,
    zIndex: 0,
    locked: false,
    hidden: false,
    opacity: 0.8,
    payload: {
      mediaUri: 'file:///raw/photo.jpg',
      mediaType: 'image',
      contentFit: 'cover',
      trimStartMs: 500,
      speed: 2,
      filterId: 'noir',
      effects: [{ id: 'e1', type: 'filter', filterId: 'noir', intensity: 0.8 }],
      focalPoint: { x: 0.3, y: 0.7 },
      ...overrides,
    },
  } as unknown as CreatorLayer;
}

function overlayLayer(type: string, id: string): CreatorLayer {
  return {
    id,
    type,
    x: 0.5,
    y: 0.5,
    width: 0.4,
    height: 0.2,
    scale: 1,
    rotation: 0,
    zIndex: 1,
    locked: false,
    hidden: false,
    opacity: 1,
    payload: {},
  } as unknown as CreatorLayer;
}

const basePage = (layers: CreatorLayer[]): CreatorPage =>
  ({ id: 'page_1', layers, durationMs: 5000 }) as unknown as CreatorPage;

describe('pageWithRenderedMedia — countdown stays live', () => {
  it.each(['image', 'video'] as const)(
    'keeps the countdown layer live over the %s bake so it keeps ticking',
    (renderedMediaType) => {
      const page = basePage([
        mediaLayer(),
        overlayLayer('countdown', 'cd1'),
        overlayLayer('text', 't1'),
      ]);
      const out = pageWithRenderedMedia(
        page,
        `https://cdn.example.com/render.${renderedMediaType === 'video' ? 'mp4' : 'jpg'}`,
        renderedMediaType,
      );
      const countdown = out.layers.find((l) => l.id === 'cd1');
      expect(countdown).toBeDefined();
      expect(countdown!.type).toBe('countdown');
      // Baked static overlays are still dropped — only live data stays.
      expect(out.layers.map((l) => l.type)).not.toContain('text');
    },
  );
});

describe('pageWithRenderedMedia — secondary media layers', () => {
  const pageWithSecondaryMedia = () =>
    basePage([mediaLayer(), mediaLayer({ mediaUri: 'file:///raw/second.jpg' }, 'media_2')]);

  it('drops secondary media on an image bake — the still already contains it', () => {
    const out = pageWithRenderedMedia(
      pageWithSecondaryMedia(),
      'https://cdn.example.com/render.jpg',
      'image',
    );
    const medias = out.layers.filter((l) => l.type === 'media');
    expect(medias).toHaveLength(1);
    expect(medias[0]!.payload.mediaUri).toBe('https://cdn.example.com/render.jpg');
    expect(out.layers.find((l) => l.id === 'media_2')).toBeUndefined();
  });

  it('keeps secondary media verbatim on a video bake — the bake cannot contain it', () => {
    const out = pageWithRenderedMedia(
      pageWithSecondaryMedia(),
      'https://cdn.example.com/render.mp4',
      'video',
    );
    const medias = out.layers.filter((l) => l.type === 'media');
    expect(medias).toHaveLength(2);
    expect(medias[1]!.id).toBe('media_2');
    expect(medias[1]!.payload.mediaUri).toBe('file:///raw/second.jpg');
  });
});

describe('pageWithRenderedMedia — primary substitution', () => {
  it('replaces the first visible media layer with the artifact and clears baked fields', () => {
    const out = pageWithRenderedMedia(
      basePage([mediaLayer(), mediaLayer({}, 'media_2')]),
      'https://cdn.example.com/render.jpg',
      'image',
    );
    const primary = out.layers.find((l) => l.type === 'media');
    expect(primary).toBeDefined();
    expect(primary!.payload.mediaUri).toBe('https://cdn.example.com/render.jpg');
    expect(primary!.payload.mediaType).toBe('image');
    // Every baked behavior must not re-apply.
    expect(primary!.payload.trimStartMs).toBeUndefined();
    expect(primary!.payload.speed).toBeUndefined();
    expect(primary!.payload.filterId).toBeUndefined();
    expect(primary!.payload.effects).toBeUndefined();
    expect(primary!.payload.focalPoint).toBeUndefined();
    // Identity geometry — the artifact is a full-canvas render.
    expect(primary!.x).toBe(0.5);
    expect(primary!.y).toBe(0.5);
    expect(primary!.width).toBe(1);
    expect(primary!.scale).toBe(1);
    expect(primary!.rotation).toBe(0);
    expect(primary!.opacity).toBe(1);
  });
});
