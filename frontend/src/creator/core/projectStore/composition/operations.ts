import { authorTextTypography } from '../../../../../modules/thryft-media-export/src/textTypography';
import { makeStableId } from '../../../../utils/createStableId';
import { projectedPageSpanMs } from '../../playback/TimelineProjector';
import type { CreatorDocument } from './document';
import type { CreatorLayer } from './layers';
import type { CreatorBackground, CreatorPage } from './pages';
import {
  LOOK_DEFAULT_ASPECT_RATIO,
  LOOK_DEFAULT_BACKGROUND,
  POSTER_DEFAULT_ASPECT_RATIO,
  POSTER_DEFAULT_BACKGROUND,
} from './constants';

// ── Look layout helper ──────────────────────────────────────────────
// Computes initial positions/sizes for N media layers on a Look canvas
// so that multi-select never produces N identical full-bleed overlaps.
// Mirrors the layout logic in CreatorContext.autoArrangeLook but is a
// pure function usable during document seeding (before state settles).

/** Natural pixel dimensions of the source media behind a layer. */
export interface MediaSourceDims {
  width: number;
  height: number;
}

/**
 * Resizes a positioned layer box so it matches the source image's natural
 * aspect FITTED INSIDE the allotted cell, centered on the cell center.
 * Canvas-fraction units: a fraction box (w, h) on a canvas of aspect
 * `canvasAspect` (canvasW/canvasH) has real aspect (w·canvasW)/(h·canvasH),
 * so matching it to imgAspect is `w/h = imgAspect / canvasAspect`.
 * contentFit 'cover' on an aspect-matched box crops nothing — the letterbox
 * space that remains is canvas background.
 */
function fitLayerToSourceAspect(
  layer: CreatorLayer,
  dims: MediaSourceDims | null | undefined,
): CreatorLayer {
  if (!dims || !(dims.width > 0) || !(dims.height > 0)) return layer;
  const imgAspect = dims.width / dims.height;
  const cellAspect = (layer.width / layer.height) * LOOK_DEFAULT_ASPECT_RATIO;
  if (imgAspect >= cellAspect) {
    // Wider than the cell — keep the full cell width, shrink height.
    return { ...layer, height: (layer.width * LOOK_DEFAULT_ASPECT_RATIO) / imgAspect };
  }
  // Taller than the cell — keep the full cell height, shrink width.
  return { ...layer, width: (layer.height * imgAspect) / LOOK_DEFAULT_ASPECT_RATIO };
}

/**
 * Positions/sizes N media layers on a Look canvas.
 *
 * `mediaSourceDims` (optional) is aligned with the MEDIA-LAYER order —
 * entry i describes the i-th media layer, not the i-th layer overall.
 * Callers pass dims only for assets whose natural aspect should be
 * preserved (gallery picks flagged `fitNatural`); layers without dims keep
 * their existing cell box unchanged.
 */
export function computeLookLayout(
  layers: CreatorLayer[],
  mediaSourceDims?: ReadonlyArray<MediaSourceDims | null | undefined>,
): CreatorLayer[] {
  const mediaLayers = layers.filter((l) => l.type === 'media');
  const otherLayers = layers.filter((l) => l.type !== 'media');
  if (mediaLayers.length === 0) return layers;

  let arranged: CreatorLayer[];
  const n = mediaLayers.length;

  if (n === 1) {
    // 1 → hero composition
    arranged = [{ ...mediaLayers[0], x: 0.5, y: 0.5, width: 0.9, height: 0.9, scale: 1, rotation: 0 }];
  } else if (n === 2) {
    // 2 → balanced editorial pairing
    arranged = [
      { ...mediaLayers[0], x: 0.27, y: 0.5, width: 0.44, height: 0.8, scale: 1, rotation: 0 },
      { ...mediaLayers[1], x: 0.73, y: 0.5, width: 0.44, height: 0.8, scale: 1, rotation: 0 },
    ];
  } else if (n === 3) {
    // 3 → editorial (matches autoCompose.pickDefaultId for 3 assets):
    // 60% hero on the left + two 28% images stacked in the right column.
    // Coordinates are center-based (x,y = layer center in 0..1 space).
    arranged = [
      { ...mediaLayers[0], x: 0.34, y: 0.5, width: 0.6, height: 0.92, scale: 1, rotation: 0 },
      { ...mediaLayers[1], x: 0.82, y: 0.26, width: 0.28, height: 0.44, scale: 1, rotation: 0 },
      { ...mediaLayers[2], x: 0.82, y: 0.74, width: 0.28, height: 0.44, scale: 1, rotation: 0 },
    ];
  } else {
    // 4+ → scattered collage with collision avoidance
    arranged = mediaLayers.map((layer, i) => {
      const angle = (i / n) * Math.PI * 2;
      const radius = 0.28;
      const cx = 0.5 + Math.cos(angle) * radius;
      const cy = 0.5 + Math.sin(angle) * radius;
      const size = 0.34;
      return {
        ...layer,
        x: Math.max(0.18, Math.min(0.82, cx)),
        y: Math.max(0.18, Math.min(0.82, cy)),
        width: size,
        height: size,
        scale: 1,
        rotation: (i % 2 === 0 ? 1 : -1) * 4,
      };
    });
  }

  // Aspect-fit each media layer inside its allotted cell. Cell geometry is
  // unchanged — the box shrinks to the image's natural aspect centered on
  // the cell center, so 'cover' renders the whole image with the remainder
  // of the cell left to the canvas background.
  arranged = arranged.map((layer, i) => fitLayerToSourceAspect(layer, mediaSourceDims?.[i]));

  // Reassign zIndex in order, preserve non-media layers
  return [...arranged, ...otherLayers].map((l, i) => ({ ...l, zIndex: i }));
}

/**
 * Returns true when a page contains a visible media layer that fills
 * the entire canvas (width ≥ 1, height ≥ 1). In this case the media
 * is the canvas surface — no background fill should be rendered.
 */
export function hasFullBleedMedia(page: CreatorPage | undefined): boolean {
  if (!page) return false;
  return page.layers.some(
    (l) => l.type === 'media' && !l.hidden && l.width >= 1 && l.height >= 1,
  );
}

/**
 * Returns true when the canvas background is still the factory default
 * (no user customisation). When combined with a full-bleed media layer,
 * the background fill is skipped so the media IS the canvas.
 */
export function isDefaultBackground(
  bg: CreatorBackground,
  docType: 'look' | 'poster',
): boolean {
  if (bg.type !== 'color') return false;
  const defaultValue = docType === 'look' ? LOOK_DEFAULT_BACKGROUND : POSTER_DEFAULT_BACKGROUND;
  return bg.value === defaultValue;
}

/**
 * hasUserEdit gating — Snapchat's `snap_editor_recovery` persists a
 * recovery model only for sessions the user actually edited; a pristine
 * session has nothing worth recovering.
 *
 * A document counts as edited when it carries any layer (including
 * seeded acquisition media), more pages than the seeded single page, a
 * non-default canvas background, or authored title/caption metadata.
 * Session-only fields (playheadMs, selection) intentionally do not
 * count — they are state, not content.
 */
export function documentHasUserEdits(doc: CreatorDocument): boolean {
  if (doc.pages.length > 1) return true;
  if (doc.pages.some((page) => page.layers.length > 0)) return true;
  if (!isDefaultBackground(doc.canvas.background, doc.type)) return true;
  return doc.metadata.title.length > 0 || doc.metadata.caption.length > 0;
}

// ── Document operations ────────────────────────────────────────────

export function createEmptyDocument(type: 'look' | 'poster'): CreatorDocument {
  return {
    id: makeStableId('doc'),
    type,
    version: 1,
    canvas: {
      aspectRatio: type === 'look' ? LOOK_DEFAULT_ASPECT_RATIO : POSTER_DEFAULT_ASPECT_RATIO,
      background: { type: 'color', value: type === 'look' ? LOOK_DEFAULT_BACKGROUND : POSTER_DEFAULT_BACKGROUND },
    },
    pages: [{ id: 'page_1', layers: [] }],
    metadata: {
      caption: '',
      title: '',
      visibility: 'public',
      allowReplies: true,
      allowReactions: true,
      allowRemix: false,
      ...(type === 'poster' ? { expiresInHours: 24 } : {}),
    },
    updatedAt: new Date().toISOString(),
  };
}

export function addLayerToPage(doc: CreatorDocument, pageIndex: number, layer: CreatorLayer): CreatorDocument {
  const pages = [...doc.pages];
  const page = { ...pages[pageIndex] };
  const maxZ = page.layers.reduce((max, l) => Math.max(max, l.zIndex), 0);
  const authored = layer.type === 'text' ? { ...layer, payload: authorTextTypography(layer.payload) } : layer;
  page.layers = [...page.layers, { ...authored, zIndex: maxZ + 1 }];
  pages[pageIndex] = page;
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}

export function updateLayerInPage(
  doc: CreatorDocument,
  pageIndex: number,
  layerId: string,
  updates: Partial<CreatorLayer>,
): CreatorDocument {
  const pages = [...doc.pages];
  const page = { ...pages[pageIndex] };
  page.layers = page.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    const updated = { ...layer, ...updates } as CreatorLayer;
    return updated.type === 'text' && updates.payload
      ? { ...updated, payload: authorTextTypography(updated.payload) } : updated;
  });
  pages[pageIndex] = page;
  // Invariant (declared in timelineDocOps' header): page.durationMs tracks
  // the clip's speed-adjusted wall-clock length. A layer write can change
  // that length — trim, speed, speed curve, or a replaced clip — and the
  // denormalized copy is read directly by FrameTray labels, the keyframe
  // interpolation base, the pin resolver, and beat auto-cut. Refresh it
  // from the projector's own span at the single write funnel so the copy
  // and the playback truth can never diverge, whichever op wrote the
  // payload. Media-less pages derive their span FROM durationMs, and a
  // zero/absent span is not a refresh candidate — the guard makes those
  // pages (and unchanged spans) exact no-ops.
  const updatedPage = pages[pageIndex];
  const span = projectedPageSpanMs(updatedPage);
  if (Number.isFinite(span) && span > 0 && updatedPage.durationMs !== span) {
    pages[pageIndex] = { ...updatedPage, durationMs: span };
  }
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}

export function removeLayerFromPage(doc: CreatorDocument, pageIndex: number, layerId: string): CreatorDocument {
  const pages = [...doc.pages];
  const page = { ...pages[pageIndex] };
  page.layers = page.layers.filter((l) => l.id !== layerId);
  pages[pageIndex] = page;
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}

export function reorderLayerZ(
  doc: CreatorDocument,
  pageIndex: number,
  layerId: string,
  direction: 'front' | 'forward' | 'backward' | 'back',
): CreatorDocument {
  const page = doc.pages[pageIndex];
  if (!page) return doc;
  const sorted = getAllLayersSorted(page);
  const index = sorted.findIndex((layer) => layer.id === layerId);
  const target = direction === 'front' ? sorted.length - 1 : direction === 'back' ? 0
    : index + (direction === 'forward' ? 1 : -1);
  return moveLayerToIndex(doc, pageIndex, layerId, target);
}

/** Move directly in canvas draw order (back to front), preserving one edit. */
export function moveLayerToIndex(doc: CreatorDocument, pageIndex: number, layerId: string, targetIndex: number): CreatorDocument {
  const page = doc.pages[pageIndex];
  if (!page || !Number.isFinite(targetIndex)) return doc;
  const sorted = getAllLayersSorted(page);
  const index = sorted.findIndex((layer) => layer.id === layerId);
  const target = Math.max(0, Math.min(sorted.length - 1, Math.trunc(targetIndex)));
  if (index < 0 || index === target || sorted[index].locked) return doc;
  const [moved] = sorted.splice(index, 1);
  sorted.splice(target, 0, moved);
  const pages = [...doc.pages];
  pages[pageIndex] = { ...page, layers: sorted.map((layer, zIndex) => ({ ...layer, zIndex })) };
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}

export function duplicateLayerInPage(doc: CreatorDocument, pageIndex: number, layerId: string): CreatorDocument {
  const pages = [...doc.pages];
  const page = { ...pages[pageIndex] };
  const layer = page.layers.find((l) => l.id === layerId);
  if (!layer) return doc;

  const maxZ = page.layers.reduce((max, l) => Math.max(max, l.zIndex), 0);
  const newLayer: CreatorLayer = {
    ...layer,
    id: makeStableId('layer', 6),
    x: Math.min(layer.x + 0.05, 0.95),
    y: Math.min(layer.y + 0.05, 0.95),
    zIndex: maxZ + 1,
  };
  page.layers = [...page.layers, newLayer];
  pages[pageIndex] = page;
  return { ...doc, pages, updatedAt: new Date().toISOString() };
}

export function getVisibleLayersSorted(page: CreatorPage): CreatorLayer[] {
  return page.layers
    .filter((l) => !l.hidden)
    .sort((a, b) => a.zIndex - b.zIndex);
}

export function getAllLayersSorted(page: CreatorPage): CreatorLayer[] {
  return [...page.layers].sort((a, b) => a.zIndex - b.zIndex);
}
