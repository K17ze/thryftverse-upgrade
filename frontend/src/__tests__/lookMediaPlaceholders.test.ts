/**
 * Wave-3 placeholder seam: look media → carousel pages.
 *
 * `buildLookMediaPages` must project blurhash / lqip / focalPoint from the
 * look contract onto every page so the hero carousel renders through the
 * same placeholder pipeline as feed tiles (blurhash → LQIP → focal crop)
 * instead of a bare full-size URI.
 */
import { describe, it, expect } from 'vitest';
import { buildLookMediaPages } from '../hooks/lookdetail/useLookMedia';
import type { LookApiItem } from '../services/looksApi';

function makeLook(overrides: Partial<LookApiItem> = {}): LookApiItem {
  return {
    id: 'look-1',
    creatorId: 'creator-1',
    creator: { id: 'creator-1', username: 'maker', avatar: null },
    title: 'Look',
    caption: '',
    mediaUrl: 'https://cdn.example.com/looks/a.jpg',
    blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.',
    lqip: 'data:image/jpeg;base64,AAAA',
    focalPoint: { x: 0.4, y: 0.3 },
    mediaType: 'image',
    visibility: 'public',
    status: 'published',
    createdAt: '2026-01-01T00:00:00Z',
    tags: [],
    likeCount: 0,
    commentCount: 0,
    saveCount: 0,
    likedByViewer: false,
    savedByViewer: false,
    ...overrides,
  };
}

describe('buildLookMediaPages', () => {
  it('projects the cover placeholder seam onto the primary page', () => {
    const pages = buildLookMediaPages(makeLook());
    expect(pages).toHaveLength(1);
    expect(pages[0].uri).toBe('https://cdn.example.com/looks/a.jpg');
    expect(pages[0].blurhash).toBe('LGF5]+Yk^6#M@-5c,1J5@[or[Q6.');
    expect(pages[0].lqip).toBe('data:image/jpeg;base64,AAAA');
    expect(pages[0].focalPoint).toEqual({ x: 0.4, y: 0.3 });
    expect(pages[0].isVideo).toBe(false);
  });

  it('carries per-slide placeholder fields instead of borrowing slide 0', () => {
    const pages = buildLookMediaPages(makeLook({
      mediaUrls: [
        {
          url: 'https://cdn.example.com/looks/b.jpg',
          mediaType: 'image',
          blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
          lqip: 'data:image/jpeg;base64,BBBB',
          focalPoint: { x: 0.5, y: 0.1 },
        },
        {
          url: 'https://cdn.example.com/looks/c.mp4',
          mediaType: 'video',
          posterUrl: 'https://cdn.example.com/looks/c-poster.jpg',
          downloadUrl: 'https://cdn.example.com/looks/c-download.mp4',
          blurhash: null,
          lqip: 'data:image/jpeg;base64,CCCC',
          focalPoint: null,
        },
      ],
    }));
    expect(pages).toHaveLength(3);
    expect(pages[1].blurhash).toBe('LEHV6nWB2yk8pyo0adR*.7kCMdnj');
    expect(pages[1].lqip).toBe('data:image/jpeg;base64,BBBB');
    expect(pages[1].focalPoint).toEqual({ x: 0.5, y: 0.1 });
    // Video slide keeps its progressive file + poster, placeholder falls
    // back to LQIP when no blurhash exists.
    expect(pages[2].isVideo).toBe(true);
    expect(pages[2].posterUri).toBe('https://cdn.example.com/looks/c-poster.jpg');
    expect(pages[2].downloadUrl).toBe('https://cdn.example.com/looks/c-download.mp4');
    expect(pages[2].blurhash).toBeNull();
    expect(pages[2].lqip).toBe('data:image/jpeg;base64,CCCC');
  });

  it('fails closed — absent placeholder fields project as null, never fabricated', () => {
    const pages = buildLookMediaPages(makeLook({
      blurhash: undefined,
      lqip: undefined,
      focalPoint: undefined,
    }));
    expect(pages[0].blurhash).toBeNull();
    expect(pages[0].lqip).toBeNull();
    expect(pages[0].focalPoint).toBeNull();
  });

  it('detects video by mediaType and by URL signature', () => {
    expect(buildLookMediaPages(makeLook({ mediaType: 'video', mediaUrl: 'https://cdn.example.com/v/x.m3u8', posterUrl: 'https://cdn.example.com/v/x.jpg' }))[0]).toMatchObject({ isVideo: true, posterUri: 'https://cdn.example.com/v/x.jpg' });
    expect(buildLookMediaPages(makeLook({ mediaType: 'image', mediaUrl: 'https://cdn.example.com/v/x.mov' }))[0].isVideo).toBe(true);
    expect(buildLookMediaPages(makeLook({ mediaType: 'image' }))[0].isVideo).toBe(false);
  });
});
