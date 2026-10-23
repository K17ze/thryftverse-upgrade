/**
 * Composition render helpers — web port of the pieces of
 * frontend/src/creator/core/projectStore/composition/operations.ts,
 * frontend/src/creator/studio/layers/textLayerFit.ts,
 * modules/thryft-media-export/src/imageResources.ts and
 * frontend/src/creator/export/renderedViewDocument.ts that the viewer
 * needs: layer ordering, the "media IS the canvas" rule, asset-registry
 * resolution for image/blur backgrounds, and the baked-artifact page
 * substitution.
 */

import {
  LOOK_DEFAULT_BACKGROUND,
  POSTER_DEFAULT_BACKGROUND,
  type CreatorBackground,
  type CreatorDocument,
  type CreatorLayer,
  type CreatorPage,
} from './document';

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

export function getVisibleLayersSorted(page: CreatorPage): CreatorLayer[] {
  return page.layers
    .filter((l) => !l.hidden)
    .sort((a, b) => a.zIndex - b.zIndex);
}

/** Whether the layer's contents scale with layer.scale via the outer
 *  transform rather than via the layer's own box. Draw layers always
 *  do; text layers always do too — the backend export renderer scales
 *  the font by layer.scale, so the canvas must do the same for
 *  preview/export parity (including legacy text that pre-dates
 *  authored typography). */
export function layerScalesContent(layer: CreatorLayer): boolean {
  return layer.type === 'draw' || layer.type === 'text';
}

/** Resolve an asset-registry reference to a URI; passes plain URIs
 *  through unchanged. */
export function resolveAssetUri(
  reference: string,
  registry?: CreatorDocument['assetRegistry'],
): string {
  return registry?.[reference]?.uri ?? reference;
}

const DIRECT_BACKGROUND_URI = /^(?:https?:|file:|content:|data:|ph:|asset:|assets-library:|blob:)/;

/** The URI behind an image/blur canvas background, or undefined when
 *  the background is a color/gradient. Mirrors imageResources.ts. */
export function backgroundImageUri(document: CreatorDocument): string | undefined {
  const background = document.canvas.background;
  if (background.type === 'image') return background.value;
  if (background.type === 'blur' && background.blurAssetId) {
    return resolveAssetUri(background.blurAssetId, document.assetRegistry);
  }
  if (background.type === 'blur' && DIRECT_BACKGROUND_URI.test(background.value)) {
    return background.value;
  }
  return undefined;
}

// ── Rendered-artifact page substitution ────────────────────────────
// renderedViewDocument.ts port. The publish pipeline stores two URLs
// per frame: `media_url` (the canonical artifact — a flattened image
// or an FFmpeg-rendered video with trim/speed/reverse/freeze/curves/
// overlays/filters burned in) and `source_media_url` (the verified
// original upload). The composition document still references the
// *source* media, so a viewer that plays `payload.mediaUri` directly
// would show the unedited source — ignoring every authored edit the
// render pipeline applied.
//
// `pageWithRenderedMedia` rewrites the page so the canvas plays the
// baked artifact as its media layer:
//   - The first visible media layer's payload is replaced with the
//     rendered URL; all baked edit fields are cleared.
//   - Static overlay layers the renderer draws into the artifact
//     (text, draw, gif, decorative, countdown, location, hashtag,
//     adjustment) are dropped — keeping them would double-draw.
//   - Layers that require live behavior keep rendering: interactive
//     stickers (vote, quiz, question, emojiSlider, link, product,
//     look), dynamic data stickers (mention, time, weather), and
//     music. Their baked static copy sits underneath the live layer
//     at the same authored geometry — the live layer covers it.

/** Layer types that must stay live in the viewer — they carry taps,
 *  live data, or audio the baked artifact cannot provide. */
const LIVE_VIEW_LAYER_TYPES = new Set<CreatorLayer['type']>([
  'vote',
  'quiz',
  'question',
  'emojiSlider',
  'link',
  'product',
  'look',
  'music',
  'mention',
  'time',
  'weather',
]);

/**
 * Return a view-mode page whose primary media is the rendered artifact.
 *
 * @param page             The authored page from the stored document.
 * @param renderedUrl      The frame's published `media_url` (baked render).
 * @param renderedMediaType The artifact's media type ('video' for mp4 renders).
 */
export function pageWithRenderedMedia(
  page: CreatorPage,
  renderedUrl: string,
  renderedMediaType: 'image' | 'video',
): CreatorPage {
  let primaryReplaced = false;
  const layers: CreatorLayer[] = [];

  for (const layer of page.layers) {
    if (layer.type === 'media') {
      if (!primaryReplaced && !layer.hidden) {
        primaryReplaced = true;
        layers.push({
          ...layer,
          // The artifact is a full-canvas render — identity geometry.
          x: 0.5,
          y: 0.5,
          width: 1,
          height: 1,
          scale: 1,
          rotation: 0,
          opacity: 1,
          // Every baked behavior must not re-apply.
          keyframes: undefined,
          pin: undefined,
          maskRef: undefined,
          timeRange: undefined,
          clipId: undefined,
          payload: {
            mediaUri: renderedUrl,
            mediaType: renderedMediaType,
            contentFit: 'cover',
            opacity: 1,
          },
        });
      } else {
        // Additional media layers are not baked by the renderer — keep
        // them verbatim so nothing authored is silently dropped.
        layers.push(layer);
      }
      continue;
    }
    if (!layer.hidden && LIVE_VIEW_LAYER_TYPES.has(layer.type)) {
      layers.push(layer);
    }
    // Baked static overlays (text, draw, gif, decorative, countdown,
    // location, hashtag, adjustment) are already in the artifact.
    // Hidden live layers are also dropped — the author hid them.
  }

  return { ...page, layers };
}
