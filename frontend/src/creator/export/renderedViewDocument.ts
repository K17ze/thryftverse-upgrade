/**
 * renderedViewDocument — adapt a stored composition document for viewer
 * playback when the backend baked the page into a rendered artifact.
 *
 * The publish pipeline stores two URLs per frame: `media_url` (the
 * canonical artifact — a flattened image or an FFmpeg-rendered video with
 * trim/speed/reverse/freeze/curves/overlays/filters burned in) and
 * `source_media_url` (the verified original upload). The composition
 * document stored on the story still references the *source* media, so a
 * viewer that plays `payload.mediaUri` directly would show the unedited
 * source — ignoring every authored edit the render pipeline applied.
 *
 * `pageWithRenderedMedia` rewrites the page so the canvas plays the baked
 * artifact as its media layer:
 *
 * - The first visible media layer's payload is replaced with the rendered
 *   URL; all baked edit fields (trim, speed, curve, reverse, freeze,
 *   fades, filters, focal crop) are cleared — re-applying them would
 *   double-apply what the artifact already contains.
 * - Static overlay layers that the renderer draws into the artifact
 *   (text, draw, gif, decorative, location, hashtag, adjustment) are
 *   dropped — keeping them would double-draw.
 * - Layers that require live behavior keep rendering: interactive
 *   stickers (vote, quiz, question, emojiSlider, link, product, look),
 *   dynamic data stickers (mention, time, weather, countdown), and
 *   music. Their baked static copy sits underneath the live layer at the
 *   same authored geometry — the live layer covers it, stays tappable,
 *   and keeps ticking after publish instead of freezing at bake time.
 */
import type { CreatorLayer, CreatorPage } from '../core/projectStore/composition';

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
  'countdown',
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
      } else if (renderedMediaType === 'video') {
        // A video bake can only contain the primary clip — secondary
        // media is never burned into it, so keep the layers verbatim or
        // authored media would be lost from playback entirely.
        layers.push(layer);
      }
      // Image stills bake EVERY visible secondary media layer into the
      // artifact (compositionRenderer composites each one); keeping them
      // here would double-draw the baked copy and double alpha-blend it.
      continue;
    }
    if (!layer.hidden && LIVE_VIEW_LAYER_TYPES.has(layer.type)) {
      layers.push(layer);
    }
    // Baked static overlays (text, draw, gif, decorative, location,
    // hashtag, adjustment) are already in the artifact. Hidden live
    // layers are also dropped — the author hid them; viewers must not
    // see a tappable sticker over the baked frame.
  }

  return { ...page, layers };
}
