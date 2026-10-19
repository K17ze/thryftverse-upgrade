/**
 * mediaExportService — the exportability gate in front of the render
 * paths, and the prepare/commit seam.
 *
 * The gate refuses invalid compositions before any render work — the
 * offer (`describeOnDeviceVideoSave`), the session
 * (`startOnDeviceVideoSave`) and the image/video export entry points all
 * answer from the same check. The prepare/commit split freezes a real
 * request (overlays rasterised, session id assigned) that a surface can
 * hold until commit.
 *
 * The adapter and the plan are the real ones; only the two native modules
 * are mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const jsExportImageMock = vi.fn();
const exportVideoMock = vi.fn();
const cancelNativeMock = vi.fn();
const mediaExportImageMock = vi.fn();
let videoModuleLinked = true;
let mediaModuleLinked = false;

vi.mock('../../../../modules/thryft-media-export/src', () => ({
  isJsExportAvailable: vi.fn(() => true),
  jsExportImage: (...args: unknown[]) => jsExportImageMock(...args),
  isMediaExportAvailable: vi.fn(() => mediaModuleLinked),
  getMediaExport: vi.fn(() => (mediaModuleLinked ? { exportImage: mediaExportImageMock } : null)),
}));

vi.mock('../../../../modules/thryft-video-export/src', () => ({
  isVideoExportAvailable: vi.fn(() => videoModuleLinked),
  exportVideo: (...args: unknown[]) => exportVideoMock(...args),
  cancelVideoExport: (...args: unknown[]) => cancelNativeMock(...args),
}));

import {
  describeOnDeviceVideoSave,
  startOnDeviceVideoSave,
  prepareOnDeviceVideoSave,
  startPreparedVideoSave,
  exportDocumentImage,
  exportDocumentVideo,
} from '../mediaExportService';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';

function mediaLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'media_1', type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///cache/clip.mp4', mediaType: 'video',
      contentFit: 'cover', opacity: 1, ...overrides,
    },
  } as CreatorLayer;
}

function imageLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'media_1', type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///cache/photo.jpg', mediaType: 'image',
      contentFit: 'cover', opacity: 1, ...overrides,
    },
  } as CreatorLayer;
}

function textLayer(): CreatorLayer {
  return {
    id: 'text_1', type: 'text',
    x: 0.5, y: 0.2, width: 0.8, height: 0.1,
    scale: 1, rotation: 0, zIndex: 10,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'Hello', textColor: '#ffffff', alignment: 'center', opacity: 1, fontSize: 48 },
  } as CreatorLayer;
}

function doc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'doc_1', type: 'look', version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
    pages,
    metadata: {}, updatedAt: new Date().toISOString(),
  } as unknown as CreatorDocument;
}

const singleClip = () => doc([{ id: 'page_1', layers: [mediaLayer()] } as CreatorPage]);
const overLongClip = () =>
  doc([{ id: 'page_1', layers: [mediaLayer({ videoDurationMs: 120_000 })] } as CreatorPage]);

const verifiedFile = {
  uri: 'file:///out/composition.mp4',
  width: 1080, height: 1920, sizeBytes: 812_344, mimeType: 'video/mp4',
};

beforeEach(() => {
  jsExportImageMock.mockReset();
  jsExportImageMock.mockResolvedValue({ uri: 'file:///cache/overlay.png', width: 1080, height: 1920, sizeBytes: 10 });
  exportVideoMock.mockReset();
  cancelNativeMock.mockReset();
  mediaExportImageMock.mockReset();
  videoModuleLinked = true;
  mediaModuleLinked = false;
});

describe('the gate in front of the render paths', () => {
  it('declines the offer with the exportability block, not a composition cause', () => {
    const support = describeOnDeviceVideoSave(overLongClip(), 'page_1');
    expect(support).toEqual({
      supported: false,
      block: {
        kind: 'not_exportable',
        block: {
          reason: 'duration_too_long',
          pageId: 'page_1',
          durationMs: 120_000,
          limitMs: 60_000,
        },
      },
    });
  });

  it('rejects the session before any native work when the gate refuses', async () => {
    const started = startOnDeviceVideoSave(overLongClip(), 'page_1', { quality: 'feed', jobId: 'j' });
    await expect(started.promise).rejects.toEqual({
      type: 'not_exportable',
      block: {
        reason: 'duration_too_long',
        pageId: 'page_1',
        durationMs: 120_000,
        limitMs: 60_000,
      },
    });
    expect(exportVideoMock).not.toHaveBeenCalled();
    expect(jsExportImageMock).not.toHaveBeenCalled();
  });

  it('refuses a video export with no media before touching a module', async () => {
    const textOnly = doc([{ id: 'page_1', layers: [textLayer()], durationMs: 5000 } as CreatorPage]);
    await expect(exportDocumentVideo(textOnly)).rejects.toEqual({
      type: 'not_exportable',
      block: { reason: 'no_media' },
    });
    expect(exportVideoMock).not.toHaveBeenCalled();
  });

  it('refuses an image export for a page that is not in the document', async () => {
    await expect(exportDocumentImage(singleClip(), 'missing_page')).rejects.toEqual({
      type: 'not_exportable',
      block: { reason: 'page_not_found', pageId: 'missing_page' },
    });
    expect(jsExportImageMock).not.toHaveBeenCalled();
    expect(mediaExportImageMock).not.toHaveBeenCalled();
  });
});

describe('the prepare/commit seam', () => {
  it('prepares a frozen request without starting the encode', async () => {
    const prep = await prepareOnDeviceVideoSave(singleClip(), 'page_1', { quality: 'feed', jobId: 'prep-1' });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    expect(prep.prepared.jobId).toBe('prep-1');
    expect(prep.prepared.request).toMatchObject({
      sourceUri: 'file:///cache/clip.mp4',
      sessionId: 'prep-1',
      outputFormat: 'mp4',
    });
    // Prepare does not encode.
    expect(exportVideoMock).not.toHaveBeenCalled();
  });

  it('returns the typed refusal instead of throwing when prepare cannot proceed', async () => {
    const prep = await prepareOnDeviceVideoSave(overLongClip(), 'page_1', { quality: 'feed' });
    expect(prep).toEqual({
      ok: false,
      error: {
        type: 'not_exportable',
        block: expect.objectContaining({ reason: 'duration_too_long' }),
      },
    });
    expect(exportVideoMock).not.toHaveBeenCalled();
  });

  it('commits a prepared request through the native session', async () => {
    exportVideoMock.mockImplementation(() => ({ promise: Promise.resolve(verifiedFile), cancel: vi.fn() }));
    const prep = await prepareOnDeviceVideoSave(singleClip(), 'page_1', { quality: 'feed', jobId: 'prep-2' });
    if (!prep.ok) throw new Error('expected prepare to succeed');
    const started = startPreparedVideoSave(prep.prepared);
    const result = await started.promise;
    expect(result).toMatchObject({ uri: verifiedFile.uri, width: 1080, height: 1920 });
    expect(exportVideoMock.mock.calls[0]![0]).toBe(prep.prepared.request);
    expect(started.jobId).toBe('prep-2');
  });

  it('never reaches the encoder when stopped between prepare and commit', async () => {
    const prep = await prepareOnDeviceVideoSave(singleClip(), 'page_1', { quality: 'feed', jobId: 'prep-3' });
    if (!prep.ok) throw new Error('expected prepare to succeed');
    const started = startPreparedVideoSave(prep.prepared);
    started.cancel();
    await expect(started.promise).rejects.toEqual({ type: 'cancelled' });
    expect(exportVideoMock).not.toHaveBeenCalled();
  });
});

describe('the composed session still holds the same guarantees', () => {
  it('prepares then encodes through one call', async () => {
    exportVideoMock.mockImplementation(() => ({ promise: Promise.resolve(verifiedFile), cancel: vi.fn() }));
    const started = startOnDeviceVideoSave(singleClip(), 'page_1', { quality: 'feed', jobId: 'one-call' });
    const result = await started.promise;
    expect(result).toMatchObject({ uri: verifiedFile.uri });
    expect(exportVideoMock.mock.calls[0]![0]).toMatchObject({ sessionId: 'one-call' });
  });

  it('a page with an image still exports through the JS path after the gate passes', async () => {
    jsExportImageMock.mockResolvedValue({ uri: 'file:///out/frame.png', width: 1080, height: 1920, sizeBytes: 42 });
    const imageDoc = doc([{ id: 'page_1', layers: [imageLayer()] } as CreatorPage]);
    const result = await exportDocumentImage(imageDoc, 'page_1');
    expect(result).toMatchObject({ uri: 'file:///out/frame.png' });
  });

  it('yields to the UI between the gate and the render', async () => {
    jsExportImageMock.mockResolvedValue({ uri: 'file:///out/frame.png', width: 1080, height: 1920, sizeBytes: 42 });
    const imageDoc = doc([{ id: 'page_1', layers: [imageLayer()] } as CreatorPage]);
    const pending = exportDocumentImage(imageDoc, 'page_1');
    // The gate has already decided, but the renderer is not entered on the
    // same tick — the paused preview and any export UI paint first (the
    // split-yield stage boundary).
    expect(jsExportImageMock).not.toHaveBeenCalled();
    await pending;
    expect(jsExportImageMock).toHaveBeenCalled();
  });

  it('yields to the UI between the gate and the video render too', async () => {
    exportVideoMock.mockImplementation(() => ({ promise: Promise.resolve(verifiedFile), cancel: vi.fn() }));
    const pending = exportDocumentVideo(singleClip(), { quality: 'feed' });
    expect(exportVideoMock).not.toHaveBeenCalled();
    await pending;
    expect(exportVideoMock).toHaveBeenCalled();
  });
});
