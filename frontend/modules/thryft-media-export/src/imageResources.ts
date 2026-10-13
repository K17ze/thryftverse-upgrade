import { getDrawingEmojiArtwork } from './drawingEmojiArtwork';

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

/** A static export must include every visible authored object. Unsupported
 * stickers/adjustment layers use the server renderer, never a partial PNG. */
export function canRenderStaticLayers(layers: ImageResourceLayer[]): boolean {
  return layers.every((layer) => {
    if (layer.hidden || layer.opacity <= 0 || (layer.payload.opacity ?? 1) <= 0) return true;
    if (layer.maskRef && layer.type !== 'media' && layer.type !== 'gif') return false;
    if (layer.type === 'gif') return typeof layer.payload.stillUrl === 'string' && layer.payload.stillUrl.length > 0;
    if (layer.type === 'draw' && Array.isArray(layer.payload.strokes)
      && layer.payload.strokes.some(stroke => stroke?.tool === 'emoji'
        && !getDrawingEmojiArtwork(stroke.emoji ?? '', stroke.emojiArtworkId))) return false;
    return ['media', 'text', 'decorative', 'draw'].includes(layer.type)
      && (layer.type !== 'media' || layer.payload.mediaType !== 'video');
  });
}

export interface ExportImageResource {
  key: string;
  uri: string;
  role: 'background' | 'media' | 'mask';
}

export class ImageExportResourceError extends Error {
  constructor(public readonly role: ExportImageResource['role']) {
    super(`The ${role} could not be loaded for export. Try again after it finishes loading.`);
    this.name = 'ImageExportResourceError';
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
  if (!canRenderStaticLayers(layers)) {
    throw new Error('This composition needs the full export renderer. Its layers have been preserved.');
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
        throw new Error('A video frame requires the native video export pipeline.');
      }
      if (!layer.payload.mediaUri) throw new ImageExportResourceError('media');
      resources.push({ key: `media:${layer.id}`, role: 'media', uri: layer.payload.mediaUri });
      if (layer.maskRef) resources.push({ key: `mask:${layer.id}`, role: 'mask',
        uri: resolveAssetUri(layer.maskRef, document.assetRegistry) });
    } else if (layer.type === 'gif') {
      resources.push({ key: `media:${layer.id}`, role: 'media', uri: layer.payload.stillUrl as string });
      if (layer.maskRef) resources.push({ key: `mask:${layer.id}`, role: 'mask',
        uri: resolveAssetUri(layer.maskRef, document.assetRegistry) });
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
