import { useState, useMemo, useCallback, useRef } from 'react';
import { AspectRatio } from '../../theme/designTokens';
import type { LookApiItem } from '../../services/looksApi';
import type { LookMediaCarouselPage } from '../../components/look/LookMediaCarousel';
import { safeValidateDocument, type CreatorDocument, type CreatorPage } from '../../creator/core/projectStore/composition';
import { pageWithRenderedMedia } from '../../creator/export/renderedViewDocument';
import type { PublishedVideoSource } from './publishedVideoSave';

export interface UseLookMediaResult {
  /** Pager pages: primary mediaUrl is slide 0, carousel slides follow. */
  mediaPages: LookMediaCarouselPage[];
  /** Validated authored composition document, when the look has one. */
  compositionDocument: CreatorDocument | null;
  /** First page with the rendered artifact substituted when mediaUrl is a
   *  baked render — the canvas plays THAT, not the doc's raw source URI. */
  compositionPage: CreatorPage | null;
  resolvedHeroAspectRatio: number;
  heroHeight: number;
  fullscreenVisible: boolean;
  fullscreenIndex: number;
  setFullscreenIndex: (index: number) => void;
  /** Single-tap on a carousel page — opens the fullscreen viewer at index. */
  openFullscreen: (index: number) => void;
  closeFullscreen: () => void;
  /** Which carousel page is on screen. The save affordance follows it. */
  activeMediaIndex: number;
  setActiveMediaIndex: (index: number) => void;
  /** The media on screen, in the shape publishedVideoSave reads. Null when the
   *  hero is an authored composition, where the media is the render itself. */
  activeMediaSource: PublishedVideoSource | null;
}

/**
 * Owns the hero-media domain: the carousel page model, the authored
 * composition document + rendered-artifact substitution, the resolved hero
 * aspect ratio/height, and the fullscreen media viewer state.
 */
export function useLookMedia(look: LookApiItem | null, screenWidth: number): UseLookMediaResult {
  const [heroAspectRatio] = useState<number>(AspectRatio.marketplace);

  // Fullscreen media viewer — opened when the user single-taps a carousel page.
  const [fullscreenVisible, setFullscreenVisible] = useState(false);
  const [fullscreenIndex, setFullscreenIndex] = useState(0);

  // Which carousel page is on screen. The save affordance follows it, so the
  // video a person keeps is the one they were looking at instead of always
  // slide 0. The fullscreen viewer keeps its own index because it is a separate
  // surface with no save affordance of its own; when it closes, the page on the
  // detail screen is the one the affordance is about, and that is what it was
  // showing the whole time.
  const [activeMediaIndex, setActiveMediaIndexState] = useState(0);
  const pageCountRef = useRef(0);
  const setActiveMediaIndex = useCallback((index: number) => {
    const last = Math.max(0, pageCountRef.current - 1);
    const next = Math.min(Math.max(index, 0), last);
    setActiveMediaIndexState((current) => (current === next ? current : next));
  }, []);

  // Build the media pager pages. The primary mediaUrl is slide 0;
  // additional carousel slides from look.mediaUrls follow. When the API
  // has no carousel slides, this degrades to a single-page carousel.
  const mediaPages: LookMediaCarouselPage[] = useMemo(() => {
    if (!look) return [];
    const primaryIsVideo =
      look.mediaType === 'video' ||
      (() => {
        const url = look.mediaUrl.toLowerCase();
        return (
          url.endsWith('.mp4') ||
          url.endsWith('.mov') ||
          url.endsWith('.webm') ||
          url.endsWith('.m3u8') ||
          url.includes('/video/')
        );
      })();
    const pages: LookMediaCarouselPage[] = [
      {
        id: 'media-0',
        uri: look.mediaUrl,
        isVideo: primaryIsVideo,
        posterUri: primaryIsVideo ? (look.posterUrl ?? null) : null,
        downloadUrl: primaryIsVideo ? (look.downloadUrl ?? null) : null,
      },
    ];
    if (look.mediaUrls && look.mediaUrls.length > 0) {
      // Each slide carries its own published progressive file. Dropping it here
      // is what made a carousel video unsavable beyond its first page: the
      // backend publishes download_media_url per slide (routes/looks.ts), and a
      // model that discards it can only ever offer the first one.
      look.mediaUrls.forEach((slide, i) => {
        pages.push({
          id: `media-${i + 1}`,
          uri: slide.url,
          isVideo: slide.mediaType === 'video',
          posterUri: slide.mediaType === 'video' ? (slide.posterUrl ?? null) : null,
          downloadUrl: slide.mediaType === 'video' ? (slide.downloadUrl ?? null) : null });
      });
    }
    return pages;
  }, [look]);

  pageCountRef.current = mediaPages.length;

  const compositionDocument = useMemo<CreatorDocument | null>(() => {
    if (!look?.compositionDocument) return null;
    const parsed = safeValidateDocument(look.compositionDocument);
    const candidate = parsed.data;
    if (!parsed.success || !candidate || candidate.type !== 'look' || !candidate.pages[0]) {
      return null;
    }
    return candidate;
  }, [look?.compositionDocument]);

  // When `look.mediaUrl` is a rendered artifact (backend burned trim/
  // speed/overlays into it at publish), the canvas must play THAT — not
  // the doc's raw source URI. `pageWithRenderedMedia` substitutes the
  // artifact and keeps only live/interactive layers on top.
  const compositionPage = useMemo(() => {
    const page = compositionDocument?.pages[0] ?? null;
    if (!page || !look?.mediaUrl) return page;
    const mediaLayer = page.layers.find((l) => l.type === 'media' && !l.hidden);
    if (!mediaLayer || mediaLayer.type !== 'media') return page;
    if (mediaLayer.payload.mediaUri === look.mediaUrl) return page;
    return pageWithRenderedMedia(
      page,
      look.mediaUrl,
      look.mediaType === 'video' ? 'video' : 'image',
    );
  }, [compositionDocument, look?.mediaUrl, look?.mediaType]);

  /**
   * The media the person is looking at, in the shape the save plan reads.
   * A composition Look renders the authored canvas rather than a carousel page,
   * so it answers nothing about a slide and the caller's own media stands.
   */
  const activeMediaSource = useMemo<PublishedVideoSource | null>(() => {
    if (compositionDocument) return null;
    const page = mediaPages[activeMediaIndex] ?? mediaPages[0];
    if (!page) return null;
    return {
      mediaType: page.isVideo ? 'video' : 'image',
      mediaUrl: page.uri,
      downloadUrl: page.downloadUrl ?? null,
    };
  }, [compositionDocument, mediaPages, activeMediaIndex]);

  const resolvedHeroAspectRatio = compositionDocument?.canvas.aspectRatio || heroAspectRatio;
  const heroHeight = screenWidth / resolvedHeroAspectRatio;

  const openFullscreen = useCallback((index: number) => {
    setFullscreenIndex(index);
    setFullscreenVisible(true);
  }, []);

  const closeFullscreen = useCallback(() => setFullscreenVisible(false), []);

  return {
    mediaPages,
    compositionDocument,
    compositionPage,
    resolvedHeroAspectRatio,
    heroHeight,
    fullscreenVisible,
    fullscreenIndex,
    setFullscreenIndex,
    openFullscreen,
    closeFullscreen,
    activeMediaIndex,
    setActiveMediaIndex,
    activeMediaSource,
  };
}
