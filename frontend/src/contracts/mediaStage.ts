/**
 * Media Stage Contract — the normalized media descriptor every full-size
 * media presentation in the app consumes (product detail, auction lot,
 * co-own dossier, returns attachment, order evidence, chat media, listing
 * preview).
 *
 * Before this contract existed, the fullscreen media engine was typed to
 * `ProductMediaItem` — a product-detail view-model type — so every other
 * department either borrowed that view model or grew its own viewer. That
 * is how three independent zoom/pinch/pan implementations appeared
 * (`components/ImageViewer`, `screens/ChatMediaPreviewScreen`,
 * `components/product/FullscreenMediaViewer`) with different capability
 * levels: only the PDP one had placeholder rendering, per-frame failure +
 * retry, alt-text announcement and pager/zoom arbitration.
 *
 * The owner of media *presentation* is this contract, not a screen view
 * model. `ProductMediaItem` is now an extension of it (see
 * `platform/product/productDetailViewModel.ts`), so the commerce path
 * keeps its extra fields while sharing one presentation contract.
 *
 * Field truth rules (AGENTS.md §11, §15, §37.5):
 * - every field here is server-supplied or caller-supplied; nothing is
 *   inferred or defaulted. A missing `blurhash`/`lqip` means "no
 *   placeholder exists", never "use a grey block".
 * - `kind` decides the renderer. URI-suffix detection is only ever a
 *   fallback when no contract record exists, because opaque delivery URLs
 *   (signed S3/MinIO) carry no extension.
 * - `derivatives` is an image ladder. A video record's ladder is never
 *   passed through.
 */

import type { ListingMediaDerivative, ListingMediaRecord } from './listingMedia';
import { findListingMediaRecord, isVideoUri } from '../utils/media';

export type MediaStageKind = 'image' | 'video';
/**
 * `contain` is the object-safe default: a garment, shoe or watch is shown
 * whole. `cover` is only correct when the caller owns crop truth
 * (an authored `focalPoint` or a square-cropped poster).
 */
export type MediaStageFit = 'contain' | 'cover';

/** One media frame in a stage, with the pipeline truth needed to render it well. */
export interface MediaStageItem {
  /** Stable media identity. A signed or rotating delivery URL must carry one,
   *  otherwise paging identity, retry state and zoom state follow the URL
   *  instead of the media. */
  id?: string;
  uri: string;
  kind: MediaStageKind;
  fit?: MediaStageFit;
  /** Video poster frame. Null when the pipeline has not produced one. */
  posterUri?: string | null;
  /** Alt text supplied by the record's author. Null means nothing is said. */
  altText?: string | null;
  /** Normalized (0–1) art-direction anchor; null when unset. */
  focalPoint?: { x: number; y: number } | null;
  /** Decodable BlurHash placeholder; null when none exists. */
  blurhash?: string | null;
  /** 20px blurred-JPEG data URI, used only when no blurhash exists. */
  lqip?: string | null;
  /** Pre-rendered rendition ladder (images only). */
  derivatives?: ListingMediaDerivative[];
}

/** Presentation-level identity: the media, not the URL that carries it. */
export function mediaStageKey(item: MediaStageItem): string {
  return item.id ? `id:${item.id}` : `uri:${item.uri}`;
}

/** Per-page identity used for zoom locks, which belong to a page instance. */
export function mediaStagePageKey(item: MediaStageItem, index: number): string {
  return item.id ? mediaStageKey(item) : JSON.stringify([mediaStageKey(item), index]);
}

interface MediaStageListingSource {
  /** Published image order as the listing carries it. */
  images?: readonly string[] | null;
  /** Canonical media records for the same listing, when the read supplied them. */
  media?: readonly ListingMediaRecord[] | null;
}

/**
 * Build a stage from a listing row.
 *
 * Ordering follows the published `images[]` sequence (the seller's order is
 * the customer's order); a record is matched to its URI so the frame renders
 * with its own placeholder, ladder and focal point. Rows whose record says
 * `kind: 'video'` are dropped unless `includeVideo` is requested — extension
 * sniffing alone cannot identify a signed video URL.
 */
export function mediaStageFromListing(
  source: MediaStageListingSource,
  options: { includeVideo?: boolean; altTextFor?: (index: number, uri: string) => string | undefined } = {},
): MediaStageItem[] {
  const images = source.images ?? [];
  const media = source.media ?? [];
  const seen = new Set<string>();
  const items: MediaStageItem[] = [];

  for (const uri of images) {
    if (typeof uri !== 'string' || !uri.trim()) continue;
    const record = findListingMediaRecord(media, uri);
    if (record && (seen.has(record.uri) || seen.has(record.url) || seen.has(uri))) continue;
    const kind = record ? record.kind : (isVideoUri(uri) ? 'video' : 'image');
    if (kind === 'video' && !options.includeVideo) {
      seen.add(uri);
      if (record) { seen.add(record.uri); seen.add(record.url); }
      continue;
    }
    seen.add(uri);
    if (record) { seen.add(record.uri); seen.add(record.url); }
    const index = items.length;
    items.push({
      id: record?.id,
      uri,
      kind,
      fit: 'contain',
      posterUri: record?.poster ?? null,
      altText: options.altTextFor?.(index, uri) ?? null,
      focalPoint: record?.focalPoint ?? null,
      blurhash: record?.blurhash ?? null,
      lqip: record?.lqip ?? null,
      derivatives: kind === 'image' ? record?.derivatives : undefined,
    });
  }

  // A contract can carry a video the flat `images[]` never lists. Include it
  // only when the surface can actually play it.
  if (options.includeVideo) {
    for (const record of media) {
      if (record.kind !== 'video') continue;
      if (seen.has(record.uri) || seen.has(record.url)) continue;
      seen.add(record.uri);
      seen.add(record.url);
      items.push({
        id: record.id,
        uri: record.uri,
        kind: 'video',
        fit: 'contain',
        posterUri: record.poster ?? null,
        altText: options.altTextFor?.(items.length, record.uri) ?? null,
        focalPoint: record.focalPoint ?? null,
      });
    }
  }

  return items;
}

/**
 * Build a stage from bare URIs — chat attachments, order evidence, return
 * photos: rows with no media contract behind them. Fail-closed: no
 * placeholders, no ladder, no focal point, because none was ever supplied.
 */
export function mediaStageFromUris(
  uris: readonly string[] | null | undefined,
  options: {
    kind?: MediaStageKind;
    altText?: string | null;
    /** URLs the API said are video. Signed delivery URLs carry no extension,
     *  so a declared list is the only reliable kind signal here. */
    videoUris?: readonly string[] | null;
  } = {},
): MediaStageItem[] {
  const declaredVideo = new Set(options.videoUris ?? []);
  const seen = new Set<string>();
  const items: MediaStageItem[] = [];
  for (const uri of uris ?? []) {
    if (typeof uri !== 'string' || !uri.trim() || seen.has(uri)) continue;
    seen.add(uri);
    items.push({
      uri,
      kind: options.kind ?? (declaredVideo.has(uri) || isVideoUri(uri) ? 'video' : 'image'),
      fit: 'contain',
      altText: options.altText ?? null,
    });
  }
  return items;
}
