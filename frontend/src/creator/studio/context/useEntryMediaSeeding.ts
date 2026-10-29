import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CreatorDocument } from '../../core/projectStore/composition';
import {
  addLayerToPage,
  computeLookLayout,
} from '../../core/projectStore/composition';
import type { CreatorInitialMedia } from '../../../navigation/types';
import { makeStableId } from '../../../utils/createStableId';
import { MAX_PAGES } from './constants';
import { createMediaLayer, naturalMediaDims, posterNaturalFitBox } from './mediaBuilders';
import { localizeEntryMedia } from './entryMediaLocalize';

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
  setDocumentState: Dispatch<SetStateAction<CreatorDocument>>;
  resetHistory: (doc: CreatorDocument) => void;
  setIsDirty: Dispatch<SetStateAction<boolean>>;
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
  setDocumentState,
  resetHistory,
  setIsDirty,
}: UseEntryMediaSeedingOptions): boolean {
  const seededRef = useRef(false);
  // A pending seed must suppress the entry screen — localization hops a
  // microtask (or a real file copy for content:// picks), so `hasContent`
  // stays false briefly and the entry overlay would flash over media
  // that is about to land.
  const [seedingPending, setSeedingPending] = useState(
    () => Boolean(initialMedia?.length || initialMediaUri));
  useEffect(() => {
    if (seededRef.current) return;
    if (initialMedia && initialMedia.length > 0) {
      seededRef.current = true;
      // Localize first — IG/Snap grammar: imported media is copied into
      // app-owned storage before it enters the document so Skia effects,
      // export, and reopened drafts see a durable file:// URI rather than
      // a transient content:// picker grant.
      setSeedingPending(true);
      void localizeEntryMedia(initialMedia).then((media) => {
        let seededDoc: CreatorDocument | null = null;
        setDocumentState((prev) => {
          if (initialType === 'poster') {
            // ── Poster: one page per selected asset ──
            // Each media item creates a new page with a single base media
            // layer at z=0. The initial empty page (page_1) is replaced by
            // the first frame; subsequent frames are appended. Selection
            // order == page order.
            const pages = media.slice(0, MAX_PAGES).map((asset, i) => {
              // preserveCaptureMeta — the route-param path carries the same
              // capture metadata (speed, cameraEffect, greenScreen) as the
              // in-studio frame paths; dropping it silently loses edits.
              // posterNaturalFitBox letterboxes gallery imports at their
              // natural aspect inside the 9:16 frame; camera captures (no
              // fitNatural flag) keep authored full-bleed framing.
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
            seededDoc = { ...prev, pages, updatedAt: new Date().toISOString() };
            return seededDoc;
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
          let lookDoc = prev;
          arrangedLayers.forEach((layer) => {
            lookDoc = addLayerToPage(lookDoc, 0, layer);
          });
          seededDoc = lookDoc;
          return lookDoc;
        });
        if (seededDoc) {
          resetHistory(seededDoc);
          setIsDirty(true);
        }
      })
        // A rejection anywhere in the localize→seed chain must not wedge
        // the pending flag — the entry screen would stay suppressed
        // forever over an unseeded empty document.
        .catch(() => {})
        .finally(() => setSeedingPending(false));
      return;
    }
    if (!initialMediaUri || seededRef.current) return;
    seededRef.current = true;
    setSeedingPending(true);
    void localizeEntryMedia([{ uri: initialMediaUri, kind: sniffMediaKind(initialMediaUri) }])
      .then(([asset]) => {
        const mediaLayer = createMediaLayer(asset);
        let seededDoc: CreatorDocument | null = null;
        setDocumentState((prev) => {
          seededDoc = addLayerToPage(prev, 0, mediaLayer);
          return seededDoc;
        });
        if (seededDoc) {
          resetHistory(seededDoc);
          setIsDirty(true);
        }
      })
        .catch(() => {})
        .finally(() => setSeedingPending(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMediaUri, initialMedia, initialType]);
  return seedingPending;
}
