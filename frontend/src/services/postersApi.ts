import { fetchJson } from '../lib/apiClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFreshPosters, POSTER_TEMPLATES } from '../data/posters';
import { ENABLE_RUNTIME_MOCKS } from '../constants/runtimeFlags';
import { POSTER_DEFAULT_BACKGROUND } from '../creator/core/projectStore/composition/constants';

const POSTER_STORY_CACHE_KEY = 'thryftverse.poster-stories.cache.v1';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// ── Custom Error Types ──────────────────────────────────────────────

export class PosterApiError extends Error {
  code: string;
  retryable: boolean;
  statusCode?: number;

  constructor(message: string, code: string, retryable: boolean, statusCode?: number) {
    super(message);
    this.name = 'PosterApiError';
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
  }

  static network(): PosterApiError {
    return new PosterApiError('Network error', 'NETWORK_ERROR', true);
  }

  static notFound(resource: string): PosterApiError {
    return new PosterApiError(`${resource} not found`, 'NOT_FOUND', false, 404);
  }

  static server(statusCode: number): PosterApiError {
    return new PosterApiError('Server error', 'SERVER_ERROR', true, statusCode);
  }
}

// ── Types: Stickers ─────────────────────────────────────────────────

export type PosterStickerType = 'text' | 'mention' | 'listing' | 'look' | 'style_vote' | 'poll' | 'quiz' | 'question' | 'countdown' | 'emojiSlider' | 'link' | 'location' | 'hashtag' | 'music';

export type PosterTextStyle = 'headline' | 'editorial' | 'clean' | 'compact' | 'handwritten' | 'bubble' | 'deco' | 'poster' | 'squeeze' | 'signature' | 'minimal' | 'label' | 'outline';

export interface PollStickerPayload {
  question: string;      // max 200
  options: Array<{ id: string; label: string }>;  // exactly 2 options, label max 80
}

export interface QuizStickerPayload {
  question: string;      // max 200
  options: Array<{ id: string; label: string }>;  // 2-4 options, label max 80
  correctOptionId: string;
}

export interface QuestionStickerPayload {
  question: string;      // max 200
  // Responses are collected as replies with a special prefix
}

export interface CountdownStickerPayload {
  label: string;         // max 60
  targetDate: string;    // ISO 8601 datetime
  endLabel?: string;     // text shown when countdown ends, max 60
}

export interface EmojiSliderStickerPayload {
  question: string;      // max 100
  emoji: string;         // emoji shown at the high end of the slider
}

export interface PosterStickerPayload {
  text?: string;
  textStyle?: PosterTextStyle;
  textColor?: string;
  backgroundColor?: string;
  alignment?: 'left' | 'center' | 'right';
  userId?: string;
  username?: string;
  listingId?: string;
  snapshotTitle?: string;
  snapshotImageUrl?: string;
  snapshotPriceGbp?: number;
  lookId?: string;
  snapshotCaption?: string;
  question?: string;
  options?: Array<{ id: string; label: string }>;
  correctOptionId?: string;
  targetDate?: string;
  endLabel?: string;
  emoji?: string;
  // Link chip
  url?: string;
  ctaText?: string;
  // Location chip
  placeName?: string;
  placeId?: string;
  countryCode?: string;
  // Hashtag chip
  tag?: string;
  // Music card — previewUrl is the audio asset the viewer plays.
  trackId?: string;
  trackName?: string;
  artistName?: string;
  artworkUrl?: string;
  previewUrl?: string;
}

export interface PosterSticker {
  id: string;
  type: PosterStickerType;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  payload: PosterStickerPayload;
  sortOrder: number;
}

// ── Types: Frames ───────────────────────────────────────────────────

export type PosterMediaType = 'image' | 'video' | 'text';

export interface PosterFrame {
  id: string;
  /** Server-issued identity of the published frame media. */
  mediaAssetId?: string | null;
  /** Playback URL — an m3u8 master playlist for processed videos. */
  mediaUrl: string;
  /** JPEG preview for video frames — use wherever a still image is needed. */
  posterUrl?: string | null;
  /** Progressive MP4 for save/share — use instead of mediaUrl for downloads. */
  downloadUrl?: string | null;
  /** Decodable BlurHash placeholder for the frame media, when the bound
   *  media asset produced one. Absent/null → no placeholder (fail-closed). */
  blurhash?: string | null;
  /** 20px blurred-JPEG data URI — placeholder fallback when no blurhash exists. */
  lqip?: string | null;
  /** Authored focal point of the frame media (unit-interval), when stored. */
  focalPoint?: { x: number; y: number } | null;
  caption: string;
  mediaType: PosterMediaType;
  sortOrder: number;
  durationMs: number;
  backgroundColor: string | null;
  textOverlay: Record<string, unknown> | null;
  stickers: PosterSticker[];
  viewCount: number;
  reactions: Record<string, number>;
  viewerReaction: string | null;
  seenByViewer: boolean;
}

// ── Types: Stories ──────────────────────────────────────────────────

export type PosterStoryAudience = 'public' | 'closeFriends' | 'private';
export type PosterStoryStatus = 'active' | 'archived' | 'deleted';
export type PosterReactionType = 'love' | 'fire' | 'style' | 'want' | 'wow' | 'laugh';

export interface PosterStoryCreator {
  id: string;
  username: string | null;
  avatar: string | null;
  /** Verification tier — if present, a badge is shown in the author row. */
  isVerified?: boolean;
  verificationTier?: 'email' | 'id' | 'seller';
  /** Whether the current viewer follows this creator. */
  isFollowing?: boolean;
}

export interface PosterStory {
  id: string;
  creatorId: string;
  creator: PosterStoryCreator;
  audience: PosterStoryAudience;
  allowReplies: boolean;
  allowReactions: boolean;
  status: PosterStoryStatus;
  expiresAt: string;
  createdAt: string;
  frames: PosterFrame[];
  seenByViewer: boolean;
  viewedFrameCount: number;
  totalFrameCount: number;
  uniqueViewerCount?: number;
  /** Versioned composition document for WYSIWYG viewer rendering. */
  compositionDocument?: unknown;
  /** Content type — 'moodboard' when the poster embeds a moodboard canvas. */
  contentType?: 'media' | 'moodboard';
  /** Linked moodboard ID when contentType === 'moodboard'. */
  moodboardId?: string | null;
  /** The creator's chosen cover frame — the frame that represents the
   *  story wherever a single frame stands in for the whole (home rail
   *  artwork, archive tile). Resolved server-side from the document's
   *  coverPageIndex; null/absent → lead with the first frame. */
  coverFrameId?: string | null;
  /** Still preview URL of the cover frame (poster JPEG for video, the
   *  media itself for images). Absent when the cover frame has no still. */
  coverUrl?: string | null;
}

export interface PosterStoryListResponse {
  items: PosterStory[];
}

/**
 * The frame that represents a story: the creator's chosen cover when the
 * server resolved one, otherwise the lead frame. Every representational
 * surface — home rail artwork, archive tile, share preview — must lead with
 * the same frame the creator picked in the publish review, not whichever
 * frame happens to sort first. Playback order is unaffected: the viewer
 * still plays frames in sequence.
 *
 * Returns undefined only for a frame-less story (a published poster always
 * carries at least one frame; this is the defensive branch, not a contract
 * callers may rely on for content).
 */
export function resolvePosterStoryCoverFrame(story: PosterStory): PosterFrame | undefined {
  const cover = story.coverFrameId
    ? story.frames.find((frame) => frame.id === story.coverFrameId)
    : undefined;
  return cover ?? story.frames[0];
}

// ── Sticker registry ────────────────────────────────────────────────
// Runtime-mock votes need the sticker's real option ids/labels so result
// bars can align — a vote response with made-up option ids can't be joined
// to the sticker the user tapped. Story fetches index every sticker they
// see here so the mocks below can echo the true payload.
const posterStickerRegistry = new Map<string, PosterSticker>();

function registerPosterStickers(stories: PosterStory[]): void {
  for (const story of stories) {
    for (const frame of story.frames) {
      for (const sticker of frame.stickers) {
        posterStickerRegistry.set(sticker.id, sticker);
      }
    }
  }
}

function getRegisteredSticker(stickerId: string): PosterSticker | undefined {
  return posterStickerRegistry.get(stickerId);
}

function getDevelopmentPosterStories(): PosterStory[] {
  if (!ENABLE_RUNTIME_MOCKS) return [];

  return getFreshPosters().map((poster) => {
    const template = POSTER_TEMPLATES.find((candidate) => candidate.id === poster.templateId);
    return {
      id: poster.id,
      creatorId: poster.uploaderId,
      creator: {
        id: poster.uploaderId,
        username: poster.uploader?.username ?? null,
        avatar: poster.uploader?.avatar || null,
      },
      audience: 'public',
      allowReplies: true,
      allowReactions: true,
      status: 'active',
      expiresAt: new Date(poster.expiresAtMs).toISOString(),
      createdAt: poster.createdAt,
      frames: [{
        id: `${poster.id}_frame_0`,
        mediaUrl: poster.image,
        caption: poster.caption,
        mediaType: poster.image ? 'image' : 'text',
        sortOrder: 0,
        durationMs: 5000,
        backgroundColor: template?.thumbnailColor ?? POSTER_DEFAULT_BACKGROUND,
        textOverlay: null,
        stickers: [],
        viewCount: 0,
        reactions: {},
        viewerReaction: null,
        seenByViewer: false,
      }],
      seenByViewer: false,
      viewedFrameCount: 0,
      totalFrameCount: 1,
      uniqueViewerCount: 0,
    } satisfies PosterStory;
  });
}

async function readCachedPosterStories(): Promise<PosterStory[]> {
  try {
    const cached = await AsyncStorage.getItem(POSTER_STORY_CACHE_KEY);
    if (!cached) return [];
    const parsed = JSON.parse(cached) as PosterStoryListResponse & { cachedAt?: number };
    // Check TTL — entries older than CACHE_TTL_MS are considered stale
    if (parsed.cachedAt && Date.now() - parsed.cachedAt > CACHE_TTL_MS) {
      return [];
    }
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

async function writeCachedPosterStories(items: PosterStory[]) {
  try {
    await AsyncStorage.setItem(
      POSTER_STORY_CACHE_KEY,
      JSON.stringify({ items, cachedAt: Date.now() })
    );
  } catch {
    // A successful live response remains usable when local persistence fails.
  }
}

/**
 * Invalidate the poster story cache. Call after create/delete/archive
 * operations to ensure stale data isn't served on next fetch.
 */
export async function invalidatePosterCache(): Promise<void> {
  try {
    await AsyncStorage.removeItem(POSTER_STORY_CACHE_KEY);
  } catch {
    // Best-effort — cache invalidation failure is non-fatal
  }
}

function filterPosterStories(items: PosterStory[], options?: {
  creatorId?: string;
  active?: boolean;
  limit?: number;
}) {
  const now = Date.now();
  const filtered = items.filter((story) => {
    if (options?.creatorId && story.creatorId !== options.creatorId) return false;
    if (options?.active && (story.status !== 'active' || new Date(story.expiresAt).getTime() <= now)) return false;
    return story.status !== 'deleted';
  });
  return typeof options?.limit === 'number' ? filtered.slice(0, options.limit) : filtered;
}

export interface PosterStoryCreateFrame {
  id: string;
  mediaType: PosterMediaType;
  mediaUrl?: string;
  mediaFinalizationId?: string;
  mediaAssetId?: string;
  backgroundColor?: string;
  caption?: string;
  durationMs?: number;
  sortOrder?: number;
  stickers: Array<{
    id: string;
    type: PosterStickerType;
    x: number;
    y: number;
    scale?: number;
    rotation?: number;
    payload: PosterStickerPayload;
    sortOrder?: number;
  }>;
}

export interface PosterStoryCreateBody {
  id: string;
  audience?: PosterStoryAudience;
  allowReplies?: boolean;
  allowReactions?: boolean;
  expiresInHours?: number;
  posterMode?: 'poster' | 'look';
  frames: PosterStoryCreateFrame[];
  /** Versioned composition document for WYSIWYG viewer rendering. When
   * present, the viewer should render this canonical composition instead
   * of reconstructing from frames/stickers alone. */
  compositionDocument?: unknown;
}

// ── Types: Replies ──────────────────────────────────────────────────

export interface PosterReply {
  id: string;
  frameId: string;
  authorId: string;
  authorUsername: string | null;
  authorAvatar: string | null;
  body: string;
  createdAt: string;
}

export interface PosterReplyListResponse {
  items: PosterReply[];
}

// ── Types: Activity ─────────────────────────────────────────────────

export interface PosterStoryActivityViewer {
  userId: string;
  username: string | null;
  avatar: string | null;
  viewedFrameCount: number;
  latestViewedAt: string;
}

export interface PosterStoryActivityReaction {
  userId: string;
  username: string | null;
  avatar: string | null;
  frameId: string;
  reaction: string;
  createdAt: string;
}

export interface PosterStoryActivityReply {
  id: string;
  authorId: string;
  authorUsername: string | null;
  authorAvatar: string | null;
  frameId: string;
  body: string;
  createdAt: string;
}

export interface PosterStoryActivityStyleVote {
  stickerId: string;
  userId: string;
  username: string | null;
  optionId: string;
  createdAt: string;
}

export interface PosterStoryActivity {
  storyId: string;
  viewers: PosterStoryActivityViewer[];
  reactions: PosterStoryActivityReaction[];
  replies: PosterStoryActivityReply[];
  styleVotes: PosterStoryActivityStyleVote[];
}

// ── Types: Style Vote ───────────────────────────────────────────────

export interface PosterStyleVoteResult {
  selectedOptionId: string;
  options: Array<{
    id: string;
    label: string;
    voteCount: number;
    percentage: number;
  }>;
  totalVotes: number;
}

// ── Types: Poll & Quiz Votes ────────────────────────────────────────

export interface PollVoteResult {
  selectedOptionId: string;
  options: Array<{
    id: string;
    label: string;
    voteCount: number;
    percentage: number;
  }>;
  totalVotes: number;
}

export interface QuizVoteResult {
  selectedOptionId: string;
  isCorrect: boolean;
  correctOptionId: string;
  options: Array<{
    id: string;
    label: string;
    voteCount: number;
    percentage: number;
  }>;
  totalVotes: number;
}

// ── Legacy types (for backward compat with existing posters table) ──

export interface PosterApiItem {
  id: string;
  creatorId: string;
  mediaUrl: string;
  caption: string;
  textOverlay: Record<string, unknown> | null;
  backgroundColor: string | null;
  layout: string;
  status: 'draft' | 'published' | 'archived';
  expiryHours: number;
  createdAt: string;
  contentType: 'media' | 'moodboard';
  moodboardId: string | null;
}

export interface PosterApiResponse {
  items: PosterApiItem[];
}

export interface PosterSingleResponse {
  ok: boolean;
  poster?: PosterApiItem;
  error?: string;
}

export interface PosterCreateBody {
  id: string;
  mediaUrl?: string;
  mediaFinalizationId?: string;
  caption?: string;
  textOverlay?: Record<string, unknown>;
  backgroundColor?: string;
  layout?: string;
  status?: 'draft' | 'published' | 'archived';
  expiryHours?: number;
  contentType?: 'media' | 'moodboard';
  moodboardId?: string;
}

// ── API Functions: Stories ──────────────────────────────────────────

export async function createPosterStory(body: PosterStoryCreateBody): Promise<{ ok: boolean; storyId: string }> {
  const result = await fetchJson<{ ok: boolean; storyId: string }>('/poster-stories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  void invalidatePosterCache();
  return result;
}

export async function fetchPosterStories(options?: {
  creatorId?: string;
  active?: boolean;
  limit?: number;
}): Promise<PosterStoryListResponse> {
  const params = new URLSearchParams();
  if (options?.creatorId) params.set('creatorId', options.creatorId);
  if (options?.active !== undefined) params.set('active', String(options.active));
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  try {
    const response = await fetchJson<PosterStoryListResponse>(`/poster-stories${qs ? `?${qs}` : ''}`);
    registerPosterStickers(response.items);
    if (!options?.creatorId && options?.active !== false && response.items.length > 0) {
      void writeCachedPosterStories(response.items);
    }
    return response;
  } catch (error) {
    // In production, surface API errors honestly instead of serving stale
    // cached data that may be deleted or expired (AGENTS.md §11 — fail-closed
    // trust signals). Cache fallback is dev-only via ENABLE_RUNTIME_MOCKS.
    if (ENABLE_RUNTIME_MOCKS) {
      const cached = filterPosterStories(await readCachedPosterStories(), options);
      if (cached.length > 0) {
        registerPosterStickers(cached);
        return { items: cached };
      }

      const developmentStories = filterPosterStories(getDevelopmentPosterStories(), options);
      if (developmentStories.length > 0) {
        registerPosterStickers(developmentStories);
        return { items: developmentStories };
      }
    }

    throw error;
  }
}

export async function fetchPosterStoryById(storyId: string): Promise<PosterStory> {
  try {
    const story = await fetchJson<PosterStory>(`/poster-stories/${storyId}`);
    registerPosterStickers([story]);
    return story;
  } catch (error) {
    // In production, surface API errors honestly instead of serving stale
    // cached data that may be deleted or expired (AGENTS.md §11 — fail-closed
    // trust signals). Cache fallback is dev-only via ENABLE_RUNTIME_MOCKS.
    if (ENABLE_RUNTIME_MOCKS) {
      const fallbackStories = [
        ...(await readCachedPosterStories()),
        ...getDevelopmentPosterStories(),
      ];
      const fallback = fallbackStories.find((story) => story.id === storyId);
      if (fallback) {
        registerPosterStickers([fallback]);
        return fallback;
      }
    }
    throw error;
  }
}

export async function deletePosterStory(storyId: string): Promise<{ ok: boolean }> {
  const result = await fetchJson<{ ok: boolean }>(`/poster-stories/${storyId}`, { method: 'DELETE' });
  void invalidatePosterCache();
  return result;
}

export async function archivePosterStory(storyId: string): Promise<{ ok: boolean }> {
  const result = await fetchJson<{ ok: boolean }>(`/poster-stories/${storyId}/archive`, { method: 'POST' });
  void invalidatePosterCache();
  return result;
}

// unwired: no management surface yet — the archive deletes whole stories,
// and no screen offers per-frame management.
export async function deletePosterFrame(frameId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-frames/${frameId}`, { method: 'DELETE' });
}

// ── API Functions: Views ────────────────────────────────────────────

export async function recordPosterFrameView(
  frameId: string
): Promise<{ ok: boolean; uniqueViewerCount?: number }> {
  return fetchJson<{ ok: boolean; uniqueViewerCount?: number }>(
    `/poster-frames/${frameId}/view`,
    { method: 'POST' }
  );
}

// ── API Functions: Reactions ────────────────────────────────────────

export async function setPosterFrameReaction(
  frameId: string,
  reaction: PosterReactionType
): Promise<{ ok: boolean; reactionCounts: Record<string, number>; viewerReaction: string }> {
  return fetchJson<{ ok: boolean; reactionCounts: Record<string, number>; viewerReaction: string }>(
    `/poster-frames/${frameId}/reaction`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reaction }),
    }
  );
}

export async function removePosterFrameReaction(frameId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-frames/${frameId}/reaction`, { method: 'DELETE' });
}

// ── API Functions: Replies ──────────────────────────────────────────

export async function createPosterReply(
  frameId: string,
  body: { id: string; body: string }
): Promise<{ ok: boolean; replyId: string }> {
  return fetchJson<{ ok: boolean; replyId: string }>(
    `/poster-frames/${frameId}/replies`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

// unwired: no management surface yet — creator replies are surfaced through
// the activity endpoint; nothing calls this per-story reply list.
export async function fetchPosterStoryReplies(storyId: string): Promise<PosterReplyListResponse> {
  return fetchJson<PosterReplyListResponse>(`/poster-stories/${storyId}/replies`);
}

// ── API Functions: Style Votes ──────────────────────────────────────

export async function votePosterStyle(
  stickerId: string,
  optionId: string
): Promise<PosterStyleVoteResult> {
  return fetchJson<PosterStyleVoteResult>(
    `/poster-stickers/${stickerId}/vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    }
  );
}

// ── API Functions: Poll Votes ───────────────────────────────────────

export async function votePosterPoll(
  stickerId: string,
  optionId: string
): Promise<PollVoteResult> {
  if (ENABLE_RUNTIME_MOCKS) {
    return mockVotePosterPoll(stickerId, optionId);
  }
  return fetchJson<PollVoteResult>(
    `/poster-stickers/${stickerId}/poll-vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    }
  );
}

// ── API Functions: Quiz Votes ───────────────────────────────────────

export async function votePosterQuiz(
  stickerId: string,
  optionId: string
): Promise<QuizVoteResult> {
  if (ENABLE_RUNTIME_MOCKS) {
    return mockVotePosterQuiz(stickerId, optionId);
  }
  return fetchJson<QuizVoteResult>(
    `/poster-stickers/${stickerId}/quiz-vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    }
  );
}

// ── API Functions: Question Answers ─────────────────────────────────

export async function answerPosterQuestion(
  stickerId: string,
  answer: string
): Promise<{ ok: true; answer?: string }> {
  if (ENABLE_RUNTIME_MOCKS) {
    // Echo the submitted answer so the mock dev path reflects what the
    // caller sent instead of silently swallowing it.
    return { ok: true, answer };
  }
  return fetchJson<{ ok: true; answer?: string }>(
    `/poster-stickers/${stickerId}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answer }),
    }
  );
}

// ── Mock Implementations (runtime mock fallbacks) ───────────────────

function mockVotePosterPoll(
  stickerId: string,
  optionId: string
): Promise<PollVoteResult> {
  // Echo the sticker's real options so the result bars line up with the
  // option ids the sticker actually renders. When the sticker isn't in the
  // registry (e.g. voted on before any story fetch), fall back to a
  // two-option shape built around the real selected id rather than a
  // fabricated 'other' id.
  const sticker = getRegisteredSticker(stickerId);
  const realOptions = sticker?.payload.options ?? [];
  const options =
    realOptions.length > 0
      ? realOptions.map((o) => ({ id: o.id, label: o.label }))
      : [
          { id: optionId, label: 'Option A' },
          { id: `${optionId}_other`, label: 'Option B' },
        ];
  const voteCounts = options.map(() => Math.floor(Math.random() * 40) + 5);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.id === optionId));
  voteCounts[selectedIndex] += 1; // the voter's own vote lands on the tally
  const total = voteCounts.reduce((sum, n) => sum + n, 0);
  return Promise.resolve({
    selectedOptionId: optionId,
    options: options.map((o, i) => ({
      id: o.id,
      label: o.label,
      voteCount: voteCounts[i],
      percentage: Math.round((voteCounts[i] / total) * 100),
    })),
    totalVotes: total,
  });
}

function mockVotePosterQuiz(
  stickerId: string,
  optionId: string
): Promise<QuizVoteResult> {
  // Same honesty fix as the poll mock — echo the sticker's real options and
  // its real correctOptionId so the reveal and result bars align with what
  // the sticker renders.
  const sticker = getRegisteredSticker(stickerId);
  const realOptions = sticker?.payload.options ?? [];
  const options =
    realOptions.length > 0
      ? realOptions.map((o) => ({ id: o.id, label: o.label }))
      : [
          { id: optionId, label: 'Option A' },
          { id: `${optionId}_other`, label: 'Option B' },
        ];
  const correctId =
    sticker?.payload.correctOptionId ?? options[0]?.id ?? optionId;
  const voteCounts = options.map(() => Math.floor(Math.random() * 30) + 5);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.id === optionId));
  voteCounts[selectedIndex] += 1;
  const total = voteCounts.reduce((sum, n) => sum + n, 0);
  return Promise.resolve({
    selectedOptionId: optionId,
    isCorrect: optionId === correctId,
    correctOptionId: correctId,
    options: options.map((o, i) => ({
      id: o.id,
      label: o.label,
      voteCount: voteCounts[i],
      percentage: Math.round((voteCounts[i] / total) * 100),
    })),
    totalVotes: total,
  });
}

// ── API Functions: Activity ─────────────────────────────────────────

export async function fetchPosterStoryActivity(storyId: string): Promise<PosterStoryActivity> {
  return fetchJson<PosterStoryActivity>(`/poster-stories/${storyId}/activity`);
}

// ── API Functions: Archive ──────────────────────────────────────────

export async function fetchPosterStoryArchive(options?: {
  includeActive?: boolean;
}): Promise<PosterStoryListResponse> {
  const params = new URLSearchParams();
  if (options?.includeActive !== undefined) params.set('includeActive', String(options.includeActive));
  const qs = params.toString();
  return fetchJson<PosterStoryListResponse>(`/poster-stories/archive${qs ? `?${qs}` : ''}`);
}

// ── Legacy API Functions (backward compat wrappers) ─────────────────
// These wrap the new story-based endpoints for callers that haven't been
// migrated yet. They preserve the old function signatures.

export async function createPosterOnApi(body: PosterCreateBody): Promise<{ ok: boolean; posterId: string }> {
  return fetchJson<{ ok: boolean; posterId: string }>('/posters', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function fetchPostersFromApi(options?: {
  creatorId?: string;
  status?: string;
  limit?: number;
}): Promise<PosterApiResponse> {
  const params = new URLSearchParams();
  if (options?.creatorId) params.set('creatorId', options.creatorId);
  if (options?.status) params.set('status', options.status);
  if (options?.limit) params.set('limit', String(options.limit));
  const qs = params.toString();
  return fetchJson<PosterApiResponse>(`/posters${qs ? `?${qs}` : ''}`);
}

export async function fetchPosterByIdFromApi(posterId: string): Promise<PosterSingleResponse> {
  return fetchJson<PosterSingleResponse>(`/posters/${posterId}`);
}

/** Moodboard content embedded in a moodboard-type poster. */
export interface PosterMoodboardContent {
  ok: boolean;
  moodboard?: {
    id: string;
    creatorId: string;
    title: string;
    description: string;
    theme: string;
    visibility: string;
    coverImage: string;
    revision: number;
    items: Array<{
      id: string;
      listingId: string | null;
      /** Item media — EMPTY when the item's look source has since become invisible (sourceUnavailable); never a stale snapshot. */
      mediaUrl: string;
      title: string;
      priceGbp: number;
      positionX: number;
      positionY: number;
      rotation: number;
      scale: number;
      sortOrder: number;
      /** True when the item's look source is gone or invisible to this viewer — render the honest unavailable state, never stale media. */
      sourceUnavailable?: boolean;
    }>;
  };
  error?: string;
}

/** Fetch the full moodboard data for a moodboard-type poster. */
export async function fetchPosterMoodboardContent(posterId: string): Promise<PosterMoodboardContent> {
  return fetchJson<PosterMoodboardContent>(`/posters/${posterId}/moodboard`);
}

export async function deletePosterOnApi(posterId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/posters/${posterId}`, { method: 'DELETE' });
}

// ── Poster Product Tags (Shoppable Pins) ────────────────────────────

export interface PosterTag {
  id: string;
  posterId: string;
  listingId: string;
  label: string;
  x: number;
  y: number;
  clickCount: number;
  lastClickedAt: string | null;
  createdAt: string;
}

/** Matches GET /posters/:posterId/tags — the server returns `items`. */
export interface PosterTagListResponse {
  items: PosterTag[];
}

export interface PosterTagCreateBody {
  listingId: string;
  label: string;
  x: number;
  y: number;
}

// unwired: no management surface yet — product tags are rendered read-only
// in the viewer; no composer/screen creates them.
export async function addPosterTag(posterId: string, body: PosterTagCreateBody): Promise<{ ok: boolean; tagId: string }> {
  return fetchJson<{ ok: boolean; tagId: string }>(`/posters/${posterId}/tags`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function fetchPosterTags(posterId: string): Promise<PosterTagListResponse> {
  return fetchJson<PosterTagListResponse>(`/posters/${posterId}/tags`);
}

// unwired: no management surface yet — see addPosterTag above.
export async function deletePosterTag(posterId: string, tagId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/posters/${posterId}/tags/${tagId}`, { method: 'DELETE' });
}

/**
 * Record a poster tag click (public). Honest contract: `recorded: false`
 * with a `reason` ('deduped' inside the server's 24h per-viewer window,
 * 'self_click') means THIS call did not increment the creator's counter —
 * the call itself succeeded.
 */
export async function recordPosterTagClick(
  posterId: string,
  tagId: string
): Promise<{ ok: boolean; recorded: boolean; reason?: string }> {
  return fetchJson<{ ok: boolean; recorded: boolean; reason?: string }>(`/posters/${posterId}/tags/${tagId}/click`, {
    method: 'POST',
  });
}

// ── Creator Content Scheduling ──────────────────────────────────────

export async function scheduleCreatorDocument(documentId: string, scheduledFor: string | null): Promise<{ ok: boolean }> {
  // Send both casings so the server accepts the payload regardless of which
  // field it reads. The casing mismatch was a P0 bug (research report 23):
  // the frontend sent scheduledFor while the server expected scheduled_for.
  // The server now accepts both; sending both is the safe bridge.
  return fetchJson<{ ok: boolean }>(`/creator/documents/${documentId}/schedule`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scheduledFor, scheduled_for: scheduledFor }),
  });
}

// ── Highlights ────────────────────────────────────────────────────────

export interface PosterHighlightFrame {
  frameId: string;
  sortOrder: number;
  mediaUrl: string;
  /** Still-image preview URL (poster for video frames, media otherwise). */
  previewUrl?: string | null;
  /** Progressive MP4 for save/share on video frames — mediaUrl may be m3u8. */
  downloadUrl?: string | null;
  mediaType: string;
  caption: string;
  backgroundColor: string | null;
}

export interface PosterHighlight {
  id: string;
  title: string;
  coverFrameId: string | null;
  coverUrl: string | null;
  sortOrder: number;
  createdAt: string;
  frames: PosterHighlightFrame[];
}

/** Max highlight title length — shared by the create screen's counter and
 *  the rename sheet so both enforce the same API contract. */
export const POSTER_HIGHLIGHT_TITLE_MAX = 40;

export async function fetchPosterHighlights(userId: string): Promise<{ items: PosterHighlight[] }> {
  return fetchJson<{ items: PosterHighlight[] }>(`/users/${userId}/poster-highlights`);
}

/** Fetch a single highlight by id — avoids loading all highlights just to find one. */
export async function fetchPosterHighlightById(highlightId: string): Promise<PosterHighlight | null> {
  try {
    return await fetchJson<PosterHighlight>(`/poster-highlights/${encodeURIComponent(highlightId)}`);
  } catch {
    return null;
  }
}

export async function createPosterHighlight(body: {
  id: string;
  title: string;
  coverFrameId?: string;
  frameIds: string[];
}): Promise<{ ok: boolean; highlightId: string }> {
  return fetchJson<{ ok: boolean; highlightId: string }>(`/poster-highlights`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function updatePosterHighlight(
  highlightId: string,
  body: { title?: string; coverFrameId?: string }
): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-highlights/${highlightId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function deletePosterHighlight(highlightId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-highlights/${highlightId}`, {
    method: 'DELETE',
  });
}

export async function addFrameToHighlight(highlightId: string, frameId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-highlights/${highlightId}/frames`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ frameId }),
  });
}

export async function removeFrameFromHighlight(highlightId: string, frameId: string): Promise<{ ok: boolean }> {
  return fetchJson<{ ok: boolean }>(`/poster-highlights/${highlightId}/frames/${frameId}`, {
    method: 'DELETE',
  });
}
