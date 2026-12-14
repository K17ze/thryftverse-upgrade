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
import { patchListingOnApi, type ListingShippingOptionsInput } from '../../services/listingsApi';
import {
  validateListingAttributes,
  type ListingAttributes,
} from '../../services/categoryAttributes';
import {
  buildListingShippingContract,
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

interface ListingPublishPipelineParams {
  listingMode: ListingMode;
  title: string;
  desc: string;
  /** Collected hashtag chips — persisted into the description body so no
   *  authored field is silently dropped (no `tags` column exists). */
  tags: string[];
  sustainabilityTags: string[];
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
  /** Auto-relist toggle — maps to `autoRelistMax` ∈ {0..3} on the wire
   *  (GAP auto_relist_max contract; this flow caps at 3). */
  autoRelist?: boolean;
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
    dispatchDays,
    deliveryEstimate,
    localPickup,
    returnPolicy,
    attributes,
    scheduledAt,
    autoRelist,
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

  /** Auto-relist cap for the wire — omitted entirely when the surface
   *  doesn't carry the toggle, so flows without it never write a floor. */
  const wireAutoRelistMax = autoRelist === undefined ? undefined : autoRelist ? 3 : 0;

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
        priceGbp: Number(sanitizeDecimalInput(price)),
        category: category || undefined,
        subcategory: subcategory || undefined,
        brand: brand || undefined,
        size: size || undefined,
        condition: condition || undefined,
        originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        shippingOptions: wireShipping(),
        returnPolicy: wireReturnPolicy,
        minOfferPct: parsedFloor.ok ? parsedFloor.value : null,
        acceptsOffers,
        status: targetStatus,
        // FE1 commerce fields — nullable `scheduledAt` clears a pending
        // go-live on re-save ('' → null); attributes travel only when the
        // map survives registry validation (an incomplete required-schema
        // map would 422 the whole save — the publish path's own error
        // pass blocks it first anyway).
        attributes: wireAttributes(),
        ...(scheduledAt !== undefined ? { scheduledAt: scheduledAt || null } : {}),
        ...(wireAutoRelistMax !== undefined ? { autoRelistMax: wireAutoRelistMax } : {}),
        imageUrl: coverUrl,
        coverFinalizationId: coverItem ? ctx.uploadedFinalizationByAssetId[coverItem.id] : undefined,
        attachmentOrder: attachmentOrder.length > 0 ? attachmentOrder : undefined,
        removedAttachmentIds: removedAttachmentIds.length > 0 ? removedAttachmentIds : undefined,
      };
    },
    [mediaDraftItems, minOfferPct, acceptsOffers, title, desc, tags, sustainabilityTags, price, category, subcategory, brand, size, condition, originalPrice, shippingMethod, shippingPayer, wireShipping, wireReturnPolicy, wireAttributes, scheduledAt, wireAutoRelistMax],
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
    const result = await executePublication(
      {
        mode: listingMode === 'auction' ? 'auction' : 'sell_now',
        mediaDraftItems,
        title: trimmedTitle,
        description: composeDescriptionWithTags(trimmedDescription, tags),
        sustainabilityTags,
        priceGbp: numericPrice,
        category,
        subcategory: subcategory || undefined,
        brand: brand || undefined,
        size,
        condition,
        originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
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
        autoRelistMax: wireAutoRelistMax,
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
    // readiness, risk/moderation) is the single source of truth.
    let committedStatus: string | undefined = result.status;
    if (result.ok && result.listingId && resumedServerListing) {
      setPublicationStage('creating_listing');
      try {
        const patched = await patchListingOnApi(
          result.listingId,
          buildServerPatch(result.context, prevAttachedAssetIds, 'active'),
        );
        committedStatus = patched.status ?? committedStatus;
      } catch (e) {
        const msg = e instanceof Error ? e.message : tListing('create.errorPublishFailed');
        result.context.lastError = msg;
        result.context.stage = 'failed_recoverable';
        result.ok = false;
        result.error = msg;
      }
    }

    if (result.ok && result.listingId) {
      recoveryRef.current = null;
      setPublicationStage('completed');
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
      if (result.context.offlineQueued) {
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
  }, [isPublishing, listingMode, mediaDraftItems, title, desc, tags, sustainabilityTags, price, minOfferPct, acceptsOffers, startingBid, reservePrice, auctionDurationHours, category, subcategory, size, condition, shareCountInput, sharePriceInput, offeringWindowHours, authPhotos, attributes, scheduledAt, wireAutoRelistMax, wireShipping, wireReturnPolicy, wireAttributes, clearSellDraft, navigation, currentUser, brand, originalPrice, shippingMethod, shippingPayer, isOffline, completeness, uploadQueueRef, setMediaDraftItems, setErrors, setErrorMsg, syncMediaFromQueue, serverRecoveryContext, persistServerDraftLinkage, buildServerPatch, tListing]);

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
    setPublicationStage('uploading_media');

    const queue = uploadQueueRef.current;
    const recovery = serverRecoveryContext();
    const resumed = recovery?.listingCreated === true && !!recovery.listingId;
    const prevAttachedAssetIds = recovery ? [...recovery.attachedAssetIds] : [];

    try {
      const result = await executePublication(
        {
          mode: listingMode === 'auction' ? 'auction' : 'sell_now',
          mediaDraftItems,
          title: trimmedTitle,
        description: composeDescriptionWithTags(trimmedDescription, tags),
        sustainabilityTags,
          priceGbp: numericPrice,
          category: category || undefined,
          subcategory: subcategory || undefined,
          brand: brand || undefined,
          size: size || undefined,
          condition: condition || undefined,
          originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
          shippingMethod: shippingMethod || undefined,
          shippingPayer: shippingPayer || undefined,
          shippingOptions: wireShipping(),
          returnPolicy: wireReturnPolicy,
          minOfferPct: parsedFloor.ok ? parsedFloor.value : null,
          acceptsOffers,
          sellerId: currentUser.id,
          attributes: wireAttributes(),
          scheduledAt: scheduledAt || undefined,
          autoRelistMax: wireAutoRelistMax,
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
      // 'draft'); media manifest keeps order/removals/cover truthful.
      if (resumed) {
        await patchListingOnApi(
          result.listingId,
          buildServerPatch(result.context, prevAttachedAssetIds, 'draft'),
        );
      }

      recoveryRef.current = null;
      setPublicationStage('completed');
      showToast(tListing('create.draftSavedToAccount'), 'success');
      haptics.success();
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : tListing('create.draftSaveFailed');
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
  }, [currentUser, isOffline, isSavingDraft, isPublishing, title, desc, price, minOfferPct, acceptsOffers, listingMode, mediaDraftItems, category, subcategory, brand, size, condition, originalPrice, shippingMethod, shippingPayer, scheduledAt, wireAutoRelistMax, wireShipping, wireReturnPolicy, wireAttributes, uploadQueueRef, serverRecoveryContext, buildServerPatch, persistServerDraftLinkage, syncMediaFromQueue, setErrors, setErrorMsg, showToast, tListing]);

  return {
    isPublishing,
    isSavingDraft,
    publicationStage,
    handlePublish,
    handleSaveDraft,
  };
}
