import { useCallback, useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../projectStore/composition';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { makeStableId } from '../../../utils/createStableId';
import { MAX_PAGES } from './constants';
import { createMediaLayer, posterNaturalFitBox } from '../projectStore/composition';
import { localizeEntryMedia } from './entryMediaLocalize';
import { buildReplacedMediaLayer } from '../projectStore/composition/replaceMediaLayer';
import { namespaceT } from '../../../i18n/i18n';

// Video frames seed their page duration from the capture's real clip
// length. Without it serialiseToPosterPayload falls back to 5000ms and a
// 12s video publishes as a 5s frame. The backend clamps to [1000, 30000];
// clamping here keeps the authored document inside the persisted window.
const MIN_FRAME_DURATION_MS = 1000;
const MAX_FRAME_DURATION_MS = 30000;
function seededVideoFrameDurationMs(media?: CreatorInitialMedia): number | undefined {
  if (!media || media.kind !== 'video' || typeof media.durationMs !== 'number') return undefined;
  return Math.min(MAX_FRAME_DURATION_MS, Math.max(MIN_FRAME_DURATION_MS, Math.round(media.durationMs)));
}

export interface UsePosterFramesOptions {
  document: CreatorDocument;
  /** Live document mirror — read inside async continuations (picker-URI
   *  localization hops) so decisions use the current document, not the
   *  render-time closure this hook was last called with. */
  documentRef: MutableRefObject<CreatorDocument>;
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  pushHistory: (doc: CreatorDocument, label: string) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  setActivePageIndex: Dispatch<SetStateAction<number>>;
  setSelectedLayerId: Dispatch<SetStateAction<string | null>>;
  reorderPages: (fromIndex: number, toIndex: number) => void;
}

export interface UsePosterFrames {
  addPosterFrame: (media?: CreatorInitialMedia) => void;
  addPosterFrames: (media: CreatorInitialMedia[]) => void;
  replacePosterFrameMedia: (pageId: string, media: CreatorInitialMedia) => void;
  reorderPosterFrames: (from: number, to: number) => void;
}

// ─── Poster-specific frame methods ────────────────────────────────
// Poster is a sequence of frames (pages). Each frame normally has one
// primary media layer. These methods encode the Story mental model
// (add frames, replace frame media, reorder frames) and are no-ops for
// Look documents (Look is a single-page collage).
export function usePosterFrames({
  document,
  documentRef,
  setDocumentState,
  pushHistory,
  setIsDirty,
  setActivePageIndex,
  setSelectedLayerId,
  reorderPages,
}: UsePosterFramesOptions): UsePosterFrames {
  // The localize hop is async — an unmount mid-copy must not land a
  // state update on a dead provider.
  const mountedRef = useRef(true);
  const replacementRevisionRef = useRef(new Map<string, number>());
  useEffect(() => () => { mountedRef.current = false; }, []);

  const addPosterFrame = useCallback((media?: CreatorInitialMedia) => {
    if (document.type !== 'poster') return;
    // Localize imported URIs (content://, ph://) into app-owned storage
    // before they enter the document — Skia effects and reopened drafts
    // can't decode transient picker grants. file:// passes through.
    void (media ? localizeEntryMedia([media]) : Promise.resolve([undefined]))
      .then(([localized]) => {
        if (!mountedRef.current) return;
        // Re-resolve the live document — the copy hop can outlive the doc
        // this closure captured (type flip, reload, or page-cap reached
        // while the copy ran). Bail before touching nav/selection so a
        // rejected add leaves no phantom page jump behind.
        const live = documentRef.current;
        if (live.type !== 'poster' || live.pages.length >= MAX_PAGES) return;
        const liveHasOnlyEmptyPage =
          live.pages.length === 1 && live.pages[0].layers.length === 0;
        setDocumentState((prev) => {
          if (prev.type !== 'poster') return prev;
          if (prev.pages.length >= MAX_PAGES) return prev;
          // If the document has only the initial empty page (from
          // createEmptyDocument), replace it rather than appending.
          const hasOnlyEmptyPage =
            prev.pages.length === 1 && prev.pages[0].layers.length === 0;
          const mediaLayer: CreatorLayer | null = localized
            ? createMediaLayer(localized, {
                preserveCaptureMeta: true,
                // Gallery imports (fitNatural) letterbox at natural aspect
                // inside the 9:16 frame; captures keep full-bleed framing.
                ...(posterNaturalFitBox(localized) ?? {}),
              })
            : null;
          const durationMs = seededVideoFrameDurationMs(localized);
          const newPage: CreatorPage = {
            id: makeStableId('page'),
            ...(durationMs !== undefined ? { durationMs } : {}),
            layers: mediaLayer ? [mediaLayer] : [],
          };
          const doc = {
            ...prev,
            pages: hasOnlyEmptyPage ? [newPage] : [...prev.pages, newPage],
            updatedAt: new Date().toISOString(),
          };
          pushHistory(doc, namespaceT('creator')('composer.history.addFrame'));
          setIsDirty(true);
          return doc;
        });
        // Land on the new frame — replacing the lone empty page keeps the
        // index at 0; an append lands on the new last page. (The old
        // +1 step overshot the single-page replace and missed the append
        // whenever the playhead was not already on the final page.)
        setActivePageIndex(liveHasOnlyEmptyPage ? 0 : live.pages.length);
        setSelectedLayerId(null);
        CreatorAnalytics.pageAdd('poster', live.pages.length + 1);
      })
      .catch(() => {
        // localizeEntryMedia never rejects — a throw inside the commit
        // path must not surface as an unhandled rejection on a
        // background hop.
      });
  }, [document.type, documentRef, pushHistory, setDocumentState, setIsDirty, setActivePageIndex, setSelectedLayerId]);

  const addPosterFrames = useCallback((media: CreatorInitialMedia[]) => {
    if (document.type !== 'poster') return;
    void localizeEntryMedia(media).then((localized) => {
      if (!mountedRef.current) return;
      if (documentRef.current.type !== 'poster') return;
      setDocumentState((prev) => {
        if (prev.type !== 'poster') return prev;
        // If the document has only the initial empty page (from
        // createEmptyDocument), replace it rather than appending so that
        // selecting N assets produces exactly N pages — not N+1 with a
        // leading empty frame.
        const hasOnlyEmptyPage =
          prev.pages.length === 1 && prev.pages[0].layers.length === 0;
        const basePages = hasOnlyEmptyPage ? [] : prev.pages;
        const remaining = MAX_PAGES - basePages.length;
        if (remaining <= 0) return prev;
        const toAdd = localized.slice(0, remaining);
        const newPages: CreatorPage[] = toAdd.map((asset, i) => {
          const mediaLayer = createMediaLayer(asset, {
            preserveCaptureMeta: true,
            // Same natural-aspect grammar as the route-param seeding path —
            // gallery imports letterbox inside the 9:16 frame, captures
            // (no fitNatural flag) stay full-bleed.
            ...(posterNaturalFitBox(asset) ?? {}),
          });
          const durationMs = seededVideoFrameDurationMs(asset);
          return {
            id: makeStableId(`page_${i}`),
            ...(durationMs !== undefined ? { durationMs } : {}),
            layers: [mediaLayer],
          };
        });
        const doc = {
          ...prev,
          pages: [...basePages, ...newPages],
          updatedAt: new Date().toISOString(),
        };
        pushHistory(doc, namespaceT('creator')('composer.history.addFrames', { count: newPages.length }));
        setIsDirty(true);
        return doc;
      });
    }).catch(() => {
      // localizeEntryMedia never rejects — a throw inside the commit path
      // must not surface as an unhandled rejection on a background hop.
    });
  }, [document.type, documentRef, pushHistory, setDocumentState, setIsDirty]);

  const replacePosterFrameMedia = useCallback((pageId: string, media: CreatorInitialMedia) => {
    if (document.type !== 'poster') return;
    const documentId = document.id;
    const intentKey = JSON.stringify([documentId, pageId]);
    const revision = (replacementRevisionRef.current.get(intentKey) ?? 0) + 1;
    replacementRevisionRef.current.set(intentKey, revision);
    const initialPage = document.pages.find((page) => page.id === pageId);
    if (!initialPage) return;
    const initialMedia = initialPage.layers.find((layer) => layer.type === 'media');
    const sourceUri = initialMedia?.type === 'media' ? initialMedia.payload.mediaUri : null;
    void localizeEntryMedia([media]).then(([localized]) => {
      if (!mountedRef.current || replacementRevisionRef.current.get(intentKey) !== revision) return;
      const live = documentRef.current;
      if (live.type !== 'poster' || live.id !== documentId || !live.pages.some((page) => page.id === pageId)) return;
      setDocumentState((prev) => {
        if (prev.type !== 'poster' || prev.id !== documentId) return prev;
        const pageIndex = prev.pages.findIndex((p) => p.id === pageId);
        if (pageIndex === -1) return prev;
        const pages = [...prev.pages];
        const page = { ...pages[pageIndex] };
        // Find existing media layer or create a new one
        const existingMediaIdx = page.layers.findIndex((l) => l.type === 'media');
        const liveMedia = existingMediaIdx >= 0 ? page.layers[existingMediaIdx] : null;
        if ((sourceUri === null && liveMedia !== null)
          || (sourceUri !== null && (liveMedia?.type !== 'media' || liveMedia.payload.mediaUri !== sourceUri))) return prev;
        if (existingMediaIdx >= 0) {
          const existing = page.layers[existingMediaIdx];
          if (existing.type !== 'media') return prev;
          const incoming = createMediaLayer(localized, { id: existing.id, preserveCaptureMeta: true });
          const newMediaLayer = buildReplacedMediaLayer(existing, incoming);
          page.layers = page.layers.map((l, i) => i === existingMediaIdx ? newMediaLayer : l);
        } else {
          const newMediaLayer = createMediaLayer(localized, { preserveCaptureMeta: true });
          page.layers = [newMediaLayer, ...page.layers];
        }
        pages[pageIndex] = page;
        const doc = { ...prev, pages, updatedAt: new Date().toISOString() };
        pushHistory(doc, namespaceT('creator')('composer.history.replaceFrameMedia'));
        setIsDirty(true);
        return doc;
      });
    }).catch(() => {
      // Same fail-closed grammar as addPosterFrames — a background-hop
      // throw must not surface as an unhandled rejection.
    });
  }, [document.type, document.id, document.pages, documentRef, pushHistory, setDocumentState, setIsDirty]);

  const reorderPosterFrames = useCallback((from: number, to: number) => {
    if (document.type !== 'poster') return;
    reorderPages(from, to);
  }, [document.type, reorderPages]);

  return {
    addPosterFrame,
    addPosterFrames,
    replacePosterFrameMedia,
    reorderPosterFrames,
  };
}
