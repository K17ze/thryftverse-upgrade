/**
 * imageSaveFailureCopy tests — when a draft export fails, the sentence says
 * which part of the frame failed and what is still intact.
 *
 * The failures here are produced by the real resource collector and the real
 * decode loop, not hand-built, because the point of the change is that the
 * errors the app already throws carry enough information to be named. The
 * video half of this service has held that standard for every cause since
 * `videoSaveFailureCopy`; the image half had five causes and one sentence.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The two native entry points the service talks to are mocked, as in
// `mediaExportService.videoSave.test.ts`: what is under test is which failure
// is named, not whether this machine has a Skia surface or an encoder. The
// resource collector and the decode loop are the real ones.
vi.mock('../../../../modules/thryft-media-export/src', () => ({
  isJsExportAvailable: vi.fn(() => true),
  jsExportImage: vi.fn(),
  isMediaExportAvailable: vi.fn(() => false),
  getMediaExport: vi.fn(() => null),
}));

vi.mock('../../../../modules/thryft-video-export/src', () => ({
  isVideoExportAvailable: vi.fn(() => false),
  exportVideo: vi.fn(),
  cancelVideoExport: vi.fn(),
}));

// `react-native` is not parseable in this runner and the house tests stub it
// (`projectStore/draftPersistence.test.ts`). Nothing here reads from it.
vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios },
  Image: {},
  View: {},
  StyleSheet: { create: (styles: Record<string, unknown>) => styles },
}));

import {
  canRenderStaticLayers,
  collectImageResources,
  loadImageResources,
  unsupportedStaticLayers,
  ImageExportCapabilityError,
  ImageExportResourceError,
  type ImageResourceDocument,
  type ImageResourceLayer,
} from '../../../../modules/thryft-media-export/src/imageResources';
import { imageSaveFailureCopy } from '../mediaExportService';

type Background = ImageResourceDocument['canvas']['background'];

function documentWith(background: Background = { type: 'color', value: '#101010' }): ImageResourceDocument {
  return { canvas: { background }, assetRegistry: {} };
}

function layer(over: { id: string; type: string } & Partial<ImageResourceLayer>): ImageResourceLayer {
  return { hidden: false, opacity: 1, payload: {}, ...over } as ImageResourceLayer;
}

/** Runs the real thrower and hands back what it threw. */
function thrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error('expected the export to refuse, and it did not');
}

describe('the static render refuses exactly what it cannot draw, and says so', () => {
  it('lists the layers it is refusing', () => {
    const layers = [
      layer({ id: 'text-1', type: 'text' }),
      layer({ id: 'photo-1', type: 'media', payload: { mediaUri: 'file:///a.jpg', mediaType: 'image' } }),
      layer({ id: 'draw-1', type: 'draw', payload: { strokes: [] } }),
      layer({ id: 'sticker-1', type: 'gif', payload: { stillUrl: 'file:///still.png' } }),
      layer({ id: 'poll-1', type: 'vote', payload: {} }),
      layer({ id: 'no-still-1', type: 'gif', payload: {} }),
      layer({ id: 'clip-1', type: 'media', payload: { mediaUri: 'file:///v.mp4', mediaType: 'video' } }),
      layer({ id: 'cutout-1', type: 'draw', maskRef: 'mask-1', payload: { strokes: [] } }),
    ];

    // The boolean a surface asks and the reason a render refuses come from one
    // list, so they cannot disagree about this frame.
    expect(unsupportedStaticLayers(layers).map((l) => l.id)).toEqual(['poll-1', 'no-still-1', 'clip-1', 'cutout-1']);
    expect(canRenderStaticLayers(layers)).toBe(false);
    expect(canRenderStaticLayers(layers.slice(0, 4))).toBe(true);
    expect(unsupportedStaticLayers(layers.slice(0, 4))).toEqual([]);

    const error = thrownBy(() => collectImageResources(documentWith(), layers));
    expect(error).toBeInstanceOf(ImageExportCapabilityError);
    // The message the renderer has always thrown is unchanged…
    expect((error as Error).message).toContain('full export renderer');
    // …and it is now distinguishable from every other failure.
    expect(imageSaveFailureCopy(error)).toContain('nothing in your frame was changed');
  });
});

describe('a source that is no longer there is named by what it was', () => {
  it('a photo the device dropped', () => {
    const dropped = layer({ id: 'photo-2', type: 'media', payload: { mediaType: 'image' } });
    // The pre-flight cannot see this coming: the layer is a still image with a
    // type the renderer supports. Only the collector knows the file is gone,
    // which is exactly why the refusal it throws has to be readable.
    expect(canRenderStaticLayers([dropped])).toBe(true);
    const error = thrownBy(() => collectImageResources(documentWith(), [dropped]));
    expect(error).toBeInstanceOf(ImageExportResourceError);
    expect(imageSaveFailureCopy(error)).toContain('A photo in this frame is no longer on this device');
  });

  it('a background whose file is gone', () => {
    const error = thrownBy(() => collectImageResources(documentWith({ type: 'image', value: '' }), []));
    expect(error).toBeInstanceOf(ImageExportResourceError);
    expect(imageSaveFailureCopy(error)).toContain('The background in this frame');
  });

  it('a mask that will not decode', async () => {
    const requests = [{ key: 'mask:photo-3', role: 'mask' as const, uri: 'file:///mask.png' }];
    const failed = await loadImageResources<string>(requests, async () => {
      throw new Error('decode threw');
    }, () => undefined).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(ImageExportResourceError);
    expect(imageSaveFailureCopy(failed)).toBe('The cutout for this frame is still being prepared — try again in a moment.');
  });

  it('a frame that is a video points at the pipeline that can express it', () => {
    // `video_frame` is defensive: the layer table refuses a video source before
    // a still export reaches this branch. The copy exists for a caller that
    // goes straight to the renderer.
    expect(imageSaveFailureCopy(new ImageExportCapabilityError('video_frame')))
      .toBe('This frame is a video — use Save video to keep it as one.');
  });
});

describe('an unnamed failure keeps the surface’s own words', () => {
  it('says nothing it cannot support', () => {
    expect(imageSaveFailureCopy(new Error('something else happened'))).toBeNull();
    expect(imageSaveFailureCopy(undefined)).toBeNull();
    expect(imageSaveFailureCopy({ message: 'boom' })).toBeNull();
    expect(imageSaveFailureCopy({ name: 'ImageExportResourceError', role: 'unknown-role' })).toBeNull();
  });

  it('still recognises the failure when the module was loaded twice', () => {
    const foreign = Object.assign(
      new Error('The mask could not be loaded for export. Try again after it finishes loading.'),
      { name: 'ImageExportResourceError', role: 'mask' },
    );
    expect(foreign).not.toBeInstanceOf(ImageExportResourceError);
    expect(imageSaveFailureCopy(foreign)).toContain('cutout');
  });
});

describe('the sentences themselves', () => {
  it('gives each cause its own sentence, none of them generic', () => {
    const sentences = [
      imageSaveFailureCopy(new ImageExportResourceError('background')),
      imageSaveFailureCopy(new ImageExportResourceError('media')),
      imageSaveFailureCopy(new ImageExportResourceError('mask')),
      imageSaveFailureCopy(new ImageExportCapabilityError('video_frame')),
      imageSaveFailureCopy(new ImageExportCapabilityError('unsupported_layers')),
    ];
    expect(sentences.every((sentence) => typeof sentence === 'string' && sentence.length > 0)).toBe(true);
    const texts = sentences as string[];
    expect(new Set(texts).size).toBe(5);
    for (const text of texts) {
      expect(text.length).toBeLessThanOrEqual(120);
      expect(text).not.toMatch(/could not export/i);
      expect(text).not.toMatch(/something went wrong/i);
      // Renderer vocabulary stays out of the sentence.
      expect(text).not.toContain('full export renderer');
      expect(text).not.toContain('native video export pipeline');
    }
  });
});

describe('both draft-export surfaces use it', () => {
  const surfaces = [
    '../../look/composer/useLookDraftExport.ts',
    '../../poster/usePosterDraftExport.ts',
  ];

  for (const relative of surfaces) {
    it(`${relative.split('/').pop()} names a typed failure before falling back`, () => {
      const source = readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
      expect(source).toContain('imageSaveFailureCopy,');
      const named = source.indexOf('imageSaveFailureCopy(err)');
      const fallback = source.indexOf("show('Could not export ");
      expect(named).toBeGreaterThan(-1);
      expect(fallback).toBeGreaterThan(-1);
      expect(named).toBeLessThan(fallback);
    });
  }
});
