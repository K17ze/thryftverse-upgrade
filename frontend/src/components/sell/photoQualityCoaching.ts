/**
 * Server-stated photo-quality coaching — the composer's honest slice of what
 * eBay's imageguidance family does, built from real facts instead of inference.
 *
 * The verdict is a minimum-resolution floor over REAL pixel dimensions, and
 * nothing else: no blur metric, no lighting model, no fabricated "AI" score.
 * Two real sources exist per photo, in strict preference order:
 *
 *   1. The upload queue's confirmed geometry (`UploadQueueItem.mediaWidth /
 *      mediaHeight`) — dimensions the server measured from the bytes it
 *      actually stored (`media_assets.width/height`, sharp-decoded after EXIF
 *      orientation). The bytes on the origin are the truth about a sold photo.
 *   2. The picker's measured dimensions (`ListingMediaDraftItem.width/height`,
 *      from expo-image-picker's asset metadata) — real pixels at pick time for
 *      camera captures that haven't been confirmed yet.
 *
 * Fail-closed (§37.5): a photo with neither source measured contributes
 * NOTHING — it is neither counted as low-resolution nor as fine. No facts, no
 * verdict line. The floor itself comes from the server-stated media spec
 * (`coachingMinImageShortSide`), so the number the seller reads is the number
 * the API states, not a constant smuggled into copy.
 */
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';

/** The queue-side geometry slice this module reads (UploadQueueItem shape). */
export interface QueueGeometrySlice {
  id: string;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
}

function finitePositive(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : null;
}

/**
 * Counts the photos whose real measured short side falls under the coaching
 * floor. Photos that are videos, or whose dimensions are unknown from both
 * real sources, are excluded from the count entirely — they can produce no
 * verdict, so they must not inflate the line ("N photos low resolution" that
 * quietly included unmeasured ones would be the lie this module exists to
 * avoid).
 */
export function countLowResolutionPhotos(
  items: readonly ListingMediaDraftItem[],
  queueGeometry: readonly QueueGeometrySlice[],
  floorPx: number,
): number {
  if (!Number.isFinite(floorPx) || floorPx <= 0) return 0;

  const serverGeometry = new Map<string, QueueGeometrySlice>();
  for (const q of queueGeometry) serverGeometry.set(q.id, q);

  let low = 0;
  for (const item of items) {
    if (item.kind !== 'image') continue;
    const server = serverGeometry.get(item.id);
    const width = finitePositive(server?.mediaWidth) ?? finitePositive(item.width);
    const height = finitePositive(server?.mediaHeight) ?? finitePositive(item.height);
    if (width === null || height === null) continue; // no real facts → no verdict
    if (Math.min(width, height) < floorPx) low += 1;
  }
  return low;
}