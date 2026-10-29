import { getDrawingEmojiArtwork } from './drawingEmojiArtwork';
import { hashtagChipText, locationChipText, timeChipText, linkChipText } from './stickerChipGeometry';
import { countdownCardLabel, emojiSliderCardTexts, mentionCardTexts, musicCardTexts, questionCardTexts, quizCardTexts, voteCardTexts, weatherCardTexts } from './stickerCardGeometry';

export interface ImageResourceLayer {
  id: string;
  type: string;
  hidden: boolean;
  opacity: number;
  maskRef?: string;
  payload: { mediaUri?: string; mediaType?: string; opacity?: number; [key: string]: unknown };
}

export interface ImageResourceDocument {
  canvas: { background: { type: string; value: string; blurAssetId?: string } };
  assetRegistry?: Record<string, { uri: string }>;
}

/** The visible authored objects a static render cannot draw. Unsupported
 * stickers/adjustment layers use the server renderer, never a partial PNG.
 *
 * This list is the single answer behind both questions this file gets asked:
 * the boolean a surface checks before it offers an export, and the reason a
 * render refuses. Splitting them into two predicates is how a surface offers
 * an export the renderer then refuses. */
export function unsupportedStaticLayers(layers: ImageResourceLayer[]): ImageResourceLayer[] {
  return layers.filter((layer) => {
    if (layer.hidden || layer.opacity <= 0 || (layer.payload.opacity ?? 1) <= 0) return false;
    if (layer.maskRef && layer.type !== 'media' && layer.type !== 'gif') return true;
    if (layer.type === 'gif') return !(typeof layer.payload.stillUrl === 'string' && layer.payload.stillUrl.length > 0);
    if (layer.type === 'draw' && Array.isArray(layer.payload.strokes)
      && layer.payload.strokes.some(stroke => stroke?.tool === 'emoji'
        && !getDrawingEmojiArtwork(stroke.emoji ?? '', stroke.emojiArtworkId))) return true;
    // A hashtag pill is a rounded rectangle and one line of text, both of
    // which this renderer can draw; what it cannot draw is a pill with
    // nothing written on it, so that is what is refused.
    if (layer.type === 'hashtag') return hashtagChipText(layer.payload) === null;
    if (layer.type === 'location') return locationChipText(layer.payload) === null;
    // A clock with an unparseable time is not a clock: the preview would
    // print the words "Invalid Date" and the server substitutes its own
    // string. The export declines it and says which kind it refused.
    if (layer.type === 'time') return timeChipText(layer.payload) === null;
    if (layer.type === 'link') return linkChipText(layer.payload) === null;
    // A question card is a frame, a prompt and an input-shaped row: all three
    // are drawable. What is not drawable is a card with no prompt in it -
    // `QuestionPicker.tsx:38` will not create one either.
    if (layer.type === 'question') return questionCardTexts(layer.payload) === null;
    // A poll draws its question, its option chips and the badge beside the
    // question. What cannot be drawn is a poll with no question, or one whose
    // chips are all blank - `parseStickerOptions` drops blank labels on the way
    // to a published frame too (`compositionRenderer.ts:1622-1627`).
    if (layer.type === 'vote') return voteCardTexts(layer.payload) === null;
    // A quiz is a header row and a column of answer rows, all drawable. What is
    // not drawable is a quiz with no question, or one whose option labels are all
    // blank. An emoji the export has no artwork for is refused by the renderer
    // rather than here: a surface must not disable its own save control for
    // something another engine can still draw.
    if (layer.type === 'quiz') return quizCardTexts(layer.payload) === null;
    // The slider needs its question. An end label is optional in the document
    // (`layers.ts:306`) and its absence is drawn, not refused.
    if (layer.type === 'emojiSlider') return emojiSliderCardTexts(layer.payload) === null;
    // A weather sticker is a glyph beside a temperature and a condition, with the
    // place under them when one was authored: all drawable, and the two lines are
    // ellipsised the way the preview ellipsises them. What is not drawable is a
    // card with nothing to say - no temperature and no condition. The condition
    // glyph itself is refused by the renderer, as with the other card kinds.
    if (layer.type === 'weather') return weatherCardTexts(layer.payload) === null;
    // A mention is a pill with a handle in it, and the handle is the whole of it.
    // What cannot be drawn is a pill that names nobody: the schema requires a
    // username (`layers.ts:263-266`), so this is a payload that never passed one.
    if (layer.type === 'mention') return mentionCardTexts(layer.payload) === null;
    // A music sticker is a tile, a track name, an artist when there is one, and a
    // play affordance - all drawable, with the artwork the document carries inside
    // the tile and the bronze note tile the preview falls back to when it does not.
    // What is not drawable is a sticker with no track: the schema requires a name
    // (`layers.ts:423`), and the published renderer substitutes the word "Track"
    // for one that has none (`compositionRenderer.ts:2024`).
    if (layer.type === 'music') return musicCardTexts(layer.payload) === null;
    // A look is a pill whose caption always says something — the component falls back
    // to 'View look' (`LookLayerContent.tsx:17`) and so does the published frame
    // (`compositionRenderer.ts:2176`). A product is whichever of its three shapes the
    // payload describes, and every one of them has a fallback word to draw
    // (`ProductLayerContent.tsx:40,87`). Neither is refused for having nothing to say,
    // because neither ever has nothing to say. What a product cannot draw is a photo it
    // cannot read, and that is a resource failure, not a capability one.
    if (layer.type === 'look' || layer.type === 'product') return false;
    // A countdown bakes the interval remaining when it is rendered, the same
    // value a published frame bakes; a card with no label is not a card. The
    // readout is not asked about here, because that question needs a clock.
    if (layer.type === 'countdown') return countdownCardLabel(layer.payload) === null;
    return !(['media', 'text', 'decorative', 'draw'].includes(layer.type)
      && (layer.type !== 'media' || layer.payload.mediaType !== 'video'));
  });
}

export function canRenderStaticLayers(layers: ImageResourceLayer[]): boolean {
  return unsupportedStaticLayers(layers).length === 0;
}

export interface ExportImageResource {
  key: string;
  uri: string;
  // `artwork` is a sticker's own image - an album cover inside a music tile - as
  // distinct from the frame's media and background, because the message a person
  // gets when it fails is about the cover, not about their photo.
  role: 'background' | 'media' | 'mask' | 'artwork';
}

export class ImageExportResourceError extends Error {
  constructor(public readonly role: ExportImageResource['role']) {
    super(`The ${role} could not be loaded for export. Try again after it finishes loading.`);
    this.name = 'ImageExportResourceError';
  }
}

/** Why the static renderer declines a composition, named at the point it
 * declines it. Both messages are the ones this file has always thrown — the
 * change is that a caller can tell the two apart instead of matching a
 * sentence, and can say which of them happened.
 *
 * `layerTypes` carries the layer types the refusal was about, because the
 * caller is the surface that has to explain the refusal to a person and this
 * module is not the place that knows what a layer is called. */
export type ImageExportCapabilityCause = 'unsupported_layers' | 'video_frame';

export class ImageExportCapabilityError extends Error {
  constructor(
    public readonly cause: ImageExportCapabilityCause,
    public readonly layerTypes: readonly string[] = [],
  ) {
    super(cause === 'video_frame'
      ? 'A video frame requires the native video export pipeline.'
      : 'This composition needs the full export renderer. Its layers have been preserved.');
    this.name = 'ImageExportCapabilityError';
  }
}

export function resolveAssetUri(reference: string, registry?: ImageResourceDocument['assetRegistry']): string {
  return registry?.[reference]?.uri ?? reference;
}

export function backgroundImageUri(document: ImageResourceDocument): string | undefined {
  const background = document.canvas.background;
  if (background.type === 'image') return background.value;
  if (background.type === 'blur' && background.blurAssetId) {
    return resolveAssetUri(background.blurAssetId, document.assetRegistry);
  }
  if (background.type === 'blur' && /^(?:https?:|file:|content:|data:|ph:|asset:|assets-library:)/.test(background.value)) {
    return background.value;
  }
  return undefined;
}

/** Every visible media source and mask must decode before rendering begins. */
export function collectImageResources(document: ImageResourceDocument, layers: ImageResourceLayer[]): ExportImageResource[] {
  const refused = unsupportedStaticLayers(layers);
  if (refused.length > 0) {
    throw new ImageExportCapabilityError('unsupported_layers', refused.map((layer) => layer.type));
  }
  const resources: ExportImageResource[] = [];
  const background = document.canvas.background;
  if (background.type === 'image' || background.type === 'blur') {
    const uri = backgroundImageUri(document);
    if (!uri) throw new ImageExportResourceError('background');
    resources.push({ key: 'background', role: 'background', uri });
  }
  for (const layer of layers) {
    if (layer.hidden || layer.opacity <= 0) continue;
    if (layer.type === 'media') {
      if ((layer.payload.opacity ?? 1) <= 0) continue;
      if (layer.payload.mediaType === 'video') {
        throw new ImageExportCapabilityError('video_frame', [layer.type]);
      }
      if (!layer.payload.mediaUri) throw new ImageExportResourceError('media');
      resources.push({ key: `media:${layer.id}`, role: 'media', uri: layer.payload.mediaUri });
      if (layer.maskRef) resources.push({ key: `mask:${layer.id}`, role: 'mask',
        uri: resolveAssetUri(layer.maskRef, document.assetRegistry) });
      // Green-screen backdrop — the chroma-key recipe composites it under
      // the keyed media, so it decodes with the frame's other images; a
      // missing backdrop fails the export rather than dropping the recipe.
      const greenScreen = layer.payload.greenScreen;
      if (greenScreen && typeof greenScreen === 'object') {
        const bgUri = (greenScreen as { backgroundUri?: unknown }).backgroundUri;
        if (typeof bgUri === 'string' && bgUri.length > 0) {
          resources.push({ key: `greenScreenBg:${layer.id}`, role: 'media',
            uri: resolveAssetUri(bgUri, document.assetRegistry) });
        }
      }
    } else if (layer.type === 'gif') {
      resources.push({ key: `media:${layer.id}`, role: 'media', uri: layer.payload.stillUrl as string });
      if (layer.maskRef) resources.push({ key: `mask:${layer.id}`, role: 'mask',
        uri: resolveAssetUri(layer.maskRef, document.assetRegistry) });
    } else if (layer.type === 'music') {
      // The album cover is collected with every other image so it is decoded
      // before the frame is painted, and a cover that cannot be read stops the
      // save instead of quietly becoming the note tile the author did not ask for.
      const artwork = layer.payload.artworkUrl;
      if (typeof artwork === 'string' && artwork.length > 0) {
        resources.push({ key: `artwork:${layer.id}`, role: 'artwork',
          uri: resolveAssetUri(artwork, document.assetRegistry) });
      }
    } else if (layer.type === 'product') {
      // A listing photo is the author's own upload, resolved through the document's
      // asset registry exactly as a media layer's is, and it carries the same
      // meaning when it fails: a photo of theirs is no longer on this device. A
      // look's snapshot is deliberately not collected: no renderer paints a look as
      // an image (`LookLayerContent.tsx:13-19` draws the pill, and
      // `compositionRenderer.ts:2175-2179` draws the pill), so the export does not
      // fetch bytes it would throw away.
      const snapshot = layer.payload.snapshotImageUrl;
      if (typeof snapshot === 'string' && snapshot.length > 0) {
        resources.push({ key: `media:${layer.id}`, role: 'media',
          uri: resolveAssetUri(snapshot, document.assetRegistry) });
      }
    }
  }
  return resources;
}

/** Decode each URI once, keeping peak decode work bounded and failure atomic. */
export async function loadImageResources<T>(
  requests: ExportImageResource[],
  decode: (uri: string) => Promise<T | null>,
  dispose: (image: T) => void,
): Promise<Map<string, T>> {
  const decoded = new Map<string, T>();
  const result = new Map<string, T>();
  try {
    for (const request of requests) {
      let image = decoded.get(request.uri);
      if (!image) {
        try { image = await decode(request.uri) ?? undefined; } catch { throw new ImageExportResourceError(request.role); }
        if (!image) throw new ImageExportResourceError(request.role);
        decoded.set(request.uri, image);
      }
      result.set(request.key, image);
    }
    return result;
  } catch (error) {
    for (const image of decoded.values()) dispose(image);
    throw error;
  }
}

export function releaseImageResources<T>(images: Map<string, T>, dispose: (image: T) => void): void {
  for (const image of new Set(images.values())) dispose(image);
}
