import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ read: vi.fn(), remote: vi.fn() }));
vi.mock('../config.js', () => ({ config: { s3CdnBaseUrl: 'http://127.0.0.1:59000/media', s3Bucket: 'creator' } }));
vi.mock('./s3.js', () => ({ getObjectBounded: mocks.read }));
vi.mock('./safeRemoteMediaFetch.js', () => ({ fetchPinnedRemoteMedia: mocks.remote }));
import { fetchReceiptMediaSource, receiptStorageKey } from './receiptMediaSource.js';

describe('receipt-authorized storage transport', () => {
  beforeEach(() => vi.resetAllMocks());
  it('reads an exact finalized configured-storage URL using the bounded SDK path', async () => {
    const url = 'http://127.0.0.1:59000/media/creator/user/clip.mp4';
    mocks.read.mockResolvedValue(Buffer.from('video'));
    expect(await fetchReceiptMediaSource(url, new Set([url]), 1024, 1000)).toEqual(Buffer.from('video'));
    expect(mocks.read).toHaveBeenCalledWith('user/clip.mp4', 1024, expect.any(AbortSignal));
    expect(mocks.remote).not.toHaveBeenCalled();
  });
  it('rejects missing receipts before either network transport can run', async () => {
    await expect(fetchReceiptMediaSource('http://127.0.0.1:59000/media/creator/private', new Set(), 1024, 1000)).rejects.toThrow('receipt');
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.remote).not.toHaveBeenCalled();
  });
  it.each([
    'http://127.0.0.1:59001/media/creator/clip',
    'http://127.0.0.1:59000/media/creator-other/clip',
    'http://127.0.0.1:59000/media/other/clip',
    'http://127.0.0.1:59000.evil.example/media/creator/clip',
    'http://user:pass@127.0.0.1:59000/media/creator/clip',
    'http://127.0.0.1:59000/media/creator/clip?redirect=elsewhere',
    'http://127.0.0.1:59000/media/creator/%2fprivate',
    'http://127.0.0.1:59000/media/creator/%2e%2e/private',
    'http://127.0.0.1:59000/media/creator/a%5cb',
  ])('does not treat a lookalike or unsafe key as configured storage: %s', (url) => {
    expect(receiptStorageKey(url)).toBeNull();
  });
  it('keeps non-storage receipt URLs on the pinned SSRF-safe transport', async () => {
    const url = 'https://external.example/clip.mp4';
    mocks.remote.mockResolvedValue({ ok: true, buffer: Buffer.from('remote') });
    expect(await fetchReceiptMediaSource(url, new Set([url]), 100, 200)).toEqual(Buffer.from('remote'));
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.remote).toHaveBeenCalledWith({ url, maxBytes: 100, timeoutMs: 200 });
  });
});
