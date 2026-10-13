import type { Listing } from '@/lib/contracts/domain';
import type { MoodboardItemApi } from '@/lib/api/services/social';
import type { MoodboardItemPosition } from '@/lib/data/fixtures-content';

/** Canvas identity belongs to the saved row, independently of its source. */
export interface MoodboardCanvasObject {
  id: string;
  listingId?: string;
  listing?: Listing;
  kind: 'listing' | 'look' | 'image' | 'video';
  title: string;
  imageUri: string;
  videoUri?: string;
  href?: string;
  aspectRatio: number;
  position?: MoodboardItemPosition;
  unavailable?: boolean;
}

export function mapMoodboardCanvasObjects(
  rows: MoodboardItemApi[],
  listings: Listing[],
): MoodboardCanvasObject[] {
  const byId = new Map(listings.map((listing) => [listing.id, listing]));
  const seen = new Set<string>();
  return rows.flatMap((row): MoodboardCanvasObject[] => {
    if (!row.id || seen.has(row.id)) return [];
    seen.add(row.id);
    const listing = row.listingId ? byId.get(row.listingId) : undefined;
    const kind = row.listingId ? 'listing' : row.sourceLookId ? 'look'
      : row.mediaType === 'video' ? 'video' : 'image';
    const ratio = listing?.mediaAspectRatio ?? row.aspectRatio;
    return [{
      id: row.id,
      listingId: row.listingId || undefined,
      listing,
      kind,
      title: listing?.title || row.title?.trim() || row.caption?.trim() ||
        (kind === 'listing' ? 'Unavailable listing' : kind === 'look' ? 'Saved Look'
          : kind === 'video' ? 'Saved video' : 'Saved photo'),
      imageUri: listing?.images[0] || row.imageUri || '',
      videoUri: row.videoUri || undefined,
      href: listing ? `/item/${encodeURIComponent(listing.id)}`
        : row.sourceLookId ? `/look/${encodeURIComponent(row.sourceLookId)}` : undefined,
      aspectRatio: Number.isFinite(ratio) && ratio > 0 ? ratio : 1,
      position: row.position,
      unavailable: kind === 'listing' && !listing,
    }];
  });
}
