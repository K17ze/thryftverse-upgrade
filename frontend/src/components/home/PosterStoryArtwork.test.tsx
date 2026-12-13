import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
// Real i18n — the artwork reads 'home.poster.*' fallback copy.
import '../../i18n/i18n';
import { PosterStoryArtwork } from './PosterStoryArtwork';
import { CreatorCanvas } from '../../creator/canvas/CreatorCanvas';
import { CachedImage } from '../CachedImage';
import { createEmptyDocument } from '../../creator/core/projectStore/composition';
import { LIGHT_COLORS } from '../../constants/colors';
import type { PosterStory } from '../../services/postersApi';

vi.mock('../../creator/canvas/CreatorCanvas', () => ({ CreatorCanvas: () => null }));
vi.mock('../CachedImage', () => ({ CachedImage: (props: { uri: string }) => null }));
vi.mock('../compat/Video', () => ({
  Video: () => null,
  ResizeMode: { COVER: 'cover' },
}));
vi.mock('../../theme/ThemeContext', async (importOriginal) => {
  const { LIGHT_COLORS } = await import('../../constants/colors');
  return {
    ...(await importOriginal<object>()),
    useAppTheme: () => ({ colors: LIGHT_COLORS }),
  };
});

let tree: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });

function frame(overrides: Partial<PosterStory['frames'][number]> = {}): PosterStory['frames'][number] {
  return {
    id: 'frame_0',
    mediaUrl: 'https://cdn.example/frame0.jpg',
    posterUrl: null,
    caption: '',
    mediaType: 'image',
    sortOrder: 0,
    durationMs: 5000,
    backgroundColor: null,
    textOverlay: null,
    stickers: [],
    viewCount: 0,
    reactions: {},
    viewerReaction: null,
    seenByViewer: false,
    ...overrides,
  } as PosterStory['frames'][number];
}

function story(overrides: Partial<PosterStory> = {}): PosterStory {
  return {
    id: 'story_1',
    creatorId: 'creator_1',
    creator: { id: 'creator_1', username: 'creator', avatar: null },
    audience: 'public',
    allowReplies: true,
    allowReactions: true,
    status: 'active',
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    createdAt: new Date().toISOString(),
    frames: [frame(), frame({ id: 'frame_1', mediaUrl: 'https://cdn.example/frame1.jpg' })],
    seenByViewer: false,
    viewedFrameCount: 0,
    totalFrameCount: 2,
    ...overrides,
  };
}

function renderStory(s: PosterStory) {
  act(() => { tree = TestRenderer.create(<PosterStoryArtwork story={s} />); });
}

describe('PosterStoryArtwork cover resolution', () => {
  it('leads with the server-resolved cover frame, not the first frame', () => {
    const s = story({ coverFrameId: 'frame_1' });
    renderStory(s);
    const image = tree.root.findAllByType(CachedImage);
    expect(image[0].props.uri).toBe('https://cdn.example/frame1.jpg');
  });

  it('falls back to the lead frame when no cover is resolved', () => {
    renderStory(story());
    const image = tree.root.findAllByType(CachedImage);
    expect(image[0].props.uri).toBe('https://cdn.example/frame0.jpg');
  });

  it('falls back to the lead frame when the cover id matches no frame', () => {
    const s = story({ coverFrameId: 'frame_missing' });
    renderStory(s);
    const image = tree.root.findAllByType(CachedImage);
    expect(image[0].props.uri).toBe('https://cdn.example/frame0.jpg');
  });

  it('renders the chosen cover page through the WYSIWYG composition path', () => {
    const doc = createEmptyDocument('poster');
    doc.pages = [
      { id: 'page_first', layers: [] },
      { id: 'page_cover', layers: [] },
    ];
    doc.metadata.coverPageIndex = 1;
    const s = story({ compositionDocument: doc });
    renderStory(s);
    const canvas = tree.root.findByType(CreatorCanvas);
    expect(canvas.props.page.id).toBe('page_cover');
  });

  it('renders the first page when the composition carries no cover', () => {
    const doc = createEmptyDocument('poster');
    doc.pages = [
      { id: 'page_first', layers: [] },
      { id: 'page_second', layers: [] },
    ];
    const s = story({ compositionDocument: doc });
    renderStory(s);
    const canvas = tree.root.findByType(CreatorCanvas);
    expect(canvas.props.page.id).toBe('page_first');
  });
});