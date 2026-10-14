/**
 * The hero media model.
 *
 * Two things are decided here and both matter beyond rendering: what a
 * published Look becomes in the app (every slide keeps the file the backend
 * published for it), and which media the person is looking at (the save
 * affordance is planned for that, not for slide 0). A model that drops a
 * per-slide download URL can only ever offer the first video, which is what
 * this file exists to prevent.
 */
import { describe, it, expect } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { useLookMedia } from './useLookMedia';
import type { LookApiItem } from '../../services/looksApi';

const PRIMARY_PLAYLIST = 'https://cdn.example.com/renders/look-1/index.m3u8';
const PRIMARY_FILE = 'https://cdn.example.com/renders/look-1/progressive.mp4';
const PRIMARY_POSTER = 'https://cdn.example.com/renders/look-1/cover.jpg';
const SLIDE_PLAYLIST = 'https://cdn.example.com/renders/look-1/slide-2/index.m3u8';
const SLIDE_FILE = 'https://cdn.example.com/renders/look-1/slide-2/progressive.mp4';
const SLIDE_STILL = 'https://cdn.example.com/uploads/look-1/slide-3.jpg';

function look(overrides: Partial<LookApiItem> = {}): LookApiItem {
  return {
    id: 'look-1', creatorId: 'user-1',
    creator: { id: 'user-1', username: null, avatar: null },
    title: 'Weekend layers', caption: '',
    mediaUrl: PRIMARY_PLAYLIST, mediaType: 'video',
    posterUrl: PRIMARY_POSTER, downloadUrl: PRIMARY_FILE,
    mediaUrls: [
      { url: SLIDE_PLAYLIST, mediaType: 'video', posterUrl: null, downloadUrl: SLIDE_FILE },
      { url: SLIDE_STILL, mediaType: 'image' },
    ],
    visibility: 'public', status: 'published',
    createdAt: '2026-10-14T00:00:00.000Z',
    tags: [], likeCount: 0, commentCount: 0, saveCount: 0,
    likedByViewer: false, savedByViewer: false,
    ...overrides,
  } as LookApiItem;
}

const COMPOSITION_DOCUMENT = {
  id: 'doc_1', type: 'look', version: 1,
  canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
  pages: [{ id: 'page_1', layers: [] }],
  metadata: {}, updatedAt: '2026-10-14T00:00:00.000Z',
};

function renderMedia(value: LookApiItem | null) {
  const result = { current: undefined as unknown as ReturnType<typeof useLookMedia> };
  function TestComponent() {
    result.current = useLookMedia(value, 400);
    return null;
  }
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(React.createElement(TestComponent)); });
  const move = (index: number) => act(() => { result.current.setActiveMediaIndex(index); });
  return { result, move, unmount: () => act(() => { renderer.unmount(); }) };
}

describe('the media a published Look becomes', () => {
  it('keeps, for every slide, the file the backend published for that slide', () => {
    const { result } = renderMedia(look());
    const pages = result.current.mediaPages;
    expect(pages.map((p) => p.id)).toEqual(['media-0', 'media-1', 'media-2']);
    expect(pages[0].uri).toBe(PRIMARY_PLAYLIST);
    expect(pages[0].isVideo).toBe(true);
    expect(pages[0].posterUri).toBe(PRIMARY_POSTER);
    expect(pages[0].downloadUrl).toBe(PRIMARY_FILE);
    // This is the whole point: the second slide is its own published video,
    // with its own progressive object, and the model must not lose it.
    expect(pages[1].uri).toBe(SLIDE_PLAYLIST);
    expect(pages[1].isVideo).toBe(true);
    expect(pages[1].downloadUrl).toBe(SLIDE_FILE);
  });

  it('keeps no video file for a still, because there is no video to keep', () => {
    const { result } = renderMedia(look());
    const still = result.current.mediaPages[2];
    expect(still.isVideo).toBe(false);
    expect(still.downloadUrl).toBeNull();
  });

  it('degrades to one page when the Look has no carousel slides', () => {
    const { result } = renderMedia(look({ mediaUrls: undefined }));
    expect(result.current.mediaPages).toHaveLength(1);
    expect(result.current.mediaPages[0].downloadUrl).toBe(PRIMARY_FILE);
  });

  it('says nothing about media when there is no Look', () => {
    const { result } = renderMedia(null);
    expect(result.current.mediaPages).toEqual([]);
    expect(result.current.activeMediaSource).toBeNull();
  });
});

describe('the media on screen', () => {
  it('starts at the first page', () => {
    const { result } = renderMedia(look());
    expect(result.current.activeMediaIndex).toBe(0);
    expect(result.current.activeMediaSource).toEqual({
      mediaType: 'video',
      mediaUrl: PRIMARY_PLAYLIST,
      downloadUrl: PRIMARY_FILE,
    });
  });

  it('follows the page the person is looking at', () => {
    const { result, move } = renderMedia(look());
    move(1);
    expect(result.current.activeMediaIndex).toBe(1);
    expect(result.current.activeMediaSource).toEqual({
      mediaType: 'video',
      mediaUrl: SLIDE_PLAYLIST,
      downloadUrl: SLIDE_FILE,
    });
    move(2);
    // A still on screen is not a video the app can offer to keep.
    expect(result.current.activeMediaSource).toEqual({
      mediaType: 'image',
      mediaUrl: SLIDE_STILL,
      downloadUrl: null,
    });
  });

  it('clamps an index that is not a page to one that is', () => {
    const { result, move } = renderMedia(look());
    move(99);
    expect(result.current.activeMediaIndex).toBe(2);
    expect(result.current.activeMediaSource?.mediaUrl).toBe(SLIDE_STILL);
    move(-4);
    expect(result.current.activeMediaIndex).toBe(0);
  });
});

describe('a composition Look answers nothing about a slide', () => {
  it('leaves the media decision to the Look, because the hero is the canvas', () => {
    const { result } = renderMedia(look({ compositionDocument: COMPOSITION_DOCUMENT }));
    expect(result.current.compositionDocument).not.toBeNull();
    expect(result.current.activeMediaSource).toBeNull();
  });

  it('treats an unusable composition document as no composition at all', () => {
    const { result } = renderMedia(look({ compositionDocument: { type: 'poster', pages: [] } }));
    expect(result.current.compositionDocument).toBeNull();
    expect(result.current.activeMediaSource?.mediaUrl).toBe(PRIMARY_PLAYLIST);
  });
});
