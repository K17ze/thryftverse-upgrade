import { describe, expect, it, vi } from 'vitest';
import type { MediaStageItem } from '../contracts/mediaStage';

const { preload } = vi.hoisted(() => ({ preload: vi.fn(async (_urls: string[], _options: unknown) => undefined) }));
vi.mock('../utils/imagePreloader', () => ({ preloadCriticalImages: preload }));

import { preloadMediaStageWindow, mediaStagePrefetchUris } from '../components/media/mediaStagePrefetch';

const items: MediaStageItem[] = [
  { uri: 'cover.jpg', kind: 'image' },
  {
    uri: 'label-original.jpg', kind: 'image', derivatives: [
      { variant: 'jpeg_1080', url: 'label-1080.jpg', width: 1080, height: 1350, format: 'jpeg', contentType: 'image/jpeg' },
    ],
  },
  { uri: 'opaque-video', kind: 'video', posterUri: 'https://res.cloudinary.com/shop/image/upload/poster.jpg' },
  { uri: 'clip.mp4', kind: 'video' },
  { uri: 'back.jpg', kind: 'image' },
];

describe('media stage delivery warming', () => {
  it('warms only the next two usable frames and resolves derivatives/posters without video bytes', () => {
    const uris = mediaStagePrefetchUris(items, 0, 360, 80);
    expect(uris).toContain('label-1080.jpg');
    expect(uris.some((uri) => uri.includes('/upload/w_') && uri.endsWith('/poster.jpg'))).toBe(true);
    expect(uris).toHaveLength(2);
    expect(uris.some((uri) => /opaque-video|clip\.mp4|back\.jpg/.test(uri))).toBe(false);
  });

  it('uses the network-aware bounded disk preloader at low priority', () => {
    preload.mockClear();
    preloadMediaStageWindow(items, 0, 360, 80);
    expect(preload).toHaveBeenCalledWith(expect.arrayContaining(['label-1080.jpg']), {
      priority: 'low', maxConcurrent: 2, cachePolicy: 'disk',
    });
    expect(preload.mock.calls[0][0]).toHaveLength(2);
  });
});
