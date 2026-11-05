/**
 * Posters-department fixtures — the signed-in member's poster story archive,
 * shoppable frame tags, and saved highlights. Shapes mirror the mobile
 * contracts in frontend/src/services/postersApi.ts:
 *  - PosterArchiveStory  → PosterStory (id, creatorId, frames, status,
 *    expiresAt, createdAt, uniqueViewerCount)
 *  - PosterTag           → POST /poster-stories/:id/tags rows (x/y are
 *    normalized 0–1 frame coordinates)
 *  - PosterHighlight     → PosterHighlight (title, cover, ordered frames)
 *
 * The archive is the member's own story history — stories the viewer
 * published under the demo identity ('me'). Timestamps are relative to
 * session start so "xh left" stays honest whenever the demo runs.
 */

const img = (id: string, w = 1200) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();

// ============================================================================
// POSTER STORY ARCHIVE — the member's own 24h stories, active + expired
// ============================================================================

// ── Interactive frame stickers — mirrors postersApi.ts PosterSticker.
// x/y are normalized 0–1 frame coordinates (same contract as tags).
export type PosterStickerType =
  | 'text'
  | 'mention'
  | 'listing'
  | 'look'
  | 'style_vote'
  | 'poll'
  | 'quiz'
  | 'question'
  | 'countdown'
  | 'emojiSlider';

export interface PosterStickerPayload {
  text?: string;
  username?: string;
  userId?: string;
  listingId?: string;
  snapshotTitle?: string;
  snapshotImageUrl?: string;
  snapshotPriceGbp?: number;
  lookId?: string;
  snapshotCaption?: string;
  question?: string;
  options?: { id: string; label: string }[];
  correctOptionId?: string;
  targetDate?: string;
  endLabel?: string;
  emoji?: string;
}

export interface PosterSticker {
  id: string;
  type: PosterStickerType;
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  payload: PosterStickerPayload;
  /** Frame the sticker is pinned to (0-based); absent = first frame.
   *  Only used by the keyed fixture map below — wire/archive frames
   *  carry their stickers inline. */
  frameIndex?: number;
}

export interface PosterArchiveFrame {
  id: string;
  mediaUrl: string;
  /** Real server media identity for published credential lookup; absent in fixtures/legacy rows. */
  mediaAssetId?: string | null;
  caption?: string;
  /** 'image' | 'video' | 'text' — absent means "detect from the URL"
   *  (fixture rows predate the field). */
  mediaType?: string;
  /** Raw media URL for <video> playback — mediaUrl may be a poster still. */
  playbackUrl?: string;
  /** Progressive MP4 fallback for downloads when mediaUrl is adaptive. */
  downloadUrl?: string | null;
  durationMs?: number;
  backgroundColor?: string | null;
  stickers?: PosterSticker[];
  viewerReaction?: string | null;
}

export interface PosterArchiveStory {
  id: string;
  creatorId: string;
  status: 'active' | 'archived';
  frames: PosterArchiveFrame[];
  createdAt: string;
  expiresAt: string;
  /** uniqueViewerCount — surfaced as "views" on archive cards. */
  viewCount: number;
  /** The authored CreatorDocument JSON the publish pipeline stored on
   *  the story — validated through safeValidateDocument by the viewer;
   *  when valid it renders composed pages in place of raw frame media. */
  compositionDocument?: unknown;
}

export const POSTER_ARCHIVE: PosterArchiveStory[] = [
  {
    id: 'story-active-1',
    creatorId: 'me',
    status: 'active',
    createdAt: hoursAgo(11),
    expiresAt: hoursFromNow(13),
    viewCount: 214,
    frames: [
      { id: 'sa1-f1', mediaUrl: img('photo-1490481651871-ab68de25d43d'), caption: 'Rail refreshed — three vintage dresses up now' },
      { id: 'sa1-f2', mediaUrl: img('photo-1509631179647-0177331693ae'), caption: 'All under £90, shipping tomorrow' },
    ],
    // Authored WYSIWYG story — the same CreatorDocument shape the
    // publish pipeline stores. Two pages keyed 1:1 to the frames;
    // the media layers carry the frame URLs verbatim so the viewer
    // renders live overlays (no baked-artifact substitution), exactly
    // the path a freshly-authored story takes on native.
    compositionDocument: {
      id: 'doc-story-active-1',
      type: 'poster',
      version: 1,
      canvas: {
        aspectRatio: 9 / 16,
        background: { type: 'color', value: '#1a1a1a' },
      },
      pages: [
        {
          id: 'sa1-page-1',
          layers: [
            {
              id: 'sa1-p1-media',
              type: 'media',
              x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0,
              payload: { mediaUri: img('photo-1490481651871-ab68de25d43d'), mediaType: 'image', contentFit: 'cover' },
            },
            {
              id: 'sa1-p1-caption',
              type: 'text',
              x: 0.5, y: 0.86, width: 0.88, height: 0.12, scale: 1, rotation: 0, zIndex: 1,
              payload: {
                text: 'Rail refreshed — three vintage dresses up now',
                textStyle: 'headline',
                alignment: 'left',
                background: {
                  color: { space: 'srgb', r: 0, g: 0, b: 0, a: 0.55 },
                  radius: 8,
                  paddingX: 10,
                  paddingY: 6,
                  style: 'block',
                },
              },
            },
            {
              id: 'sa1-p1-product',
              type: 'product',
              x: 0.5, y: 0.6, width: 0.58, height: 0.07, scale: 1, rotation: 0, zIndex: 2,
              payload: {
                listingId: 'l9',
                snapshotTitle: 'Oversized wool coat',
                snapshotPriceGbp: 120,
                availability: 'active',
              },
            },
          ],
        },
        {
          id: 'sa1-page-2',
          layers: [
            {
              id: 'sa1-p2-media',
              type: 'media',
              x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0,
              payload: { mediaUri: img('photo-1509631179647-0177331693ae'), mediaType: 'image', contentFit: 'cover' },
            },
            {
              id: 'sa1-p2-caption',
              type: 'text',
              x: 0.5, y: 0.9, width: 0.9, height: 0.09, scale: 1, rotation: 0, zIndex: 1,
              payload: {
                text: 'All under £90, shipping tomorrow',
                textStyle: 'clean',
                alignment: 'center',
                textEffect: 'shadow',
              },
            },
            {
              id: 'sa1-p2-vote',
              type: 'vote',
              x: 0.5, y: 0.68, width: 0.68, height: 0.18, scale: 1, rotation: 0, zIndex: 2,
              payload: {
                question: 'Keep or drop?',
                options: [
                  { id: 'keep', label: 'Keep' },
                  { id: 'drop', label: 'Drop' },
                ],
              },
            },
          ],
        },
      ],
      metadata: { caption: '' },
      updatedAt: hoursAgo(11),
    },
  },
  {
    id: 'story-active-2',
    creatorId: 'me',
    status: 'active',
    createdAt: hoursAgo(4),
    expiresAt: hoursFromNow(20),
    viewCount: 96,
    frames: [
      { id: 'sa2-f1', mediaUrl: img('photo-1552346154-21d32810aba3'), caption: 'Sneaker clean-up day — before pics' },
      { id: 'sa2-f2', mediaUrl: img('photo-1549298916-b41d501d3772') },
      { id: 'sa2-f3', mediaUrl: img('photo-1595341888016-a392ef81b7de'), caption: 'Jordan 1s going live at 7pm' },
      {
        id: 'sa2-f4',
        // Stable public CC0 clip — same fixture video the live-replay
        // surface uses, so the story viewer exercises the real <video>
        // path (playback-driven progress, mute, end-driven advance).
        mediaUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4',
        mediaType: 'video',
        caption: 'Try-on clip — full reveal at 7',
      },
    ],
  },
  {
    id: 'story-arc-1',
    creatorId: 'me',
    status: 'archived',
    createdAt: hoursAgo(30),
    expiresAt: hoursAgo(6),
    viewCount: 388,
    frames: [
      { id: 'sarc1-f1', mediaUrl: img('photo-1445205170230-053b83016050'), caption: 'Autumn capsule — first look' },
      { id: 'sarc1-f2', mediaUrl: img('photo-1544022613-e87ca75a784a'), caption: 'Wool, mohair, one leather jacket' },
    ],
  },
  {
    id: 'story-arc-2',
    creatorId: 'me',
    status: 'archived',
    createdAt: hoursAgo(96),
    expiresAt: hoursAgo(72),
    viewCount: 152,
    frames: [
      { id: 'sarc2-f1', mediaUrl: img('photo-1469334031218-e382a71b716b'), caption: 'Kilo sale haul — what survived the rail' },
    ],
  },
  {
    id: 'story-arc-3',
    creatorId: 'me',
    status: 'archived',
    createdAt: hoursAgo(168),
    expiresAt: hoursAgo(144),
    viewCount: 267,
    frames: [
      { id: 'sarc3-f1', mediaUrl: img('photo-1483985988355-763728e1935b'), caption: 'Market morning' },
      { id: 'sarc3-f2', mediaUrl: img('photo-1521093470119-a3acdc43374a'), caption: 'Denim table, £10 a pair' },
      { id: 'sarc3-f3', mediaUrl: img('photo-1520975954732-35dd22299614'), caption: 'Picked four — listing this week' },
    ],
  },
  {
    id: 'story-arc-4',
    creatorId: 'me',
    status: 'archived',
    createdAt: hoursAgo(340),
    expiresAt: hoursAgo(316),
    viewCount: 74,
    frames: [
      { id: 'sarc4-f1', mediaUrl: img('photo-1496747611176-843222e1e57c'), caption: 'Late summer dresses before they go' },
    ],
  },
];

export function archiveStoryById(id: string): PosterArchiveStory | undefined {
  return POSTER_ARCHIVE.find((s) => s.id === id);
}

// ============================================================================
// SHOPPABLE FRAME TAGS — product hotspots on feed posters, keyed by poster id.
// x/y are normalized frame coordinates (0–1), same contract as mobile tags.
// ============================================================================

export interface PosterTag {
  id: string;
  /** Listing the hotspot opens. */
  listingId: string;
  label: string;
  /** Frame the tag is pinned to (0-based); absent = first frame. */
  frameIndex?: number;
  x: number;
  y: number;
}

export const POSTER_TAGS: Record<string, PosterTag[]> = {
  p1: [
    { id: 'pt1', listingId: 'l14', label: 'Cashmere crew — £62', x: 0.3, y: 0.58 },
    { id: 'pt2', listingId: 'l23', label: 'Mohair crew neck — £74', x: 0.68, y: 0.72 },
  ],
  p2: [
    { id: 'pt3', listingId: 'l9', label: 'Oversized wool coat — £120', x: 0.5, y: 0.6 },
  ],
};

export function posterTagsFor(id: string): PosterTag[] {
  return POSTER_TAGS[id] ?? [];
}

// ============================================================================
// INTERACTIVE STICKERS — poll / quiz / question / style_vote layers pinned
// to frames, keyed by poster (or rail-story) id. Mirrors the mobile
// sticker payload contract; votes are session-local in fixture mode (the
// demo never fabricates an aggregate the server didn't send).
// ============================================================================

export const POSTER_STICKERS: Record<string, PosterSticker[]> = {
  p1: [
    {
      id: 'stk-p1-vote',
      type: 'style_vote',
      x: 0.5,
      y: 0.3,
      frameIndex: 0,
      payload: {
        question: 'Keep or drop?',
        options: [
          { id: 'keep', label: 'Keep' },
          { id: 'drop', label: 'Drop' },
        ],
      },
    },
    {
      id: 'stk-p1-poll',
      type: 'poll',
      x: 0.5,
      y: 0.68,
      frameIndex: 1,
      payload: {
        question: 'Restock the mohair crew?',
        options: [
          { id: 'yes', label: 'Yes please' },
          { id: 'pass', label: 'Pass' },
        ],
      },
    },
  ],
  p2: [
    {
      id: 'stk-p2-quiz',
      type: 'quiz',
      x: 0.5,
      y: 0.34,
      payload: {
        question: 'Which era is this coat?',
        options: [
          { id: 'e70', label: '70s' },
          { id: 'e80', label: '80s' },
          { id: 'e90', label: '90s' },
        ],
        correctOptionId: 'e90',
      },
    },
  ],
  s2: [
    {
      id: 'stk-s2-question',
      type: 'question',
      x: 0.5,
      y: 0.6,
      payload: { question: 'What should I clean next?' },
    },
  ],
};

export function posterStickersFor(id: string): PosterSticker[] {
  return POSTER_STICKERS[id] ?? [];
}

// ============================================================================
// POSTER HIGHLIGHTS — saved story collections pinned under the member's
// profile/archive. Seeded from real archive frames; member-created
// highlights persist in the posterArchive store.
// ============================================================================

export interface PosterHighlightFrame {
  frameId: string;
  mediaUrl: string;
  /** Playable source for video frames (raw media url — may be adaptive). */
  playbackUrl?: string;
  mediaType?: string;
  downloadUrl?: string | null;
  backgroundColor?: string | null;
  caption?: string;
}

export interface PosterHighlight {
  id: string;
  title: string;
  coverUri: string;
  frames: PosterHighlightFrame[];
}

export const POSTER_HIGHLIGHTS: PosterHighlight[] = [
  {
    id: 'hl-drops',
    title: 'Drops',
    coverUri: img('photo-1490481651871-ab68de25d43d', 400),
    frames: [
      { frameId: 'sa1-f1', mediaUrl: img('photo-1490481651871-ab68de25d43d'), caption: 'Rail refreshed — three vintage dresses up now' },
      {
        frameId: 'sa2-f4',
        mediaUrl: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/friday.mp4',
        mediaType: 'video',
        caption: 'Try-on clip — full reveal at 7',
      },
      { frameId: 'sa2-f3', mediaUrl: img('photo-1595341888016-a392ef81b7de'), caption: 'Jordan 1s going live at 7pm' },
      { frameId: 'sarc1-f1', mediaUrl: img('photo-1445205170230-053b83016050'), caption: 'Autumn capsule — first look' },
    ],
  },
  {
    id: 'hl-finds',
    title: 'Finds',
    coverUri: img('photo-1521093470119-a3acdc43374a', 400),
    frames: [
      { frameId: 'sarc3-f2', mediaUrl: img('photo-1521093470119-a3acdc43374a'), caption: 'Denim table, £10 a pair' },
      { frameId: 'sarc2-f1', mediaUrl: img('photo-1469334031218-e382a71b716b'), caption: 'Kilo sale haul' },
    ],
  },
];
