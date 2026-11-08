import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

import { xhrPutFile } from './xhrUploadTransport';

describe('browser blob URI upload transport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves a live blob URL to bytes and sends them through XHR', async () => {
    let sentBody: unknown;
    class FakeXhr {
      upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
      status = 200;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      getResponseHeader() { return 'etag-1'; }
      send(body: unknown) {
        sentBody = body;
        this.onload?.();
      }
      abort() {}
    }

    const pickedBytes = new Blob(['picked image bytes'], { type: 'image/jpeg' });
    const fetchMock = vi.fn(async () => new Response(pickedBytes));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('XMLHttpRequest', FakeXhr);

    await expect(xhrPutFile(
      'https://uploads.example/presigned',
      'blob:https://app.example/4a1d7e',
      'image/jpeg',
    )).resolves.toBe('etag-1');

    expect(fetchMock).toHaveBeenCalledWith('blob:https://app.example/4a1d7e', { signal: undefined });
    expect(sentBody).toBeInstanceOf(Blob);
    expect((sentBody as Blob).size).toBe(pickedBytes.size);
  });
});
