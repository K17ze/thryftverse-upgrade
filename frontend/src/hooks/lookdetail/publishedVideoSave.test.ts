/**
 * The offer before the action: which published Looks can be brought onto this
 * device, and why the rest cannot. The row a person sees is decided here, and
 * so is the save itself — one set of rules, no dead button.
 */
import { describe, expect, it, vi } from 'vitest';
import type { LookApiItem } from '../../services/looksApi';
import { planPublishedVideoSave } from './publishedVideoSave';

// The plan shares one rule with `services/publishedMediaSave`, which is written
// against the device. Nothing here uses it — the mocks keep native modules out
// of a test of a decision.
vi.mock('expo-file-system/legacy', () => ({}));
vi.mock('expo-media-library/legacy', () => ({}));

const PLAYLIST = 'https://cdn.example.com/renders/look-1/index.m3u8';
const PROGRESSIVE = 'https://cdn.example.com/renders/look-1/progressive.mp4';

function look(overrides: Partial<LookApiItem> = {}): LookApiItem {
  return {
    id: 'look-1',
    creatorId: 'user-1',
    creator: { id: 'user-1', username: null, avatar: null },
    title: '',
    caption: '',
    mediaUrl: 'https://cdn.example.com/renders/look-1/image.jpg',
    mediaType: 'image',
    visibility: 'public',
    status: 'published',
    createdAt: '2026-10-14T00:00:00.000Z',
    tags: [],
    likeCount: 0,
    commentCount: 0,
    saveCount: 0,
    likedByViewer: false,
    savedByViewer: false,
    ...overrides,
  } as LookApiItem;
}

const videoLook = (overrides: Partial<LookApiItem> = {}) =>
  look({ mediaType: 'video', mediaUrl: PLAYLIST, ...overrides });

describe('planPublishedVideoSave', () => {
  it('offers the progressive file the backend published for downloads', () => {
    const plan = planPublishedVideoSave(videoLook({ downloadUrl: PROGRESSIVE }), true);
    // The rendition to play is a ladder; the rendition to keep is the file.
    // The file wins, even though mediaUrl is the one on the row.
    expect(plan).toEqual({ ok: true, uri: PROGRESSIVE });
  });

  it('falls back to a progressive mediaUrl when no separate download was published', () => {
    const plan = planPublishedVideoSave(
      look({ mediaType: 'video', mediaUrl: 'https://cdn.example.com/uploads/original.mp4' }),
      true,
    );
    expect(plan).toEqual({ ok: true, uri: 'https://cdn.example.com/uploads/original.mp4' });
  });

  it('refuses a rendered look that has only an adaptive playlist', () => {
    // A row published before download_media_url existed: playable, not keepable.
    const plan = planPublishedVideoSave(videoLook(), true);
    expect(plan).toEqual({ ok: false, cause: 'playlist_only' });
  });
  it('refuses a Look whose primary media is not a video', () => {
    expect(planPublishedVideoSave(look(), true)).toEqual({ ok: false, cause: 'not_video' });
    // mediaType is optional on the payload and defaults to image.
    expect(planPublishedVideoSave(look({ mediaType: undefined }), true))
      .toEqual({ ok: false, cause: 'not_video' });
  });

  it('refuses another creator’s video: the answers there are Save and Repost', () => {
    expect(planPublishedVideoSave(videoLook({ downloadUrl: PROGRESSIVE }), false))
      .toEqual({ ok: false, cause: 'not_owner' });
  });

  it('refuses a look with nothing to save', () => {
    expect(planPublishedVideoSave(null, true)).toEqual({ ok: false, cause: 'no_media' });
    expect(planPublishedVideoSave(look({ mediaType: 'video', mediaUrl: '', downloadUrl: '' }), true))
      .toEqual({ ok: false, cause: 'no_media' });
  });

  it('ignores a blank download field rather than treating it as a file', () => {
    const plan = planPublishedVideoSave(
      look({ mediaType: 'video', mediaUrl: 'https://cdn.example.com/uploads/original.mp4', downloadUrl: '   ' }),
      true,
    );
    expect(plan).toEqual({ ok: true, uri: 'https://cdn.example.com/uploads/original.mp4' });
  });

  it('trims the uri it hands to the download', () => {
    const plan = planPublishedVideoSave(
      look({ mediaType: 'video', mediaUrl: '', downloadUrl: `  ${PROGRESSIVE}  ` }),
      true,
    );
    expect(plan).toEqual({ ok: true, uri: PROGRESSIVE });
  });
});
