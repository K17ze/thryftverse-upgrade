import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../lib/apiClient';
import { publishedMediaUrl, waitForPublishableMedia, type MediaAssetReceipt } from './mediaUpload';

vi.mock('../lib/apiClient', () => ({ fetchJson: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('../platform/media/nativeUploadTransport', () => ({
  putFile: vi.fn(), isAbortError: (error: Error) => error.name === 'AbortError',
  createAbortError: () => Object.assign(new Error('Aborted'), { name: 'AbortError' }),
}));
const ready = (): MediaAssetReceipt => ({ id: 'asset', status: 'published', mediaKind: 'image',
  publishable: true, canonicalUrl: 'https://cdn.example.com/published.jpg' });
beforeEach(() => { vi.useFakeTimers(); vi.mocked(fetchJson).mockReset(); });
afterEach(() => { vi.useRealTimers(); });

describe('server-confirmed media delivery', () => {
  it.each([
    { status: 'published', publishable: false },
    { status: 'published', publishable: undefined },
    { status: 'published', canonicalUrl: null },
    { status: 'publishable', publishable: false },
    { status: 'publishable', canonicalUrl: 'file:///unchecked.jpg' },
  ] as const)('keeps checking an unconfirmed receipt %j', async changes => {
    vi.mocked(fetchJson).mockResolvedValueOnce({ asset: { ...ready(), ...changes } })
      .mockResolvedValue({ asset: ready() });
    let resolved = false;
    const pending = waitForPublishableMedia('asset').then(asset => { resolved = true; return asset; });
    await vi.advanceTimersByTimeAsync(0);
    expect(resolved).toBe(false); expect(fetchJson).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toEqual(ready());
    expect(vi.mocked(fetchJson).mock.calls.every(([url]) => !url.endsWith('/publish'))).toBe(true);
  });
  it('requires confirmation from the publish response before resolving', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce({ asset: { ...ready(), status: 'publishable' } })
      .mockResolvedValueOnce({ asset: { ...ready(), publishable: false, canonicalUrl: null } })
      .mockResolvedValueOnce({ asset: ready() });
    let resolved = false;
    const pending = waitForPublishableMedia('asset').then(asset => { resolved = true; return asset; });
    await vi.advanceTimersByTimeAsync(0); expect(resolved).toBe(false);
    expect(fetchJson).toHaveBeenNthCalledWith(2, '/media/assets/asset/publish', expect.objectContaining({ method: 'POST' }));
    await vi.advanceTimersByTimeAsync(1500); await expect(pending).resolves.toEqual(ready());
  });
  it('does not resolve a rejection that arrives during publication', async () => {
    vi.mocked(fetchJson).mockResolvedValueOnce({ asset: { ...ready(), status: 'publishable' } })
      .mockResolvedValueOnce({ asset: { ...ready(), status: 'quarantined', publishable: false, failureReason: 'Choose another file' } });
    await expect(waitForPublishableMedia('asset')).rejects.toMatchObject({
      name: 'MediaProcessingError', status: 'quarantined', message: 'Choose another file',
    });
  });
  it('aborts pending readiness without leaving a polling timer', async () => {
    vi.mocked(fetchJson).mockResolvedValue({ asset: { ...ready(), publishable: false } });
    const controller = new AbortController();
    const pending = waitForPublishableMedia('asset', controller.signal);
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0); controller.abort(); await rejection;
    expect(vi.getTimerCount()).toBe(0); expect(fetchJson).toHaveBeenCalledOnce();
  });
  it('times out with a retained-draft recovery message, never a source URL', async () => {
    vi.mocked(fetchJson).mockResolvedValue({ asset: { ...ready(), publishable: false } });
    const rejection = expect(waitForPublishableMedia('asset')).rejects.toThrow('Keep this draft');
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
