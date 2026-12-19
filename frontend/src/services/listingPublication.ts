import { MediaUploadQueue } from './mediaUploadQueue';
import { createListingOnApi, createListingImageOnApi, type ListingCreateBody, type ListingReturnPolicyInput, type ListingShippingOptionsInput } from './listingsApi';
import { ListingMediaDraftItem } from '../utils/mediaUploadAsset';
import { makeStableId } from '../utils/createStableId';
import { ApiRequestError, isRecord, parseApiError } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE } from '../lib/offlineQueue';

export type PublicationStage =
  | 'uploading_media'
  | 'creating_listing'
  | 'attaching_media'
  | 'completed'
  | 'failed_recoverable';

export interface PublicationContext {
  clientPublicationId: string;
  mode: 'sell_now' | 'auction';
  stage: PublicationStage;
  /** Client-generated listing id. Reserved before the first create attempt so
   *  retries reuse it: the create body is byte-identical, the offline queue
   *  dedupes by url+method+body, and the backend upserts listings by id. */
  listingId?: string;
  /** Server confirmed the listing row exists. False after an offline-queued
   *  or failed create — the id is reserved but the listing is NOT created. */
  listingCreated: boolean;
  /** True when the latest failure was a write queued for offline replay. */
  offlineQueued: boolean;
  uploadedMediaByAssetId: Record<string, string>;
  uploadedFinalizationByAssetId: Record<string, string>;
  attachedAssetIds: string[];
  coverImageUrl?: string;
  /** The status the create response committed — 'risk_pending' when the
   *  publish was held by risk/moderation, so callers render an honest
   *  "under review" state instead of claiming "live". */
  listingStatus?: string;
  lastError?: string;
}

export interface PublicationInput {
  mode: 'sell_now' | 'auction';
  mediaDraftItems: ListingMediaDraftItem[];
  title: string;
  description: string;
  priceGbp: number;
  category?: string;
  subcategory?: string;
  brand?: string;
  size?: string;
  condition?: string;
  originalPriceGbp?: number;
  shippingMethod?: string;
  shippingPayer?: string;
  /** The structured delivery contract (listings.shipping_options JSONB,
   *  migration 395) assembled from the seller's stated facts. Omitted while
   *  the required choices are missing — a partially-declared contract must not
   *  reach the row, because this JSONB is what the item page advertises. */
  shippingOptions?: ListingShippingOptionsInput;
  /** The seller's own return terms (listings.return_policy JSONB). null means
   *  the seller never touched returns: the listing keeps the platform's policy,
   *  so no column is written. A refusal is the complete value `{accepted:false}`. */
  returnPolicy?: ListingReturnPolicyInput | null;
  /** Seller-declared offer floor (% of list price) — POST /listings accepts
   *  it; omitting it must never fabricate a floor. */
  minOfferPct?: number | null;
  /** Seller offer opt-out — false closes the Make-offer path. Omitted =
   *  platform default (accepting); never synthesised. */
  acceptsOffers?: boolean;
  sustainabilityTags?: string[];
  /** Sustainability inputs — real listings columns. */
  materialComposition?: string;
  weightKg?: number;
  /** Structured per-category attributes (R30/R31 registry-validated). */
  attributes?: Record<string, string | number | boolean>;
  /** Seller-chosen go-live instant (ISO-8601) — the GAP `scheduledAt`
   *  create field (migration 395 + activation sweep). Omitted = publish
   *  immediately; the server lands 'scheduled' when the instant is set. */
  scheduledAt?: string;
  /** Status requested on create — 'active' (default) for publish, 'draft'
   *  for server-side draft saves. The committed status can still differ
   *  (e.g. 'risk_pending'); the response status is authoritative. */
  targetStatus?: 'active' | 'draft';
  /** Drafts may legitimately have no media — a create with no photos is
   *  valid while status stays 'draft'. Publish keeps requiring a verified
   *  cover. Only honoured when `targetStatus === 'draft'`. */
  allowNoMedia?: boolean;
  sellerId: string;
  existingRecovery?: PublicationContext | null;
  onStageChange?: (stage: PublicationStage) => void;
}

export interface PublicationResult {
  ok: boolean;
  listingId?: string;
  /** Server-committed listing status (when the create round-trip ran). */
  status?: string;
  error?: string;
  context: PublicationContext;
}

function generateClientPublicationId(): string {
  return makeStableId('pub');
}

function isLocalUri(uri: string): boolean {
  return (
    uri.startsWith('file://') ||
    uri.startsWith('content://') ||
    uri.startsWith('ph://') ||
    uri.startsWith('assets-library://')
  );
}

function makeAttachmentId(listingId: string, assetId: string): string {
  return `${listingId}_att_${assetId}`;
}

function isOfflineQueuedError(e: unknown): boolean {
  return (
    e instanceof ApiRequestError &&
    isRecord(e.details) &&
    e.details.code === OFFLINE_WRITE_QUEUED_CODE
  );
}

/**
 * Whether a persisted local URI can still be read at publish time.
 *
 * A picked URI can die between pick and publish: Android `content://`
 * grants expire with the process, and cache files can be evicted. The
 * upload then fails on an unreadable source and every retry re-adds the
 * same dead URI — a loop with generic "N upload(s) failed" copy. This
 * check runs BEFORE queueing so a verified-dead URI never burns an upload
 * attempt, and the failure copy can state the truth (the media is gone;
 * the seller must pick it again).
 *
 * Fail-closed on the verdict, fail-open on the check: only a `file://`
 * URI that the filesystem confirms absent is 'dead'. `content://` /
 * `ph://` URIs have no cheap verification here, and any error in the
 * check itself yields 'unknown' — a live draft is never told its photos
 * are gone because a stat call hiccuped.
 *
 * `expo-file-system/legacy` is imported lazily on purpose: this module
 * sits on test module graphs that do not mock the native bridge, and a
 * failed import degrades to 'unknown' (the pre-check behaviour) instead
 * of breaking every importer.
 */
async function checkLocalUriReadability(uri: string): Promise<'readable' | 'dead' | 'unknown'> {
  if (!isLocalUri(uri)) return 'readable';
  if (!uri.startsWith('file://')) return 'unknown';
  try {
    const FileSystem = await import('expo-file-system/legacy');
    // Legacy expo-file-system has no existsAsync; getInfoAsync().exists is
    // the repo-wide probe (same call creator/core/upload uses).
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists ? 'readable' : 'dead';
  } catch {
    return 'unknown';
  }
}

/**
 * Build resolved media from the queue result map, reading live queue state
 * rather than stale React closures.
 */
function buildResolvedMedia(
  mediaDraftItems: ListingMediaDraftItem[],
  queue: MediaUploadQueue
): ListingMediaDraftItem[] {
  const resultMap = queue.getResultMap();
  return mediaDraftItems.map((m) => {
    if (m.source !== 'local') return m;
    const res = resultMap.get(m.id);
    if (!res) return m;
    return {
      ...m,
      status: res.state === 'uploaded' ? 'uploaded' : res.state === 'failed' ? 'failed' : m.status,
      publicUrl: res.publicUrl || m.publicUrl,
      error: res.error || m.error,
      // Processor-measured values win over client-declared ones — the
      // pipeline's dims are post-EXIF-orientation and its blurhash is the
      // real decodable hash.
      blurhash: res.blurhash ?? m.blurhash,
      width: res.mediaWidth ?? m.width,
      height: res.mediaHeight ?? m.height,
    };
  });
}

/**
 * Unified recoverable publication orchestrator for fixed-price and auction flows.
 *
 * Order of operations: upload ALL media first, then create the listing with
 * the verified cover, then attach the remaining media. A failure after the
 * listing was created is recoverable and idempotent — the caller retries with
 * the returned context, the listing is not recreated, and only the missing
 * attachments are sent.
 */
export async function executePublication(
  input: PublicationInput,
  queue: MediaUploadQueue
): Promise<PublicationResult> {
  const ctx: PublicationContext = {
    clientPublicationId: input.existingRecovery?.clientPublicationId ?? generateClientPublicationId(),
    mode: input.mode,
    stage: 'uploading_media',
    listingId: input.existingRecovery?.listingId,
    listingCreated: input.existingRecovery?.listingCreated ?? false,
    offlineQueued: false,
    uploadedMediaByAssetId: { ...(input.existingRecovery?.uploadedMediaByAssetId ?? {}) },
    uploadedFinalizationByAssetId: {
      ...(input.existingRecovery?.uploadedFinalizationByAssetId ?? {}),
    },
    attachedAssetIds: [...(input.existingRecovery?.attachedAssetIds ?? [])],
    coverImageUrl: input.existingRecovery?.coverImageUrl,
    // The committed status MUST survive a resume: the persisted recovery
    // context carries it (useListingPublishPipeline persists listingStatus
    // with the server-draft linkage), and dropping it here made a resumed
    // 'risk_pending' row look statusless — the caller then PATCHed
    // status:'active' against a held row (409 LISTING_STATUS_HELD) and the
    // retry looped forever instead of rendering the honest under-review
    // state. The create response's status is the truth; a resume inherits it.
    listingStatus: input.existingRecovery?.listingStatus,
    lastError: undefined,
  };

  const setStage = (s: PublicationStage) => {
    ctx.stage = s;
    input.onStageChange?.(s);
  };

  const fail = (error: string): PublicationResult => {
    ctx.lastError = error;
    setStage('failed_recoverable');
    return { ok: false, error, context: ctx };
  };

  try {
    // 1. Upload local media — all media is durably uploaded before the
    //    listing row is created, so a media failure never leaves an active
    //    listing behind.
    setStage('uploading_media');
    // `mediaDraftItems[].status` is a hint restored from the persisted sell
    // draft, not evidence that bytes reached the origin. The only durable record
    // of an uploaded asset is the queue's own snapshot, and the queue is
    // constructed with no `storageKey` at every call site, so its key is derived
    // from an in-process instance counter (mediaUploadQueue.ts:240) - a restored
    // draft can therefore hold `status: 'uploaded'` for an asset whose queue
    // record was never read back, and trusting the flag skipped that asset
    // forever: it was never re-added, so `uploadedMediaByAssetId` stayed empty
    // and the check below failed with no way to retry.
    //
    // Ask the queue instead. `getResultMap()` is read before hydration completes,
    // so it can be empty here; that is safe rather than racy, because
    // `addAssets` awaits `ready` and then skips an id whose item is already
    // `uploaded` (:252-254). The map is therefore an optimisation on the common
    // path, and `addAssets` remains the guard that prevents a duplicate upload.
    const queueResults = queue.getResultMap();
    const itemsToUpload = input.mediaDraftItems.filter(
      (m) =>
        m.source === 'local' &&
        !ctx.uploadedMediaByAssetId[m.id] &&
        queueResults.get(m.id)?.state !== 'uploaded'
    );

    // Verified-dead local URIs (a restored draft whose source file or
    // picker grant is gone) are split out before queueing: re-adding a URI
    // the filesystem cannot read fails the same way forever. They stay
    // unresolved so the failure copy below can name the re-pick action.
    const deadAssetIds = new Set<string>();
    if (itemsToUpload.length > 0) {
      const readability = await Promise.all(
        itemsToUpload.map((m) => checkLocalUriReadability(m.uri)),
      );
      for (let i = 0; i < itemsToUpload.length; i++) {
        if (readability[i] === 'dead') deadAssetIds.add(itemsToUpload[i].id);
      }
      const queueable = itemsToUpload.filter((m) => !deadAssetIds.has(m.id));
      if (queueable.length > 0) {
        queue.addAssets(
          queueable.map((m) => ({
            id: m.id,
            uri: m.uri,
            fileName: m.fileName ?? 'unknown',
            mimeType: m.mimeType ?? 'image/jpeg',
            kind: m.kind,
            fileSize: m.fileSize,
            width: m.width,
            height: m.height,
            durationMs: m.durationMs,
          }))
        );
        await queue.run();
      }
    }

    // Read resolved state directly from the queue — never from stale closures.
    const resolvedMedia = buildResolvedMedia(input.mediaDraftItems, queue);

    for (const m of resolvedMedia) {
      const uploadResult = queue.getResultMap().get(m.id);
      if (m.publicUrl && !isLocalUri(m.publicUrl)) {
        ctx.uploadedMediaByAssetId[m.id] = m.publicUrl;
      }
      if (uploadResult?.finalizationId) {
        ctx.uploadedFinalizationByAssetId[m.id] = uploadResult.finalizationId;
      }
    }

    const unresolvedLocals = resolvedMedia.filter(
      (m) => m.source === 'local' && !ctx.uploadedMediaByAssetId[m.id]
    );
    if (unresolvedLocals.length > 0) {
      // Fail-closed: publication never creates the listing row while any
      // picked media is unresolved. The recovery copy names the PER-PHOTO
      // actions the queue grammar actually supports — the studio shows each
      // failed photo with its own retry ring (a retry re-runs only that
      // photo, reusing the finalize-only checkpoint instead of restarting
      // the whole upload), and removing the photo unblocks publish once the
      // cover floor still holds. A blind "try again" would send the seller
      // into the same loop for a deterministically-rejected photo.
      // A dead source is not a transient upload failure — retrying cannot
      // help. State the recoverable action instead: remove or re-pick.
      const deadCount = unresolvedLocals.filter((m) => deadAssetIds.has(m.id)).length;
      if (deadCount > 0) {
        return fail(
          `${deadCount} photo(s) could not be recovered after the app closed — remove them or pick fresh copies to finish saving.`,
        );
      }
      return fail(
        `${unresolvedLocals.length} photo(s) didn't upload. Retry or remove them in the photos section to finish saving.`,
      );
    }

    const uploadedUrls: string[] = resolvedMedia
      .map((m) => ctx.uploadedMediaByAssetId[m.id] || m.publicUrl)
      .filter((u): u is string => !!u && !isLocalUri(u));

    const noMediaAllowed = input.targetStatus === 'draft' && input.allowNoMedia === true;
    if (uploadedUrls.length === 0 && !noMediaAllowed) {
      return fail('No media uploaded successfully.');
    }

    // Cover honours the user's ordering (E17): the first item in the
    // resolved media array is the intended cover. When that item is a
    // video — which cannot serve as a still cover image — fall back to
    // the first image that follows it in the user's order.
    const firstMedia = resolvedMedia[0];
    const coverMedia =
      firstMedia && firstMedia.kind === 'image'
        ? firstMedia
        : resolvedMedia.find((media) => media.kind === 'image');
    const coverImage = coverMedia
      ? ctx.uploadedMediaByAssetId[coverMedia.id] || coverMedia.publicUrl
      : undefined;
    const coverFinalizationId = coverMedia
      ? ctx.uploadedFinalizationByAssetId[coverMedia.id]
      : undefined;
    if (!noMediaAllowed && (!coverImage || !coverFinalizationId)) {
      return fail('A verified cover image is required to publish.');
    }
    if (coverImage) ctx.coverImageUrl = coverImage;

    // 2. Create the listing — skipped entirely when a previous attempt
    //    already created it (idempotent resume).
    if (!ctx.listingCreated) {
      setStage('creating_listing');
      if (!ctx.listingId) {
        ctx.listingId = makeStableId('listing');
      }
      const listingBody: ListingCreateBody = {
        id: ctx.listingId,
        sellerId: input.sellerId,
        title: input.title.trim(),
        description: input.description.trim(),
        priceGbp: input.priceGbp,
        imageUrl: coverImage,
        coverFinalizationId,
        status: input.targetStatus ?? 'active',
        category: input.category,
        subcategory: input.subcategory,
        brand: input.brand,
        size: input.size,
        condition: input.condition,
        originalPriceGbp: input.originalPriceGbp,
        shippingMethod: input.shippingMethod,
        shippingPayer: input.shippingPayer,
        shippingOptions: input.shippingOptions,
        // null means the seller never touched returns: the column stays
        // unwritten so the listing keeps the platform's policy.
        returnPolicy: input.returnPolicy ?? undefined,
        minOfferPct: input.minOfferPct,
        acceptsOffers: input.acceptsOffers,
        sustainabilityTags: input.sustainabilityTags,
        materialComposition: input.materialComposition,
        weightKg: input.weightKg,
        attributes: input.attributes,
        scheduledAt: input.scheduledAt,
      };

      try {
        const created = await createListingOnApi(listingBody);
        ctx.listingCreated = true;
        ctx.offlineQueued = false;
        // The committed status is the truth — a held publish lands
        // 'risk_pending', not the requested 'active'.
        ctx.listingStatus = created.status;
      } catch (e) {
        if (isOfflineQueuedError(e)) {
          ctx.offlineQueued = true;
          return fail(
            'You are offline. Your listing has been saved and will be published when you reconnect.'
          );
        }
        throw e;
      }
    }

    // 3. Attach media, skipping already-attached assets.
    setStage('attaching_media');
    for (let i = 0; i < resolvedMedia.length; i++) {
      const m = resolvedMedia[i];
      const url = ctx.uploadedMediaByAssetId[m.id] || m.publicUrl;
      if (!url || isLocalUri(url)) continue;
      if (ctx.attachedAssetIds.includes(m.id)) continue;
      const finalizationId = ctx.uploadedFinalizationByAssetId[m.id];
      if (!finalizationId) {
        throw new Error('Media verification failed — re-upload to continue.');
      }

      try {
        await createListingImageOnApi({
          id: makeAttachmentId(ctx.listingId!, m.id),
          listingId: ctx.listingId!,
          imageUrl: url,
          sortOrder: i,
          mediaWidth: m.width,
          mediaHeight: m.height,
          mediaType: m.kind,
          finalizationId,
          posterUrl: m.posterUrl ?? null,
          blurhash: m.blurhash ?? null,
          focalX: m.focalPoint?.x ?? null,
          focalY: m.focalPoint?.y ?? null,
        });
        ctx.offlineQueued = false;
      } catch (e) {
        if (isOfflineQueuedError(e)) {
          ctx.offlineQueued = true;
          return fail(
            'You are offline. Your listing was created and remaining media will attach automatically when you reconnect.'
          );
        }
        throw e;
      }
      ctx.attachedAssetIds.push(m.id);
    }

    setStage('completed');
    return { ok: true, listingId: ctx.listingId, status: ctx.listingStatus, context: ctx };
  } catch (e: unknown) {
    // parseApiError, not e.message: ApiRequestError's own message is the
    // transport line ("Request failed (409) for https://…/listings"), which
    // is neither actionable nor safe to show. Known codes are mapped to
    // copy the seller can act on; anything else keeps the server's text.
    return fail(parseApiError(e, 'Publishing failed — try again.').message);
  }
}
