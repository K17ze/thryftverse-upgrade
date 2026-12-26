import { useState, useRef, useCallback } from 'react';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useStore } from '../../store/useStore';
import { haptics } from '../../utils/haptics';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  buildPublishErrors,
  composeDescriptionWithTags,
  parseMinOfferPct,
} from '../../utils/sellScreenLogic';
import { draftMinimumViolations } from './listingValidation';
import { buildCreateAuctionPrefill } from './listingDraftModel';
import { buildCreateCoOwnPrefillFromSell } from '../../utils/syndicatePrefill';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import type { MediaUploadQueue } from '../../services/mediaUploadQueue';
import type { RootStackParamList } from '../../navigation/types';
import {
  executePublication,
  type PublicationContext,
  type PublicationStage,
} from '../../services/listingPublication';
import {
  patchListingOnApi,
  fetchListingByIdFromApi,
  type ListingShippingOptionsInput,
} from '../../services/listingsApi';
import { parseApiError } from '../../lib/apiClient';
import { suppressSellDraftPersistence } from './useSellDraftPersistence';
import {
  validateListingAttributes,
  type ListingAttributes,
} from '../../services/categoryAttributes';
import {
  buildListingShippingContract,
  parseShippingCostMinor,
  type ReturnPolicy,
} from '../../components/sell/shippingOptionsModel';
import type { ListingMode } from '../../constants/listingModes';
import type { ListingCompletenessResult } from '../../contracts/listingCategoryPolicy';
import { track, trackFunnelStep } from '../../analytics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useToast } from '../../context/ToastContext';

/** Performance marks are unavailable on some Hermes runtimes — never throw. */
const safeMark = (name: string) => {
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    performance.mark(name);
  }
};

/**
 * Owner-frozen listing states for the sell composer.
 *
 * Both states refuse every owner status transition (risk_pending is an
 * operator hold with an empty transition row; 'scheduled' has no owner
 * transitions at all — the scheduled publication sweep owns activation),
 * and POST /listing-images only accepts draft/active rows, so neither a
 * media attach nor a PATCH can succeed on them. A resume that meets one
 * must render the honest state (under review / queued) and leave the row
 * to the server — writing into it 409s and the retry loops forever with
 * "Tap Publish to retry attaching media" copy.
 */
function isOwnerFrozenListingStatus(status: string | undefined | null): boolean {
  return status === 'risk_pending' || status === 'scheduled';
}

/** Honest refusal copy for a frozen row, per state. */
function frozenListingRefusalCopy(status: string): string {
  return status === 'risk_pending'
    ? 'This listing is under review. It cannot be changed until the review resolves.'
    : 'This listing is queued to go live. Manage its schedule from the listing itself.';
}

interface ListingPublishPipelineParams {
  listingMode: ListingMode;
  title: string;
  desc: string;
  /** Collected hashtag chips — persisted into the description body so no
   *  authored field is silently dropped (no `tags` column exists). */
  tags: string[];
  sustainabilityTags: string[];
  /** Seller-declared material composition + parcel weight (kg) — the
   *  sustainability inputs the create contract accepts. Raw strings; the
   *  publish path folds weight to a number and trims material. Optional so
   *  flows without the fields (the AI assist draft) publish honestly without
   *  them — '' = not authored, omitted from the wire. */
  materialComposition?: string;
  weightKg?: string;
  price: string;
  originalPrice: string;
  /** Raw seller input for the offer floor (% of list price, 0–100). */
  minOfferPct: string;
  /** Seller offer opt-out — false closes Make offer on the listing. */
  acceptsOffers: boolean;
  category: string;
  subcategory: string;
  brand: string;
  size: string;
  condition: string;
  startingBid: string;
  reservePrice: string;
  auctionDurationHours: number;
  shareCountInput: string;
  sharePriceInput: string;
  offeringWindowHours: number;
  authPhotos: string[];
  shippingMethod: 'standard' | 'express' | null;
  shippingPayer: 'buyer' | 'seller' | null;
  /** Seller-declared postage cost in pounds (migration 424); '' = not
   *  declared. Optional: flows without a sell surface omit it entirely, so
   *  they never clear a declaration the seller made elsewhere. */
  shippingCostText?: string;
  /** Stated handling time in business days; null = no statement. Optional —
   *  flows without a shipping surface omit the whole shipping contract. */
  dispatchDays?: number | null;
  /** Stated delivery expectation in days; null = nothing stated, in which
   *  case no transit estimate is published for this listing. */
  deliveryEstimate?: number | null;
  /** In-person collection offered for this item. */
  localPickup?: boolean;
  /** The seller's own returns terms. Optional: `undefined` means this flow
   *  has no returns surface and must not write the column at all, while
   *  `null` means the seller cleared their policy on a flow that has one. */
  returnPolicy?: ReturnPolicy | null;
  /** Authored item specifics (FE1). Optional — flows without a specifics
   *  surface omit it and keep the lenient legacy contract (`undefined`
   *  means "does not carry attributes", never a fabricated map). */
  attributes?: ListingAttributes;
  /** Seller-chosen go-live instant (ISO-8601, '' = immediate) — the GAP
   *  `scheduledAt` create field; the server lands 'scheduled' when set. */
  scheduledAt?: string;
  mediaDraftItems: ListingMediaDraftItem[];
  completeness: ListingCompletenessResult;
  isOffline: boolean;
  currentUser: { id: string } | null;
  navigation: NativeStackNavigationProp<RootStackParamList>;
  uploadQueueRef: React.MutableRefObject<MediaUploadQueue>;
  setMediaDraftItems: React.Dispatch<React.SetStateAction<ListingMediaDraftItem[]>>;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setErrorMsg: React.Dispatch<React.SetStateAction<string | null>>;
}

/**
 * Owns the listing publication state and the publish flow: validation →
 * co-own redirect → executePublication (media-upload → create-listing →
 * attach-media). Manages isPublishing, publicationStage, and the recovery
 * context that makes retries idempotent (the listing is never recreated;
 * only missing media attachments are re-sent).
 */
export function useListingPublishPipeline(params: ListingPublishPipelineParams) {
  const {
    listingMode,
    title,
    desc,
    tags,
    sustainabilityTags,
    materialComposition = '',
    weightKg = '',
    price,
    originalPrice,
    minOfferPct,
    acceptsOffers,
    category,
    subcategory,
    brand,
    size,
    condition,
    startingBid,
    reservePrice,
    auctionDurationHours,
    shareCountInput,
    sharePriceInput,
    offeringWindowHours,
    authPhotos,
    shippingMethod,
    shippingPayer,
    shippingCostText,
    dispatchDays,
    deliveryEstimate,
    localPickup,
    returnPolicy,
    attributes,
    scheduledAt,
    mediaDraftItems,
    completeness,
    isOffline,
    currentUser,
    navigation,
    uploadQueueRef,
    setMediaDraftItems,
    setErrors,
    setErrorMsg,
  } = params;

  const clearSellDraft = useStore((s) => s.clearSellDraft);
  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const sellDraft = useStore((s) => s.sellDraft);
  const { show: showToast } = useToast();
  // Validation and draft-save copy belongs to the listing, so it is read from the
  // listing namespace here rather than from the deprecated flat table.
  const { t: tListing } = useAppTranslation('listing');

  const [isPublishing, setIsPublishing] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  // Ref guard prevents double-tap publish before state update propagates (§13).
  const isPublishingRef = useRef(false);
  const [publicationStage, setPublicationStage] = useState<PublicationStage | 'idle'>('idle');
  // Recovery context from the last failed attempt. Reused on retry so the
  // reserved listing id and completed uploads/attachments are not redone.
  const recoveryRef = useRef<PublicationContext | null>(null);

  /**
   * Recovery context for a listing row the server already holds — either the
   * failed publish attempt's context (in-session resume) or the persisted
   * server-draft linkage restored with the sell draft. Returns null when no
   * server-side listing exists yet.
   *
   * REA grounding (Depop_2.415.apk, rea 6.3.0 / jadx 0.7.1): the APK loads
   * (com.depop, 33,628 classes) but the jadx class inventory is corrupted
   * ("duplicated or differs from the loaded class count"), so Draft /
   * ListingDraft / Publish / Resume class inspection returned no evidence —
   * the draft/recovery model below is derived from this codebase's server
   * contract, not from artifact evidence.
   */
  const serverRecoveryContext = useCallback((): PublicationContext | null => {
    if (recoveryRef.current?.listingId) return recoveryRef.current;
    if (sellDraft.serverListingId && sellDraft.serverPublication) {
      return {
        ...sellDraft.serverPublication,
        listingId: sellDraft.serverListingId,
        listingCreated: true,
        offlineQueued: false,
        lastError: undefined,
      };
    }
    return null;
  }, [sellDraft.serverListingId, sellDraft.serverPublication]);

  /**
   * Fresh server state for a resumed listing row, read BEFORE any write the
   * resume would make. It decides two things the persisted context cannot:
   *
   *  - `status`: the owner-frozen states (risk_pending / scheduled — see
   *    isOwnerFrozenListingStatus) refuse every owner transition and media
   *    attach, so the resume must render the honest state instead of
   *    writing into a 409. The persisted `listingStatus` is only the
   *    fallback: the row may have moved since it was written.
   *  - `updatedAt`: the optimistic-concurrency token the PATCH enforces
   *    (409 LISTING_STALE when the row moved). Sending it keeps a resumed
   *    re-save from silently clobbering newer EditListing edits made on
   *    another device — the same guard useEditListingSave sends.
   *
   * Fails open: a failed read yields null — the caller proceeds with the
   * persisted status and no concurrency token (the pre-fix behaviour)
   * rather than blocking a publish on a flaky GET.
   */
  const fetchResumedRow = useCallback(
    async (listingId: string): Promise<{ status?: string; updatedAt?: string | null } | null> => {
      try {
        const res = await fetchListingByIdFromApi(listingId);
        if (res.ok && res.listing) {
          return {
            status: res.listing.status,
            updatedAt: res.listing.updatedAt ?? res.listing.createdAt ?? null,
          };
        }
        return null;
      } catch {
        return null;
      }
    },
    [],
  );

  /**
   * The attributes map safe to send on the wire. The server's gate is
   * `attributes !== undefined` → full registry validation (create and
   * patch both enforce it), so an empty or registry-incomplete map is
   * omitted rather than sent: a partial specifics edit must never sink a
   * draft save, and publish's own validation already blocks incomplete
   * required specifics before this point. */
  const wireAttributes = useCallback((): ListingAttributes | undefined => {
    if (!attributes || Object.keys(attributes).length === 0) return undefined;
    return validateListingAttributes(category, attributes, condition, subcategory).ok
      ? attributes
      : undefined;
  }, [attributes, category, condition, subcategory]);

  /**
   * The structured shipping contract for the wire, built from the seller's
   * choices by the one owner of that grammar (components/sell/
   * shippingOptionsModel.ts). Omitted until both required choices exist —
   * shipping_options is what the PDP advertises to buyers, so a partially
   * decided form must not publish a shipping story nobody finished.
   *
   * `label` is the seller's own wording in the language they were writing
   * in, exactly like a title or description: these are seller-authored
   * fields, and the same service names the seller picked are what a buyer
   * is shown.
   */
  const wireShipping = useCallback((): ListingShippingOptionsInput | undefined => {
    const contract = buildListingShippingContract(
      {
        method: shippingMethod,
        payer: shippingPayer,
        dispatchDays: dispatchDays ?? null,
        deliveryEstimate: deliveryEstimate ?? null,
        localPickup: localPickup === true,
      },
      { standard: tListing('shipping.standard'), express: tListing('shipping.express') },
    );
    return contract ?? undefined;
  }, [shippingMethod, shippingPayer, dispatchDays, deliveryEstimate, localPickup, tListing]);

  /** The seller's return terms travel verbatim — the authoring model is the
   *  wire contract (services/listingsApi.ts ListingReturnPolicyInput), and a
   *  refusal is already just { accepted: false }. `undefined` (no returns
   *  surface in this flow) sends nothing and leaves the column alone. */
  const wireReturnPolicy = returnPolicy;

  /**
   * PATCH body for a listing row that already exists server-side (a saved
   * draft being re-saved or activated). Sends the full editable field set —
   * PATCH semantics apply them idempotently — plus the media manifest so
   * order/removals/cover stay truthful after edits between saves.
   */
  const buildServerPatch = useCallback(
    (
      ctx: PublicationContext,
      prevAttachedAssetIds: string[],
      targetStatus: 'active' | 'draft',
      /** Optimistic-concurrency token — the `updatedAt` read when the
       *  resumed row was fetched. The backend refuses the write (409
       *  LISTING_STALE) when the row moved since, so a resumed re-save can
       *  never silently clobber newer edits. Omitted when the fresh read
       *  failed (fail-open — the pre-guard behaviour). */
      expectedUpdatedAt?: string | null,
    ) => {
      const listingId = ctx.listingId!;
      const attId = (assetId: string) => `${listingId}_att_${assetId}`;
      const attachedNow = ctx.attachedAssetIds;
      const attachmentOrder = mediaDraftItems
        .map((m) => m.id)
        .filter((id) => attachedNow.includes(id))
        .map(attId);
      const removedAttachmentIds = prevAttachedAssetIds
        .filter((id) => !mediaDraftItems.some((m) => m.id === id))
        .map(attId);
      const coverItem = mediaDraftItems.find(
        (m) => attachedNow.includes(m.id) && m.kind === 'image',
      );
      const coverUrl = coverItem
        ? ctx.uploadedMediaByAssetId[coverItem.id] || coverItem.publicUrl
        : undefined;
      const parsedFloor = parseMinOfferPct(minOfferPct);
      return {
        title: title.trim(),
        description: composeDescriptionWithTags(desc.trim(), tags),
        sustainabilityTags: [...sustainabilityTags],
        // The sustainability inputs PATCH like the chips do — a resumed
        // draft carries the material/weight it was created with.
        materialComposition: materialComposition.trim() || undefined,
        weightKg: weightKg.trim() ? Number(sanitizeDecimalInput(weightKg)) || undefined : undefined,
        priceGbp: Number(sanitizeDecimalInput(price)),
        category: category || undefined,
        subcategory: subcategory || undefined,
        brand: brand || undefined,
        size: size || undefined,
        condition: condition || undefined,
        originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        // Declared postage (migration 424) — carried only when the flow has
        // a sell surface; '' clears the declaration, absent leaves it alone.
        ...(shippingCostText !== undefined
          ? { shippingCostMinor: parseShippingCostMinor(shippingCostText) }
          : {}),
        shippingOptions: wireShipping(),
        returnPolicy: wireReturnPolicy,
        minOfferPct: parsedFloor.ok ? parsedFloor.value : null,
        acceptsOffers,
        status: targetStatus,
        // Optimistic concurrency — see the parameter doc. Present only when
        // the resume fetched a fresh token; the server enforces it.
        ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
        // FE1 commerce fields — nullable `scheduledAt` clears a pending
        // go-live on re-save ('' → null); attributes travel only when the
        // map survives registry validation (an incomplete required-schema
        // map would 422 the whole save — the publish path's own error
        // pass blocks it first anyway).
        attributes: wireAttributes(),
        ...(scheduledAt !== undefined ? { scheduledAt: scheduledAt || null } : {}),
        imageUrl: coverUrl,
        coverFinalizationId: coverItem ? ctx.uploadedFinalizationByAssetId[coverItem.id] : undefined,
        attachmentOrder: attachmentOrder.length > 0 ? attachmentOrder : undefined,
        removedAttachmentIds: removedAttachmentIds.length > 0 ? removedAttachmentIds : undefined,
      };
    },
    [mediaDraftItems, minOfferPct, acceptsOffers, title, desc, tags, sustainabilityTags, materialComposition, weightKg, price, category, subcategory, brand, size, condition, originalPrice, shippingMethod, shippingPayer, shippingCostText, wireShipping, wireReturnPolicy, wireAttributes, scheduledAt],
  );

  /** Persist only the resumable parts of the context in the sell draft. */
  const persistServerDraftLinkage = useCallback(
    (ctx: PublicationContext) => {
      updateSellDraft({
        serverListingId: ctx.listingId,
        serverPublication: {
          clientPublicationId: ctx.clientPublicationId,
          mode: ctx.mode,
          stage: ctx.stage,
          listingId: ctx.listingId,
          listingCreated: ctx.listingCreated,
          offlineQueued: ctx.offlineQueued,
          uploadedMediaByAssetId: ctx.uploadedMediaByAssetId,
          uploadedFinalizationByAssetId: ctx.uploadedFinalizationByAssetId,
          attachedAssetIds: ctx.attachedAssetIds,
          coverImageUrl: ctx.coverImageUrl,
          listingStatus: ctx.listingStatus,
        },
      });
    },
    [updateSellDraft],
  );

  const syncMediaFromQueue = useCallback((queue: MediaUploadQueue) => {
    const resultMap = queue.getResultMap();
    if (resultMap.size === 0) return;
    setMediaDraftItems((prev) =>
      prev.map((m) => {
        const res = resultMap.get(m.id);
        if (!res) return m;
        return {
          ...m,
          status: res.state === 'uploaded' ? 'uploaded' : res.state === 'failed' ? 'failed' : m.status,
          publicUrl: res.publicUrl || m.publicUrl,
          error: res.error || m.error,
          // Processor-measured values win over client-declared ones.
          blurhash: res.blurhash ?? m.blurhash,
          width: res.mediaWidth ?? m.width,
          height: res.mediaHeight ?? m.height,
        };
      })
    );
  }, [setMediaDraftItems]);

  const handlePublish = useCallback(async () => {
    const trimmedTitle = title.trim();
    const trimmedDescription = desc.trim();
    const numericPrice = Number(sanitizeDecimalInput(price));

    const nextErrors = buildPublishErrors({
      missingRequired: completeness.missingRequired,
      listingMode,
      trimmedDescription,
      numericPrice,
      shareCountInput,
      sharePriceInput,
      authPhotosLength: authPhotos.length,
      startingBid,
      // Item specifics — only validated when the surface carries the
      // field (undefined keeps the lenient legacy contract).
      category,
      subcategory,
      condition,
      attributes,
    });

    // Offer floor — mirrors the backend contract (integer 0–100 or unset).
    const parsedFloor = parseMinOfferPct(minOfferPct);
    if (!parsedFloor.ok) {
      nextErrors.minOfferPct = tListing('create.errorMinOfferPct');
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setErrorMsg('Fix the errors above before publishing.');
      haptics.error();
      return;
    }

    setErrors({});
    trackFunnelStep('listing_creation', 'listing_submitted', { mode: listingMode });

    // Performance mark: listing creation flow start (validation passed).
    safeMark('listing:create:start');

    // Double-tap guard must cover the co_own redirect too — replace() on the
    // same route still churns the navigation stack on a rapid second tap.
    if (isPublishing || isPublishingRef.current) return;

    if (listingMode === 'co_own') {
      const prefillResult = buildCreateCoOwnPrefillFromSell({
        shareCountInput,
        sharePriceInput,
        offeringWindowHours,
        authPhotos,
      });

      if (!prefillResult.ok) {
        setErrorMsg(prefillResult.error ?? 'Unable to prepare co-own listing.');
        haptics.error();
        return;
      }

      setErrorMsg(null);
      haptics.success();
      isPublishingRef.current = true;
      navigation.replace('CreateCoOwn', prefillResult.params);
      isPublishingRef.current = false;
      return;
    }

    if (!currentUser?.id) {
      setErrorMsg('Sign in to publish a listing.');
      haptics.error();
      return;
    }

    if (isOffline) {
      // Truthful copy (§11): nothing is queued here — the media upload
      // and the publication POST both need a connection, so the promise
      // is only what is true: the draft autosaves locally and publish
      // runs when the seller is back online.
      setErrorMsg(tListing('create.publishOffline'));
      haptics.warning();
      return;
    }

    isPublishingRef.current = true;
    setIsPublishing(true);
    setErrorMsg(null);

    const queue = uploadQueueRef.current;
    // When the sell draft is already persisted server-side (Save draft ran
    // earlier), resume against that same listing row instead of creating a
    // twin. The media step uploads/attaches only what is missing; the PATCH
    // below then carries the current field values and the activation intent.
    const recovery = serverRecoveryContext();
    const resumedServerListing = recovery?.listingCreated === true && !!recovery.listingId;
    const prevAttachedAssetIds = recovery ? [...recovery.attachedAssetIds] : [];

    // Read the resumed row's FRESH state before any write: the status
    // decides whether the owner may write at all, and updatedAt is the
    // concurrency token the PATCH enforces (see fetchResumedRow).
    let resumedRow: { status?: string; updatedAt?: string | null } | null = null;
    if (resumedServerListing) {
      resumedRow = await fetchResumedRow(recovery!.listingId!);
    }
    const recoveredStatus = resumedRow?.status ?? recovery?.listingStatus;

    // Owner-frozen row (risk hold / queued schedule): every write this
    // resume would make is refused by the server, so writing into it is
    // the retry-trap — the attach/PATCH 409s, the failure copy says "tap
    // Publish to retry", and the loop never ends while the honest
    // under-review/queued state never shows. Render that state instead:
    // route to the same outcome surface a fresh create lands on for these
    // statuses (it states the state per status), and leave the row to the
    // server — the risk review or the scheduled sweep owns it from here.
    if (resumedServerListing && isOwnerFrozenListingStatus(recoveredStatus)) {
      recoveryRef.current = null;
      setPublicationStage('completed');
      // Suppress the persistence hook's unmount flush BEFORE clearing —
      // otherwise the stale pending patch resurrects the draft as a zombie
      // (old fields, empty media) when replace() unmounts this screen.
      suppressSellDraftPersistence();
      clearSellDraft();
      setMediaDraftItems([]);
      queue.reset();
      safeMark('listing:create:complete');
      navigation.replace('ListingSuccess', {
        listingId: recovery!.listingId,
        title: trimmedTitle,
        price: numericPrice,
        categoryId: category,
        photoUri: recovery?.coverImageUrl,
        // The recovered status is the whole point: the outcome surface
        // renders 'risk_pending' as under review and 'scheduled' as queued.
        status: recoveredStatus,
      });
      isPublishingRef.current = false;
      setIsPublishing(false);
      return;
    }

    const result = await executePublication(
      {
        mode: listingMode === 'auction' ? 'auction' : 'sell_now',
        mediaDraftItems,
        title: trimmedTitle,
        description: composeDescriptionWithTags(trimmedDescription, tags),
        sustainabilityTags,
        // The sustainability inputs ride the create contract like the chips
        // do. Weight folds to a number ('' = undeclared, omitted); material
        // rides trimmed ('' = not authored, omitted).
        materialComposition: materialComposition.trim() || undefined,
        weightKg: weightKg.trim() ? Number(sanitizeDecimalInput(weightKg)) || undefined : undefined,
        priceGbp: numericPrice,
        category,
        subcategory: subcategory || undefined,
        brand: brand || undefined,
        size,
        condition,
        originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        // Declared postage (migration 424) — carried only when the flow has
        // a sell surface; '' clears the declaration, absent leaves it alone.
        ...(shippingCostText !== undefined
          ? { shippingCostMinor: parseShippingCostMinor(shippingCostText) }
          : {}),
        shippingOptions: wireShipping(),
        returnPolicy: wireReturnPolicy,
        minOfferPct: parsedFloor.ok ? parsedFloor.value : null,
        acceptsOffers,
        sellerId: currentUser.id,
        // FE1 commerce fields — attributes only ride the wire as a
        // registry-valid map; '' schedules clear (omitted) and the
        // server lands 'scheduled' when the instant is present.
        attributes: wireAttributes(),
        scheduledAt: scheduledAt || undefined,
        existingRecovery: recovery,
        onStageChange: setPublicationStage,
      },
      queue
    );

    // Reflect live upload state in the draft items regardless of outcome.
    syncMediaFromQueue(queue);

    // A resumed server draft was created as 'draft' — the media step does
    // not transition it. PATCH the same row to 'active' with the current
    // field values so the backend's activation gate (completeness, media
    // readiness, risk/moderation) is the single source of truth. The PATCH
    // carries the fresh `updatedAt` so a row edited elsewhere 409s instead
    // of being silently overwritten.
    let committedStatus: string | undefined = result.status;
    // Set when the failure came from the post-create PATCH rather than the
    // media step — the generic "tap Publish to retry attaching media"
    // appendage would be false for it (nothing is left to attach, and a
    // refused status write 409s again on retry).
    let postCreateWriteFailed = false;
    if (result.ok && result.listingId && resumedServerListing) {
      setPublicationStage('creating_listing');
      try {
        const patched = await patchListingOnApi(
          result.listingId,
          buildServerPatch(result.context, prevAttachedAssetIds, 'active', resumedRow?.updatedAt),
        );
        committedStatus = patched.status ?? committedStatus;
      } catch (e) {
        // parseApiError, not e.message: ApiRequestError's own message is
        // the transport line ("Request failed (409) for https://…"), the
        // exact shape listingPublication documents as unsafe to show.
        // Known conflict codes get copy the seller can act on; anything
        // else keeps the server's own text.
        const parsed = parseApiError(e, tListing('create.errorPublishFailed'));
        let msg: string;
        if (parsed.code === 'LISTING_STALE') {
          // The row moved since the resume read — another device/session
          // edited it. Never silently overwrite: prompt for a rebase and
          // keep the local draft intact so the seller's work is not lost.
          msg = 'This listing changed while you were editing. Reload it before publishing again.';
        } else if (parsed.code === 'LISTING_STATUS_HELD') {
          // The row entered risk hold between the resume read and this
          // write. State the hold; the next attempt's fresh read routes
          // to the honest under-review outcome instead of looping.
          msg = 'This listing is under review. It cannot be published until the review resolves.';
        } else {
          msg = parsed.message;
        }
        postCreateWriteFailed = true;
        result.context.lastError = msg;
        result.context.stage = 'failed_recoverable';
        result.ok = false;
        result.error = msg;
      }
    }

    if (result.ok && result.listingId) {
      recoveryRef.current = null;
      setPublicationStage('completed');
      // Suppress the persistence hook's unmount flush BEFORE clearing the
      // store draft: replace() unmounts this screen, and the hook's
      // cleanup would otherwise re-commit its stale pending patch — the
      // draft reappears as a zombie (old fields, empty media) on the next
      // visit. See suppressSellDraftPersistence.
      suppressSellDraftPersistence();
      clearSellDraft();
      setMediaDraftItems([]);
      queue.reset();
      haptics.success();
      // Performance mark: listing creation complete.
      safeMark('listing:create:complete');
      track('listing_published', { listing_id: result.listingId });
      if (result.context.mode === 'sell_now') {
        track('listing_created', { category, price_range: numericPrice <= 20 ? 'low' : numericPrice <= 50 ? 'mid' : numericPrice <= 100 ? 'high' : 'premium' });
        navigation.replace('ListingSuccess', {
          listingId: result.listingId,
          title: trimmedTitle,
          price: numericPrice,
          categoryId: category,
          photoUri: result.context.coverImageUrl,
          status: committedStatus,
        });
      } else {
        // Carry the seller's auction economics into the wizard — the sell
        // form collects startingBid/reservePrice/duration, and before this
        // they were silently discarded while CreateAuctionScreen recomputed
        // its own defaults (E3 §3). `auctionPrefill` is the param contract
        // F3's read side consumes; empty inputs are omitted so the screen
        // keeps its own defaults for anything left blank.
        navigation.replace('CreateAuction', {
          listingId: result.listingId,
          auctionPrefill: buildCreateAuctionPrefill({
            startingBid,
            reservePrice,
            auctionDurationHours,
          }),
        });
      }
    } else {
      // Recovery context is authoritative at failure time — no stale reads.
      recoveryRef.current = result.context;
      setPublicationStage('failed_recoverable');
      // Durability — a publish that survives interruption. The in-memory
      // recovery context dies with this component instance: an app kill, an
      // Expo reload, or an unmount before retry would lose it, and the next
      // Publish — handed no existingRecovery — would mint a TWIN listing row
      // (executePublication cold-starts with listingCreated: false and
      // generates a fresh listing id). When the server already confirmed a
      // row for this attempt, persist the same resumable linkage Save draft
      // writes, so any later session resumes against the SAME listing and
      // attaches only what is missing. Fail-closed: only when listingCreated
      // is true — an offline-queued create holds a reserved id but no server
      // row, and linking to it would fabricate server state.
      if (result.context.listingCreated && result.context.listingId) {
        persistServerDraftLinkage(result.context);
      }
      const rawMsg = result.error ?? 'Failed to publish. Try again.';
      let msg = rawMsg;
      if (postCreateWriteFailed) {
        // The media step succeeded; the refusal came from the post-create
        // field/status write. "Tap Publish to retry attaching media" would
        // be false — and for LISTING_STALE / LISTING_STATUS_HELD a retry
        // 409s again — so the mapped message stands alone.
        msg = rawMsg;
      } else if (result.context.offlineQueued) {
        msg = rawMsg;
      } else if (isOffline && !result.context.listingCreated) {
        msg = 'You appear to be offline. Check your connection and try again.';
      } else if (result.context.listingCreated) {
        msg = `${rawMsg} — your listing was created. Tap Publish to retry attaching media.`;
      }
      setErrorMsg(msg);
      haptics.error();
    }

    isPublishingRef.current = false;
    setIsPublishing(false);
  }, [isPublishing, listingMode, mediaDraftItems, title, desc, tags, sustainabilityTags, materialComposition, weightKg, price, minOfferPct, acceptsOffers, startingBid, reservePrice, auctionDurationHours, category, subcategory, size, condition, shareCountInput, sharePriceInput, offeringWindowHours, authPhotos, attributes, scheduledAt, wireShipping, wireReturnPolicy, wireAttributes, clearSellDraft, navigation, currentUser, brand, originalPrice, shippingMethod, shippingPayer, shippingCostText, isOffline, completeness, uploadQueueRef, setMediaDraftItems, setErrors, setErrorMsg, syncMediaFromQueue, serverRecoveryContext, persistServerDraftLinkage, buildServerPatch, fetchResumedRow, tListing]);

  /**
   * Server-side draft save — the backend accepts `status: 'draft'` creates
   * and draft PATCHes without activation completeness. Schema minimums
   * (title ≥3, description ≥10, finite non-negative price) still apply, so
   * those are checked up front. Media is uploaded+attached like publish so
   * a draft saved on one device is complete on another. The returned
   * listing id + resumable context are persisted on the sell draft so the
   * next save PATCHes the same row and Publish activates it — no
   * duplicate drafts, no orphan rows.
   */
  const handleSaveDraft = useCallback(async (): Promise<boolean> => {
    if (!currentUser?.id) {
      setErrorMsg(tListing('create.draftSignIn'));
      haptics.error();
      return false;
    }
    if (isOffline) {
      setErrorMsg(tListing('create.draftOffline'));
      haptics.warning();
      return false;
    }
    if (isSavingDraft || isPublishing || isPublishingRef.current) return false;

    const trimmedTitle = title.trim();
    const trimmedDescription = desc.trim();
    const numericPrice = Number(sanitizeDecimalInput(price));
    // The POST /listings schema floor for a draft save — shared predicate
    // (draftMinimumViolations) so this gate can never drift from the
    // backend minimums it mirrors.
    const violations = draftMinimumViolations({ trimmedTitle, trimmedDescription, numericPrice });
    const draftErrors: Record<string, string> = {};
    if (violations.title) draftErrors.title = tListing('create.errorAddTitle');
    if (violations.description) draftErrors.description = tListing('create.errorAddDescription');
    if (violations.price) draftErrors.price = tListing('create.errorValidPrice');
    const parsedFloor = parseMinOfferPct(minOfferPct);
    if (!parsedFloor.ok) draftErrors.minOfferPct = tListing('create.errorMinOfferPct');
    if (Object.keys(draftErrors).length > 0) {
      setErrors(draftErrors);
      setErrorMsg(tListing('create.draftNeedsBasics'));
      haptics.error();
      return false;
    }

    isPublishingRef.current = true;
    setIsSavingDraft(true);
    setErrorMsg(null);

    const queue = uploadQueueRef.current;
    const recovery = serverRecoveryContext();
    const resumed = recovery?.listingCreated === true && !!recovery.listingId;
    const prevAttachedAssetIds = recovery ? [...recovery.attachedAssetIds] : [];

    // Fresh row state before any write — same rule as the publish path:
    // the status decides whether the owner may write at all, and
    // updatedAt is the concurrency token the PATCH enforces.
    let resumedRow: { status?: string; updatedAt?: string | null } | null = null;
    if (resumed) {
      resumedRow = await fetchResumedRow(recovery!.listingId!);
    }
    const recoveredStatus = resumedRow?.status ?? recovery?.listingStatus;

    // Owner-frozen row (risk hold / queued schedule): the server refuses
    // owner transitions AND media attachment on it, so a re-save cannot
    // complete — and buildServerPatch must not drag a status transition
    // into it (a scheduled row has no owner transitions at all; the
    // sweep owns activation). Refuse honestly and keep the local draft:
    // the seller may await the review or manage the schedule elsewhere.
    // The stage stays 'idle' — nothing is uploading and nothing failed
    // mid-flight; this is a truthful state, not a recoverable failure.
    if (resumed && isOwnerFrozenListingStatus(recoveredStatus)) {
      setErrorMsg(frozenListingRefusalCopy(recoveredStatus!));
      haptics.warning();
      isPublishingRef.current = false;
      setIsSavingDraft(false);
      return false;
    }

    setPublicationStage('uploading_media');

    try {
      const result = await executePublication(
        {
          mode: listingMode === 'auction' ? 'auction' : 'sell_now',
          mediaDraftItems,
          title: trimmedTitle,
        description: composeDescriptionWithTags(trimmedDescription, tags),
        sustainabilityTags,
        // The sustainability inputs save with the draft like the chips do.
        materialComposition: materialComposition.trim() || undefined,
        weightKg: weightKg.trim() ? Number(sanitizeDecimalInput(weightKg)) || undefined : undefined,
          priceGbp: numericPrice,
          category: category || undefined,
          subcategory: subcategory || undefined,
          brand: brand || undefined,
          size: size || undefined,
          condition: condition || undefined,
          originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
          shippingMethod: shippingMethod || undefined,
          shippingPayer: shippingPayer || undefined,
          // Declared postage (migration 424) — carried only when the flow has
          // a sell surface; '' clears the declaration, absent leaves it alone.
          ...(shippingCostText !== undefined
            ? { shippingCostMinor: parseShippingCostMinor(shippingCostText) }
            : {}),
          shippingOptions: wireShipping(),
          returnPolicy: wireReturnPolicy,
          minOfferPct: parsedFloor.ok ? parsedFloor.value : null,
          acceptsOffers,
          sellerId: currentUser.id,
          attributes: wireAttributes(),
          scheduledAt: scheduledAt || undefined,
          targetStatus: 'draft',
          allowNoMedia: true,
          existingRecovery: recovery,
          onStageChange: setPublicationStage,
        },
        queue,
      );
      syncMediaFromQueue(queue);

      if (!result.ok || !result.listingId) {
        recoveryRef.current = result.context;
        setPublicationStage('failed_recoverable');
        // Same durability rule as the publish path: a server-confirmed row
        // must outlive this component instance, or the next save mints a twin
        // draft. Fail-closed on listingCreated — a reserved id alone is not
        // a server row.
        if (result.context.listingCreated && result.context.listingId) {
          persistServerDraftLinkage(result.context);
        }
        setErrorMsg(result.error ?? tListing('create.draftSaveFailed'));
        haptics.error();
        return false;
      }

      // Durability first: the server row exists now. Persist the resumable
      // linkage BEFORE the resumed PATCH so a PATCH failure — or an app kill
      // between the two awaits — still leaves the next save/publish resuming
      // against the same row instead of minting a twin draft.
      persistServerDraftLinkage(result.context);

      // Re-saving an existing server draft — create was skipped, so the
      // stored row still holds the old fields. PATCH them (status stays
      // 'draft'; the frozen-status guard above already excluded the rows
      // that refuse it); media manifest keeps order/removals/cover
      // truthful. The fresh updatedAt guards against clobbering edits
      // made elsewhere since the resume read.
      if (resumed) {
        await patchListingOnApi(
          result.listingId,
          buildServerPatch(result.context, prevAttachedAssetIds, 'draft', resumedRow?.updatedAt),
        );
      }

      recoveryRef.current = null;
      setPublicationStage('completed');
      showToast(tListing('create.draftSavedToAccount'), 'success');
      haptics.success();
      return true;
    } catch (e) {
      // parseApiError, not e.message — the transport line ("Request failed
      // (409) for https://…") is never user copy (same rule as publish).
      const parsed = parseApiError(e, tListing('create.draftSaveFailed'));
      let msg = parsed.message;
      if (parsed.code === 'LISTING_STALE') {
        msg = 'This listing changed while you were editing. Reload it before saving again.';
      } else if (parsed.code === 'LISTING_STATUS_HELD') {
        msg = 'This listing is under review. It cannot be changed until the review resolves.';
      }
      setPublicationStage('failed_recoverable');
      setErrorMsg(msg);
      haptics.error();
      return false;
    } finally {
      isPublishingRef.current = false;
      setIsSavingDraft(false);
      // The staged footer copy is publish-shaped — settle back to idle so a
      // saved draft does not read as a publish outcome.
      setPublicationStage((s) => (s === 'completed' ? 'idle' : s));
    }
  }, [currentUser, isOffline, isSavingDraft, isPublishing, title, desc, price, minOfferPct, acceptsOffers, listingMode, mediaDraftItems, category, subcategory, brand, size, condition, originalPrice, shippingMethod, shippingPayer, shippingCostText, scheduledAt, wireShipping, wireReturnPolicy, wireAttributes, uploadQueueRef, serverRecoveryContext, buildServerPatch, fetchResumedRow, persistServerDraftLinkage, syncMediaFromQueue, setErrors, setErrorMsg, showToast, tListing]);

  return {
    isPublishing,
    isSavingDraft,
    publicationStage,
    handlePublish,
    handleSaveDraft,
  };
}
