import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CreatorDocument } from '../projectStore/composition';
import {
  addLayerToPage,
  computeLookLayout,
  createMediaLayer,
  naturalMediaDims,
  posterNaturalFitBox,
} from '../projectStore/composition';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { makeStableId } from '../../../utils/createStableId';
import { MAX_PAGES } from './constants';
import { localizeEntryMedia } from './entryMediaLocalize';
import { getAccountScope, isAccountScopeCurrent } from '../../../lib/accountScope';
import { namespaceT } from '../../../i18n/i18n';

// Poster page duration the backend clamps to [1000, 30000] — seeding a
// raw capture duration outside that window would drift from what the
// server persists, so clamp at seed time to keep WYSIWYG.
const MIN_VIDEO_FRAME_MS = 1000;
const MAX_VIDEO_FRAME_MS = 30000;

/** Seed duration for a poster frame: the real clip duration for video,
 *  undefined for images (the serializer's 5s default applies). */
function seededFrameDurationMs(asset: CreatorInitialMedia): number | undefined {
  if (asset.kind !== 'video' || typeof asset.durationMs !== 'number') return undefined;
  return Math.min(MAX_VIDEO_FRAME_MS, Math.max(MIN_VIDEO_FRAME_MS, Math.round(asset.durationMs)));
}

/** Route params carry only a URI — sniff the extension so a .mp4/.mov
 *  seed doesn't land as a frozen image layer (ManageListingScreen and
 *  other legacy callers pass video URIs through initialMediaUri). */
function sniffMediaKind(uri: string): 'image' | 'video' {
  return /\.(mp4|mov|m4v|webm)([?#]|$)/i.test(uri) ? 'video' : 'image';
}

export interface UseEntryMediaSeedingOptions {
  initialType: 'look' | 'poster';
  initialMediaUri?: string;
  initialMedia?: CreatorInitialMedia[];
  entryDocument: CreatorDocument;
  currentDocument: CreatorDocument;
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  resetHistory: (doc: CreatorDocument) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
  commitDocument: (doc: CreatorDocument, label: string) => void;
  getDocumentRevision: () => number;
}

export interface EntryMediaSeedingState {
  pending: boolean;
  failedMediaCount: number;
  retryingLocalization: boolean;
  retryLocalization: () => Promise<void>;
}

interface FailedEntryMedia {
  asset: CreatorInitialMedia;
  layerIds: string[];
}

function transientSource(uri: string): boolean {
  return /^(content|ph|assets-library):/i.test(uri);
}

function failedLocalizations(
  original: CreatorInitialMedia[],
  localized: CreatorInitialMedia[],
): CreatorInitialMedia[] {
  return original.filter((asset, index) =>
    transientSource(asset.uri) && localized[index]?.uri === asset.uri);
}

// Seed initial captured/selected media. The seeding strategy branches on
// `initialType` to respect the two distinct product mental models:
//
//   Poster (Story): a SEQUENCE of frames. Each selected asset becomes its
//     own page (frame) — media[0] → page 0, media[1] → page 1, etc. This
//     preserves the user's tap/selection order so frames play in the
//     order the user chose them.
//
//   Look (collage): a COMPOSED canvas. Multiple selected assets are seeded
//     as stacked media layers on a single page (page 0), preserving the
//     existing collage behavior.
//
// When `initialMedia` is absent, fall back to the legacy single-URI
// `initialMediaUri` path (treated as an image layer on page 0) for
// backward compatibility with existing single-asset entry points (e.g.
// camera capture).
// Seeded entry media must become the history baseline and mark the
// document dirty — otherwise the first undo wipes the captured media and
// autosave (`if (!isDirty) return`) never persists a doc the user hasn't
// edited yet. Guarded so a re-run of the effect can't re-seed or
// double-push history (StrictMode remount).
export function useEntryMediaSeeding({
  initialType,
  initialMediaUri,
  initialMedia,
  entryDocument,
  currentDocument,
  setDocumentState,
  resetHistory,
  setIsDirty,
  commitDocument,
  getDocumentRevision,
}: UseEntryMediaSeedingOptions): EntryMediaSeedingState {
  const seededRef = useRef(false);
  const pendingSeedRef = useRef<CreatorDocument | null>(null);
  const currentDocumentRef = useRef(currentDocument);
  currentDocumentRef.current = currentDocument;
  const retryingRef = useRef(false);
  // A pending seed must suppress the entry screen — localization hops a
  // microtask (or a real file copy for content:// picks), so `hasContent`
  // stays false briefly and the entry overlay would flash over media
  // that is about to land.
  const [seedingPending, setSeedingPending] = useState(
    () => Boolean(initialMedia?.length || initialMediaUri));
  const [failedMedia, setFailedMedia] = useState<FailedEntryMedia[]>([]);
  const [retryingLocalization, setRetryingLocalization] = useState(false);
  const lifecycleRef = useRef(0);
  const seedEpochRef = useRef(0);
  const seededRevisionRef = useRef<number | null>(null);
  const pendingSeedFailuresRef = useRef<CreatorInitialMedia[] | null>(null);

  useEffect(() => {
    const lifecycleState = lifecycleRef;
    const lifecycle = ++lifecycleState.current;
    return () => {
      if (lifecycleState.current === lifecycle) lifecycleState.current++;
    };
  }, []);

  const retryLocalization = useCallback(async () => {
    if (retryingRef.current || failedMedia.length === 0) return;
    retryingRef.current = true;
    const lifecycle = lifecycleRef.current;
    const seedEpoch = seedEpochRef.current;
    const documentRevision = getDocumentRevision();
    const accountScope = getAccountScope();
    setRetryingLocalization(true);
    try {
      const assets = failedMedia.map((entry) => entry.asset);
      const localized = await localizeEntryMedia(assets);
      if (lifecycleRef.current !== lifecycle || seedEpochRef.current !== seedEpoch
        || getDocumentRevision() !== documentRevision || !isAccountScopeCurrent(accountScope)) return;
      const stillFailed = failedLocalizations(assets, localized);
      const replacements = new Map<string, string>();
      failedMedia.forEach((entry, index) => {
        const nextUri = localized[index]?.uri;
        if (nextUri && nextUri !== entry.asset.uri) replacements.set(entry.asset.uri, nextUri);
      });
      if (replacements.size > 0) {
        let changed = false;
        const latestDocument = currentDocumentRef.current;
        const targetLayers = new Map(failedMedia.flatMap((entry) =>
          entry.layerIds.map((id) => [id, entry.asset.uri] as const)));
        const next = {
          ...latestDocument,
          pages: latestDocument.pages.map((page) => ({
            ...page,
            layers: page.layers.map((layer) => {
              if (layer.type !== 'media') return layer;
              const sourceUri = targetLayers.get(layer.id);
              if (!sourceUri || layer.payload.mediaUri !== sourceUri) return layer;
              const mediaUri = replacements.get(sourceUri);
              const thumbnailUri = layer.payload.thumbnailUri === sourceUri
                ? replacements.get(sourceUri)
                : undefined;
              if (!mediaUri && !thumbnailUri) return layer;
              changed = true;
              return {
                ...layer,
                payload: {
                  ...layer.payload,
                  ...(mediaUri ? { mediaUri } : {}),
                  ...(thumbnailUri ? { thumbnailUri } : {}),
                },
              };
            }),
          })),
          updatedAt: new Date().toISOString(),
        };
        if (changed) commitDocument(next, namespaceT('creator')('composer.history.restoreMedia'));
      }
      if (lifecycleRef.current === lifecycle && seedEpochRef.current === seedEpoch
        && getDocumentRevision() === documentRevision && isAccountScopeCurrent(accountScope)) {
        setFailedMedia(stillFailed.flatMap((asset) => {
          const current = failedMedia.find((entry) => entry.asset.uri === asset.uri);
          return current ? [{ ...current, asset }] : [];
        }));
      }
    } catch {
      // Keep the original picker URI and the retry offer. No media reference
      // is replaced until a local copy has been confirmed.
    } finally {
      retryingRef.current = false;
      if (lifecycleRef.current === lifecycle) setRetryingLocalization(false);
    }
  }, [commitDocument, failedMedia, getDocumentRevision]);
  useEffect(() => {
    const candidate = pendingSeedRef.current;
    if (candidate && currentDocument === candidate) {
      pendingSeedRef.current = null;
      const pendingFailures = pendingSeedFailuresRef.current ?? [];
      pendingSeedFailuresRef.current = null;
      const seededLayers = candidate.pages.flatMap((page) => page.layers)
        .filter((layer) => layer.type === 'media');
      seededRevisionRef.current = getDocumentRevision();
      setFailedMedia(pendingFailures.flatMap((asset) => {
        const layerIds = seededLayers
          .filter((layer) => layer.type === 'media' && layer.payload.mediaUri === asset.uri)
          .map((layer) => layer.id);
        return layerIds.length > 0 ? [{ asset, layerIds }] : [];
      }));
      resetHistory(candidate);
      setIsDirty(true);
      return;
    }
    if (candidate && currentDocument !== entryDocument) {
      // A draft or template won before the pending seed was committed.
      pendingSeedRef.current = null;
      pendingSeedFailuresRef.current = null;
    }
    if (seededRevisionRef.current !== null) {
      if (seededRevisionRef.current !== getDocumentRevision()) {
        // An explicit replacement starts a different editing session even
        // when it happens to contain the same layer identifiers.
        seedEpochRef.current++;
        seededRevisionRef.current = null;
        setFailedMedia([]);
        return;
      }
      const currentLayers = new Map(currentDocument.pages.flatMap((page) => page.layers)
        .filter((layer) => layer.type === 'media')
        .map((layer) => [layer.id, layer.payload.mediaUri] as const));
      const remaining = failedMedia.flatMap((entry) => {
        const layerIds = entry.layerIds.filter((id) => currentLayers.get(id) === entry.asset.uri);
        return layerIds.length ? [{ ...entry, layerIds }] : [];
      });
      if (remaining.length !== failedMedia.length
        || remaining.some((entry, index) => entry.layerIds.length !== failedMedia[index].layerIds.length)) {
        // Invalidate a copy already in flight, while keeping recovery for
        // other affected layers that the creator has not removed.
        seedEpochRef.current++;
        setFailedMedia(remaining);
      }
    }
  }, [currentDocument, entryDocument, failedMedia, getDocumentRevision, resetHistory, setIsDirty]);
  useEffect(() => {
    if (seededRef.current) return;
    if (!initialMedia?.length && !initialMediaUri) {
      setSeedingPending(false);
      return;
    }
    let cancelled = false;
    const accountScope = getAccountScope();
    if (initialMedia && initialMedia.length > 0) {
      seededRef.current = true;
      // Localize first — IG/Snap grammar: imported media is copied into
      // app-owned storage before it enters the document so Skia effects,
      // export, and reopened drafts see a durable file:// URI rather than
      // a transient content:// picker grant.
      setSeedingPending(true);
      void localizeEntryMedia(initialMedia).catch(() => initialMedia).then((media) => {
        if (cancelled || !isAccountScopeCurrent(accountScope)) return;
        pendingSeedFailuresRef.current = failedLocalizations(
          initialMedia.slice(0, MAX_PAGES),
          media.slice(0, MAX_PAGES),
        );
        const current = entryDocument;
        if (initialType === 'poster') {
          // Poster: one page per selected asset, in selection order.
          const pages = media.slice(0, MAX_PAGES).map((asset, i) => {
            // Preserve capture metadata and letterbox natural gallery media.
            const mediaLayer = createMediaLayer(asset, {
              preserveCaptureMeta: true,
              ...(posterNaturalFitBox(asset) ?? {}),
            });
            const durationMs = seededFrameDurationMs(asset);
            return {
              id: makeStableId(`page_${i}`),
              ...(durationMs !== undefined ? { durationMs } : {}),
              layers: [mediaLayer],
            };
          });
          const seededDoc = { ...current, pages, updatedAt: new Date().toISOString() };
          pendingSeedRef.current = seededDoc;
          setDocumentState((prev) => (!cancelled && isAccountScopeCurrent(accountScope) && prev === entryDocument ? seededDoc : prev));
          return;
        }
        // ── Look: multi-media as auto-arranged layers on page 0 ──
        // Per doc 05: "Default should never produce four identical
        // full-bleed images stacked at center." We use computeLookLayout
        // to position assets based on count (hero, pair, dominant,
        // collage) so the canvas is immediately useful.
        const lookLayers = media.map((asset, i) =>
          createMediaLayer(asset, { zIndex: i, preserveCaptureMeta: true }));
        // Pass each asset's natural dims (gallery imports only — captures
        // carry no fitNatural flag) so the layout sizes each layer box to
        // the image's aspect inside its cell instead of cover-cropping it
        // into the cell's shape.
        const arrangedLayers = computeLookLayout(
          lookLayers,
          media.map((asset) => naturalMediaDims(asset)),
        );
        let lookDoc = current;
        arrangedLayers.forEach((layer) => {
          lookDoc = addLayerToPage(lookDoc, 0, layer);
        });
        pendingSeedRef.current = lookDoc;
        setDocumentState((prev) => (!cancelled && isAccountScopeCurrent(accountScope) && prev === entryDocument ? lookDoc : prev));
      })
        // A rejection anywhere in the localize→seed chain must not wedge
        // the pending flag — the entry screen would stay suppressed
        // forever over an unseeded empty document.
        .catch(() => {})
        .finally(() => { if (!cancelled) setSeedingPending(false); });
      return () => {
        cancelled = true;
        // React StrictMode replays effects after cleanup. Allow the replay
        // to schedule the same seed, while the cancelled promise stays inert.
        seededRef.current = false;
      };
    }
    if (!initialMediaUri || seededRef.current) return;
    seededRef.current = true;
    setSeedingPending(true);
    const routeMedia: CreatorInitialMedia[] = [{ id: 'route-seed', uri: initialMediaUri, kind: sniffMediaKind(initialMediaUri) }];
    void localizeEntryMedia(routeMedia).catch(() => routeMedia)
      .then(([asset]) => {
        if (cancelled || !isAccountScopeCurrent(accountScope)) return;
        pendingSeedFailuresRef.current = failedLocalizations(
          [{ id: 'route-seed', uri: initialMediaUri, kind: asset.kind }],
          [asset],
        );
        const current = entryDocument;
        const mediaLayer = createMediaLayer(asset);
        const seededDoc = addLayerToPage(current, 0, mediaLayer);
        pendingSeedRef.current = seededDoc;
        setDocumentState((prev) => (!cancelled && isAccountScopeCurrent(accountScope) && prev === entryDocument ? seededDoc : prev));
      })
        .catch(() => {})
        .finally(() => { if (!cancelled) setSeedingPending(false); });
    return () => {
      cancelled = true;
      seededRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMediaUri, initialMedia, initialType]);
  return {
    pending: seedingPending,
    failedMediaCount: failedMedia.length,
    retryingLocalization,
    retryLocalization,
  };
}
