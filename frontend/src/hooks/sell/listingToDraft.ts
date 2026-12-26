/**
 * listingToDraft.ts — server listing → `DraftListing` resume mapper.
 *
 * A draft saved "to account" (handleSaveDraft → POST /listings with
 * status 'draft') was stranded on every surface that isn't the device
 * that wrote it (R5 §8): the publish resume path only worked through the
 * persisted `sellDraft.serverListingId`/`serverPublication` linkage. This
 * mapper rebuilds that linkage from the listing row itself so an
 * inventory draft row can resume into the Sell composer on any device.
 *
 * Media is restored through `restoreSellDraftMedia` — nothing is
 * fabricated:
 *
 *  - Attachments minted by the publish pipeline use the
 *    `${listingId}_att_<assetId>` grammar (listingPublication
 *    makeAttachmentId). The asset id is recovered by stripping the
 *    prefix, the real id goes into `serverPublication.attachedAssetIds`,
 *    and the item survives as a vouched remote/uploaded record — so
 *    `buildServerPatch`'s attId() projects it back to the SAME
 *    attachment id for `attachmentOrder`/`removedAttachmentIds`. Real
 *    round-trip, zero invented ids.
 *  - Records minted by any other writer (the `_media_` edit-save path,
 *    server-side clones, bare `images[]` fallbacks) cannot be re-keyed
 *    into that grammar. `restoreSellDraftMedia` drops them and counts
 *    `droppedRemote` rather than emitting a manifest id that would not
 *    match a real server attachment. No mediaId is ever invented.
 *  - Any non-remote URI on a server record is treated like every
 *    unvouched local: marked needs-reupload so publish re-uploads the
 *    bytes instead of trusting a stale claim.
 */

import type { DraftListing } from '../../store/useStore';
import type { ListingApiItem } from '../../services/listingsApi';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import type { PublicationContext } from '../../services/listingPublication';
import type { ListingAttributes } from '../../services/categoryAttributes';
import { makeStableId } from '../../utils/createStableId';
import { shippingCostMinorToText } from '../../components/sell/shippingOptionsModel';
import { derivePhotosFromMediaItems, restoreSellDraftMedia } from './listingDraftModel';

/** listingPublication.makeAttachmentId: `${listingId}_att_${assetId}`. */
const ATTACHMENT_ID_PREFIX = '_att_';

export interface ListingToDraftResult {
  draft: DraftListing;
  /** Restored items whose bytes must be re-uploaded at publish time. */
  needsReupload: number;
  /** Remote records dropped because no server-vouched linkage exists —
   *  they can neither be re-uploaded nor attached. */
  droppedRemote: number;
}

/**
 * Map a server listing row onto a resumable sell draft. The caller does
 * `clearSellDraft()` + `updateSellDraft(result.draft)` + `navigate('Sell')`
 * — `serverRecoveryContext` in the publish pipeline then reuses
 * `serverListingId`/`serverPublication` so Publish PATCHes the SAME row
 * to 'active' instead of creating a twin draft.
 */
export function listingToDraftResult(listing: ListingApiItem): ListingToDraftResult {
  const records = listing.media ?? [];
  const attachPrefix = `${listing.id}${ATTACHMENT_ID_PREFIX}`;

  const rawItems: ListingMediaDraftItem[] = [];
  const attachedAssetIds: string[] = [];
  const uploadedMediaByAssetId: Record<string, string> = {};

  for (const rec of records) {
    const uri = rec.url || rec.uri;
    if (!uri) continue;
    // Recover the original client asset id only when the attachment id
    // carries the publish grammar — everything else keeps its real id and
    // is left unvouched so the honest drop path counts it.
    const assetId = rec.id.startsWith(attachPrefix) ? rec.id.slice(attachPrefix.length) : null;
    if (assetId) {
      attachedAssetIds.push(assetId);
      uploadedMediaByAssetId[assetId] = uri;
    }
    rawItems.push({
      id: assetId ?? rec.id,
      mediaId: rec.id,
      uri,
      kind: rec.kind === 'video' ? 'video' : 'image',
      source: 'remote',
      status: 'uploaded',
      publicUrl: uri,
      width: rec.width ?? undefined,
      height: rec.height ?? undefined,
      focalPoint: rec.focalPoint ?? undefined,
      blurhash: rec.blurhash ?? null,
      posterUrl: rec.poster ?? null,
    });
  }

  // Listings fetched without the canonical media projection carry only
  // bare URLs — unvouched by definition (no attachment ids to key), so
  // every one of them restores through the dropped/needs-reupload path.
  const fallbackPhotos = rawItems.length === 0
    ? (listing.images?.length ? listing.images : (listing.imageUrl ? [listing.imageUrl] : undefined))
    : undefined;

  const serverPublication: PublicationContext = {
    clientPublicationId: makeStableId('pub'),
    mode: 'sell_now',
    stage: 'completed',
    listingId: listing.id,
    listingCreated: true,
    offlineQueued: false,
    uploadedMediaByAssetId,
    // Finalization ids are deliberately absent — they cannot be
    // reconstructed from a listing row, and faking one would let the
    // attach stage mint a real attachment against an unverified upload.
    uploadedFinalizationByAssetId: {},
    attachedAssetIds,
    coverImageUrl: listing.imageUrl ?? records[0]?.url ?? records[0]?.uri ?? undefined,
    listingStatus: listing.status,
  };

  const restored = restoreSellDraftMedia({
    mediaDraftItems: rawItems.length > 0 ? rawItems : undefined,
    photos: fallbackPhotos,
    serverPublication,
  });

  const draft: DraftListing = {
    title: listing.title,
    description: listing.description,
    price: String(listing.priceGbp),
    originalPrice: listing.originalPriceGbp != null ? String(listing.originalPriceGbp) : undefined,
    // readSellDraft normalizes display names to taxonomy node ids at
    // restore — the stored value is carried verbatim either way.
    categoryId: listing.category ?? undefined,
    subcategoryId: listing.subcategory ?? undefined,
    brand: listing.brand ?? undefined,
    size: listing.size ?? undefined,
    condition: listing.condition ?? undefined,
    minOfferPct: listing.minOfferPct != null ? String(listing.minOfferPct) : undefined,
    acceptsOffers: listing.acceptsOffers ?? undefined,
    sustainabilityTags: listing.sustainabilityTags?.length ? [...listing.sustainabilityTags] : undefined,
    // The sustainability inputs round-trip through the server draft too — a
    // restored draft re-shows the material/weight the row holds, never a
    // fabricated empty string (absent/null hydrates empty).
    materialComposition: listing.materialComposition ?? undefined,
    weightKg: listing.weightKg != null ? String(listing.weightKg) : undefined,
    listingMode: 'sell_now',
    shippingMethod: listing.shippingMethod === 'express' ? 'express' : listing.shippingMethod === 'standard' ? 'standard' : undefined,
    shippingPayer: listing.shippingPayer === 'buyer' ? 'buyer' : listing.shippingPayer === 'seller' ? 'seller' : undefined,
    // Declared postage (migration 424) — minor units back to the pounds the
    // input shows; an undeclared row hydrates empty, never "0".
    shippingCostText: shippingCostMinorToText(listing.shippingCostMinor),
    mediaDraftItems: restored.items,
    photos: derivePhotosFromMediaItems(restored.items),
    serverListingId: listing.id,
    serverPublication,
  };
  // FE1 adds DraftListing.attributes — write through a widened cast so
  // this compiles on both sides of that merge, and only when the server
  // row actually carries specifics.
  if (listing.attributes && typeof listing.attributes === 'object') {
    (draft as DraftListing & { attributes?: ListingAttributes }).attributes = listing.attributes;
  }

  return { draft, needsReupload: restored.needsReupload, droppedRemote: restored.droppedRemote };
}

/** Shorthand for callers that only need the draft patch. */
export function listingToDraft(listing: ListingApiItem): DraftListing {
  return listingToDraftResult(listing).draft;
}
