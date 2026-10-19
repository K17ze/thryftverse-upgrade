import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../lib/apiClient';
import {
  publishedMediaUrl,
  waitForPublishableMedia,
  type MediaAssetReceipt,
  type MediaAssetStatusPoll,
} from './mediaUpload';

vi.mock('../lib/apiClient', () => ({ fetchJson: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('../platform/media/nativeUploadTransport', () => ({
  putFile: vi.fn(), isAbortError: (error: Error) => error.name === 'AbortError',
  createAbortError: () => Object.assign(new Error('Aborted'), { name: 'AbortError' }),
}));

const ready = (): MediaAssetReceipt => ({
  id: 'asset',
  status: 'published',
  mediaKind: 'image',
  publishable: true,
  canonicalUrl: 'https://cdn.example.com/published.jpg',
});

/** Lean status-poll payload — GET /media/assets/:id/status. */
const statusPoll = (
  changes: Partial<MediaAssetStatusPoll> = {},
): { asset: MediaAssetStatusPoll } => ({
  asset: {
    id: 'asset',
    status: 'processing',
    mediaStatus: 'progressing',
    stage: 'processing',
    terminal: false,
    retryable: false,
    publishable: false,
    processingRequired: true,
    failure: null,
    failureCode: null,
    updatedAt: '2026-10-15T00:00:00Z',
    ...changes,
  },
});

const STATUS_URL = '/media/assets/asset/status';

beforeEach(() => { vi.useFakeTimers(); vi.mocked(fetchJson).mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('server-confirmed media delivery (MediaStatus poll)', () => {
  it.each([
    { mediaStatus: 'awaiting', status: 'upload_authorised', stage: 'upload' },
    { mediaStatus: 'progressing', status: 'scan_pending' },
    { mediaStatus: 'progressing', status: 'moderation_pending', stage: 'moderation' },
  ] as const)('keeps polling a non-terminal receipt %j', async changes => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce(statusPoll(changes))
      .mockResolvedValueOnce(statusPoll({
        status: 'published', mediaStatus: 'completed', stage: 'delivery',
        terminal: true, publishable: true, processingRequired: false,
      }))
      .mockResolvedValueOnce({ asset: ready() });
    let resolved = false;
    const pending = waitForPublishableMedia('asset').then(asset => { resolved = true; return asset; });
    await vi.advanceTimersByTimeAsync(0);
    expect(resolved).toBe(false);
    expect(fetchJson).toHaveBeenCalledOnce();
    expect(vi.mocked(fetchJson).mock.calls[0][0]).toBe(STATUS_URL);
    await vi.advanceTimersByTimeAsync(1500);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toEqual(ready());
  });

  it('publishes a publishable asset and confirms via the publish response', async () => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce(statusPoll({
        status: 'publishable', mediaStatus: 'completed', stage: 'delivery',
        terminal: true, publishable: true,
      }))
      .mockResolvedValueOnce({ asset: ready() });
    const pending = waitForPublishableMedia('asset');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchJson).toHaveBeenNthCalledWith(2, '/media/assets/asset/publish', expect.objectContaining({ method: 'POST' }));
    await expect(pending).resolves.toEqual(ready());
  });

  it('does not resolve a publish response that lacks a confirmed delivery URL', async () => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce(statusPoll({
        status: 'publishable', mediaStatus: 'completed', publishable: true, terminal: true,
      }))
      .mockResolvedValueOnce({ asset: { ...ready(), status: 'publishable', publishable: false, canonicalUrl: null } })
      .mockResolvedValueOnce(statusPoll({
        status: 'published', mediaStatus: 'completed', terminal: true, publishable: true,
      }))
      .mockResolvedValueOnce({ asset: ready() });
    const pending = waitForPublishableMedia('asset');
    await vi.advanceTimersByTimeAsync(1500);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toEqual(ready());
  });

  it('does not resolve a rejection that arrives during publication', async () => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce(statusPoll({
        status: 'publishable', mediaStatus: 'completed', publishable: true, terminal: true,
      }))
      .mockResolvedValueOnce({ asset: { ...ready(), status: 'quarantined', publishable: false, failureReason: 'Choose another file' } });
    await expect(waitForPublishableMedia('asset')).rejects.toMatchObject({
      name: 'MediaProcessingError', status: 'quarantined', message: 'Choose another file',
    });
  });

  it('surfaces a terminal error with the server-typed failure, never a guess', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce(statusPoll({
      status: 'quarantined', mediaStatus: 'error', stage: 'failed',
      terminal: true, retryable: false, processingRequired: false,
      failure: { code: 'scan_infected', message: 'Malware scan rejected the uploaded object' },
      failureCode: 'scan_infected',
    }));
    await expect(waitForPublishableMedia('asset')).rejects.toMatchObject({
      name: 'MediaProcessingError',
      status: 'quarantined',
      message: 'Malware scan rejected the uploaded object',
    });
  });

  it('fails fast on an error the pipeline will not retry', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce(statusPoll({
      status: 'processing_failed', mediaStatus: 'error', stage: 'failed',
      terminal: false, retryable: false,
      failure: { code: 'transcode_out_of_memory', message: 'transcoder OOM' },
      failureCode: 'transcode_out_of_memory',
    }));
    await expect(waitForPublishableMedia('asset')).rejects.toMatchObject({
      name: 'MediaProcessingError', status: 'processing_failed', message: 'transcoder OOM',
    });
    // One poll, immediate verdict — no burn of the retry window.
    expect(fetchJson).toHaveBeenCalledOnce();
  });

  it('keeps polling a retryable processing failure the pipeline may recover', async () => {
    vi.mocked(fetchJson)
      .mockResolvedValueOnce(statusPoll({
        status: 'processing_failed', mediaStatus: 'error', stage: 'failed',
        terminal: false, retryable: true,
        failure: { code: 'transcode_throttled', message: 'transcoder throttled' },
        failureCode: 'transcode_throttled',
      }))
      .mockResolvedValueOnce(statusPoll({
        status: 'published', mediaStatus: 'completed', stage: 'delivery',
        terminal: true, publishable: true,
      }))
      .mockResolvedValueOnce({ asset: ready() });
    const pending = waitForPublishableMedia('asset');
    await vi.advanceTimersByTimeAsync(1500);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toEqual(ready());
  });

  it('aborts pending readiness without leaving a polling timer', async () => {
    vi.mocked(fetchJson).mockResolvedValue(statusPoll());
    const controller = new AbortController();
    const pending = waitForPublishableMedia('asset', controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0); controller.abort(); await rejection;
    expect(vi.getTimerCount()).toBe(0); expect(fetchJson).toHaveBeenCalledOnce();
  });

  it('times out with a typed PollFailure, never a source URL', async () => {
    vi.mocked(fetchJson).mockResolvedValue(statusPoll());
    const rejection = expect(waitForPublishableMedia('asset')).rejects.toMatchObject({
      name: 'MediaPollTimeoutError',
      message: expect.stringContaining('Keep this draft'),
    });
    await vi.advanceTimersByTimeAsync(90_000); await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { status: 'publishable' }, { publishable: false }, { canonicalUrl: null },
    { canonicalUrl: 'file:///local.jpg' }, { canonicalUrl: '   ' },
  ] as const)('refuses unchecked delivery at the upload-completion boundary %j', changes => {
    expect(() => publishedMediaUrl({ ...ready(), ...changes })).toThrow('not confirmed');
  });
  it('returns the confirmed canonical URL', () => {
    expect(publishedMediaUrl(ready())).toBe(ready().canonicalUrl);
  });
});
