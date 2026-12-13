/**
 * mediaExportService — the on-device video save session.
 *
 * What is under test is the part the interface depends on: that a save which
 * cannot happen is refused with a named cause instead of failing generically,
 * that a save stopped before the encoder started never reaches the encoder,
 * and that the progress the session hands out is the pipeline's own.
 *
 * The adapter and the plan are the real ones; only the two native modules are
 * mocked, so a rule that exists in the plan cannot quietly disagree with the
 * request builder here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const jsExportImageMock = vi.fn();
const exportVideoMock = vi.fn();
const cancelNativeMock = vi.fn();
let moduleLinked = true;

vi.mock('../../../../modules/thryft-media-export/src', () => ({
  isJsExportAvailable: vi.fn(() => true),
  jsExportImage: (...args: unknown[]) => jsExportImageMock(...args),
  isMediaExportAvailable: vi.fn(() => false),
  getMediaExport: vi.fn(() => null),
}));

vi.mock('../../../../modules/thryft-video-export/src', () => ({
  isVideoExportAvailable: vi.fn(() => moduleLinked),
  exportVideo: (...args: unknown[]) => exportVideoMock(...args),
  cancelVideoExport: (...args: unknown[]) => cancelNativeMock(...args),
}));

import {
  describeOnDeviceVideoSave,
  startOnDeviceVideoSave,
} from '../mediaExportService';
import type { CreatorDocument, CreatorLayer } from '../../core/projectStore/composition';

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

function textLayer(): CreatorLayer {
  return {
    id: 'text_1', type: 'text',
    x: 0.5, y: 0.2, width: 0.8, height: 0.1,
    scale: 1, rotation: 0, zIndex: 10,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'Hello', textColor: '#ffffff', alignment: 'center', opacity: 1, fontSize: 48 },
  } as CreatorLayer;
}

function lookDoc(layers: CreatorLayer[]): CreatorDocument {
  return {
    id: 'doc_1', type: 'look', version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
    pages: [{ id: 'page_1', layers }],
    metadata: {}, updatedAt: new Date().toISOString(),
  } as unknown as CreatorDocument;
}

const verifiedFile = {
  uri: 'file:///out/composition.mp4',
  width: 1080,
  height: 1920,
  sizeBytes: 812_344,
  mimeType: 'video/mp4',
};

beforeEach(() => {
  jsExportImageMock.mockReset();
  jsExportImageMock.mockResolvedValue({ uri: 'file:///cache/overlay.png', width: 1080, height: 1920, sizeBytes: 10 });
  exportVideoMock.mockReset();
  cancelNativeMock.mockReset();
  moduleLinked = true;
});

describe('describeOnDeviceVideoSave — the offer', () => {
  it('is declined when the pipeline is not linked in this build', () => {
    moduleLinked = false;
    const support = describeOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1');
    expect(support).toEqual({ supported: false, block: { kind: 'module_not_available' } });
  });

  it('carries the composition cause when the frame is not a single-clip job', () => {
    const support = describeOnDeviceVideoSave(lookDoc([mediaLayer({ filterId: 'mono' })]), 'page_1');
    expect(supported(support)).toBe(false);
    expect(support.block).toEqual({ kind: 'composition', cause: 'video_edit_unsupported' });
  });

  it('is accepted for a trimmed, sped-up, reversed clip with text burned over it', () => {
    const support = describeOnDeviceVideoSave(
      lookDoc([mediaLayer({ trimStartMs: 500, trimEndMs: 4000, speed: 1.5, reversed: true }), textLayer()]),
      'page_1',
    );
    expect(support.supported).toBe(true);
  });
});

function supported(s: { supported: boolean }): boolean {
  return s.supported;
}

describe('startOnDeviceVideoSave — the session', () => {
  it('hands back a job id the pipeline keys progress and cancellation by', async () => {
    exportVideoMock.mockImplementation(() => ({
      promise: Promise.resolve(verifiedFile),
      cancel: vi.fn(),
    }));
    const started = startOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1', { quality: 'feed', jobId: 'look-save-1' });
    const result = await started.promise;
    expect(started.jobId).toBe('look-save-1');
    expect(exportVideoMock.mock.calls[0]![0]).toMatchObject({ sessionId: 'look-save-1' });
    expect(result).toEqual({
      uri: verifiedFile.uri, width: 1080, height: 1920, sizeBytes: 812_344,
    });
  });

  it('fits the canvas aspect into the intent box on even pixels', async () => {
    exportVideoMock.mockImplementation(() => ({ promise: Promise.resolve(verifiedFile), cancel: vi.fn() }));
    // A 9:16 canvas against a 1080x1350 feed box: the height binds first.
    await startOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1', { quality: 'feed', jobId: 'j' }).promise;
    const request = exportVideoMock.mock.calls[0]![0] as { outputWidth: number; outputHeight: number };
    expect(request.outputWidth).toBe(758);
    expect(request.outputHeight).toBe(1350);
    expect(request.outputWidth % 2).toBe(0);
    expect(request.outputHeight % 2).toBe(0);
  });

  it('never delivers a smaller frame under HD than under Standard', async () => {
    exportVideoMock.mockImplementation(() => ({ promise: Promise.resolve(verifiedFile), cancel: vi.fn() }));
    // The premium tier is sold as "Higher resolution — larger file, longer
    // export". It has to actually be larger at every aspect ratio this app
    // authors, not just the landscape one the HD box was first drawn for.
    // A 1920x1080 HD box is height-bound for portrait content and landed a
    // 9:16 canvas at 606x1080 — 36% fewer pixels than the 758x1350 the
    // Standard tier produced.
    const aspects = [9 / 16, 4 / 5, 1, 3 / 4, 16 / 9];
    for (const aspectRatio of aspects) {
      const doc = {
        ...lookDoc([mediaLayer()]),
        canvas: { aspectRatio, background: { type: 'color', value: 'transparent' } },
      } as CreatorDocument;

      exportVideoMock.mockClear();
      await startOnDeviceVideoSave(doc, 'page_1', { quality: 'feed', jobId: 'j-feed' }).promise;
      const feed = exportVideoMock.mock.calls[0]![0] as { outputWidth: number; outputHeight: number };

      exportVideoMock.mockClear();
      await startOnDeviceVideoSave(doc, 'page_1', { quality: 'hd', jobId: 'j-hd' }).promise;
      const hd = exportVideoMock.mock.calls[0]![0] as { outputWidth: number; outputHeight: number };

      const feedPixels = feed.outputWidth * feed.outputHeight;
      const hdPixels = hd.outputWidth * hd.outputHeight;
      expect(
        hdPixels,
        `HD (${hd.outputWidth}x${hd.outputHeight}) must not undersell Standard (${feed.outputWidth}x${feed.outputHeight}) at aspect ${aspectRatio.toFixed(3)}`,
      ).toBeGreaterThan(feedPixels);
      // Encoders want even dimensions on both tiers.
      expect(hd.outputWidth % 2).toBe(0);
      expect(hd.outputHeight % 2).toBe(0);
    }
  });

  it('refuses a composition the contract cannot express, naming the cause', async () => {
    const started = startOnDeviceVideoSave(lookDoc([mediaLayer({ fadeInMs: 250 })]), 'page_1', { quality: 'feed', jobId: 'j' });
    await expect(started.promise).rejects.toEqual({ type: 'not_supported', cause: 'audio_edit_unsupported' });
    expect(exportVideoMock).not.toHaveBeenCalled();
    expect(() => started.cancel()).not.toThrow();
  });

  it('refuses without a pipeline rather than pretending to try', async () => {
    moduleLinked = false;
    const started = startOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1', { quality: 'feed', jobId: 'j' });
    await expect(started.promise).rejects.toEqual({ type: 'unsupported' });
    expect(exportVideoMock).not.toHaveBeenCalled();
  });

  it('passes the pipeline progress through unchanged', async () => {
    let reportProgress: ((p: number) => void) | undefined;
    exportVideoMock.mockImplementation((_request, onProgress: (p: number) => void) => {
      reportProgress = onProgress;
      return { promise: Promise.resolve(verifiedFile), cancel: vi.fn() };
    });
    const seen: number[] = [];
    const started = startOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1', {
      quality: 'feed',
      jobId: 'j',
      onProgress: (p) => { seen.push(p); },
    });
    await started.promise;
    expect(reportProgress).toBeTypeOf('function');
    reportProgress?.(0.25);
    reportProgress?.(0.99);
    expect(seen).toEqual([0.25, 0.99]);
  });

  it('stops before the encoder starts when the save is stopped during overlay rendering', async () => {
    let resolveOverlay: (r: unknown) => void = () => {};
    jsExportImageMock.mockImplementation(() => new Promise((resolve) => { resolveOverlay = resolve; }));

    const started = startOnDeviceVideoSave(
      lookDoc([mediaLayer(), textLayer()]), 'page_1', { quality: 'feed', jobId: 'stopped-early' },
    );
    started.cancel();
    resolveOverlay({ uri: 'file:///cache/overlay.png', width: 1080, height: 1920, sizeBytes: 10 });

    await expect(started.promise).rejects.toEqual({ type: 'cancelled' });
    expect(exportVideoMock).not.toHaveBeenCalled();
    expect(cancelNativeMock).toHaveBeenCalledWith('stopped-early');
  });

  it('reaches the running encode when the save is stopped after it starts', async () => {
    let rejectEncode: (e: unknown) => void = () => {};
    const handleCancel = vi.fn(() => rejectEncode({ type: 'cancelled' }));
    exportVideoMock.mockImplementation(() => ({
      promise: new Promise((_resolve, reject) => { rejectEncode = reject; }),
      cancel: handleCancel,
    }));

    const started = startOnDeviceVideoSave(lookDoc([mediaLayer()]), 'page_1', { quality: 'feed', jobId: 'j' });
    // The commit boundary yields to the UI before the encode starts (the
    // split-yield stage seam), so a fixed sleep races the request build —
    // wait until the native session is actually running, then stop it.
    await vi.waitFor(() => { expect(exportVideoMock).toHaveBeenCalled(); });
    started.cancel();

    await expect(started.promise).rejects.toEqual({ type: 'cancelled' });
    expect(handleCancel).toHaveBeenCalled();
  });

  it('names an overlay it could not rasterise instead of returning nothing', async () => {
    jsExportImageMock.mockResolvedValue(null);
    const started = startOnDeviceVideoSave(
      lookDoc([mediaLayer(), textLayer()]), 'page_1', { quality: 'feed', jobId: 'j' },
    );
    await expect(started.promise).rejects.toEqual({ type: 'not_supported', cause: 'overlay_render_failed' });
    expect(exportVideoMock).not.toHaveBeenCalled();
  });
});
