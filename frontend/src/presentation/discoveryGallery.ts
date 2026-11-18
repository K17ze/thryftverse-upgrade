import type { ListingMediaDerivative, ListingMediaRecord } from '../contracts/listingMedia';
import { findListingMediaRecord, isVideoUri } from '../utils/media';

export interface DiscoveryPhoto {
  uri: string;
  kind: 'image';
  width?: number;
  height?: number;
  focalPoint?: { x: number; y: number };
  blurhash?: string;
  lqip?: string;
  derivatives?: ListingMediaDerivative[];
}

/** Preserve the listing's published image order, with each image's own metadata.
 * Opaque video URLs must be excluded using the media contract, not extensions alone. */
export function discoveryGallery(source: { images: readonly string[]; media?: readonly ListingMediaRecord[] }): DiscoveryPhoto[] {
  const seen = new Set<string>();
  return source.images.flatMap((uri) => {
    if (typeof uri !== 'string' || !uri.trim() || seen.has(uri)) return [];
    const record = findListingMediaRecord(source.media, uri);
    if (record ? record.kind === 'video' : isVideoUri(uri)) return [];
    // A contract can carry both a delivery URI and a compatibility alias.
    if (record && (seen.has(record.uri) || seen.has(record.url))) return [];
    seen.add(uri);
    if (record) { seen.add(record.uri); seen.add(record.url); }
    return [{ uri, kind: 'image' as const, width: record?.width ?? undefined, height: record?.height ?? undefined,
      focalPoint: record?.focalPoint ?? undefined, blurhash: record?.blurhash ?? undefined,
      lqip: record?.lqip ?? undefined, derivatives: record?.derivatives }];
  });
}
