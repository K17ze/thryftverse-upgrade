import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useDebouncedValue } from '../useDebouncedValue';
import { useStore } from '../../store/useStore';
import type { DraftListing } from '../../store/useStore';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import type { TaxonomyNode } from '../../contracts/taxonomy';
import type { ListingMode } from '../../constants/listingModes';
import type { ListingAttributes } from '../../services/categoryAttributes';
import type { ReturnPolicy } from '../../components/sell/shippingOptionsModel';
import {
  readSellDraft,
  buildSellDraftPatch,
  sellDraftSignature,
  resolveCategoryId,
  resolveSubcategoryId,
  SELL_DRAFT_FIELD_KEYS,
  SELL_DRAFT_STORE_KEY,
  type SellDraftFieldValues,
  type SellDraftFieldKey,
} from './listingDraftModel';

/**
 * Trailing-edge debounce for draft writes. Every keystroke rebuilds the
 * pending patch but only the pause commits — a 26-field patch plus
 * JSON.stringify signature no longer hits the persisted store (and
 * AsyncStorage behind it) on every input event.
 */
export const SELL_DRAFT_PERSIST_DEBOUNCE_MS = 400;

/**
 * Zombie-draft suppression.
 *
 * Publish success clears the store draft and `navigation.replace`s away,
 * but the persistence hook's unmount flush would then re-commit its stale
 * pendingRef — the draft reappears with the old fields and empty media
 * (a zombie resurrection). The publish pipeline calls
 * `suppressSellDraftPersistence()` BEFORE clearing; commits for the hook
 * generation that was live at suppress time are then dropped and the
 * pending patch discarded.
 *
 * Generation-token design: the counter is module-level (the two hooks are
 * separate instances with no shared ref), and each hook instance snapshots
 * the counter at mount. A commit is dropped only when the counter has moved
 * since THAT instance mounted — so a Sell screen re-entered after the
 * suppress snapshots the bumped counter and persists normally, regardless
 * of react-navigation's mount-before-unmount ordering on replace().
 */
let draftPersistGeneration = 0;

export function suppressSellDraftPersistence(): void {
  draftPersistGeneration += 1;
}

/** The value bag this hook persists — form fields + the media list.
 *  `photos` is deliberately absent: it is derived inside
 *  `buildSellDraftPatch` from `mediaDraftItems` (single media source). */
interface SellDraftPersistenceValues extends SellDraftFieldValues {
  mediaDraftItems: ListingMediaDraftItem[];
}

interface SellDraftPersistenceSetters {
  setMediaDraftItems: React.Dispatch<React.SetStateAction<ListingMediaDraftItem[]>>;
  setTitle: React.Dispatch<React.SetStateAction<string>>;
  setDesc: React.Dispatch<React.SetStateAction<string>>;
  setPrice: React.Dispatch<React.SetStateAction<string>>;
  setOriginalPrice: React.Dispatch<React.SetStateAction<string>>;
  setMinOfferPct: React.Dispatch<React.SetStateAction<string>>;
  setAcceptsOffers: React.Dispatch<React.SetStateAction<boolean>>;
  setBrand: React.Dispatch<React.SetStateAction<string>>;
  setSize: React.Dispatch<React.SetStateAction<string>>;
  setCondition: React.Dispatch<React.SetStateAction<string>>;
  setCategory: React.Dispatch<React.SetStateAction<string>>;
  setSubcategory: React.Dispatch<React.SetStateAction<string>>;
  setTags: React.Dispatch<React.SetStateAction<string[]>>;
  setSustainabilityTags: React.Dispatch<React.SetStateAction<string[]>>;
  setMaterialComposition: React.Dispatch<React.SetStateAction<string>>;
  setWeightKg: React.Dispatch<React.SetStateAction<string>>;
  setListingMode: React.Dispatch<React.SetStateAction<ListingMode>>;
  setShippingMethod: React.Dispatch<React.SetStateAction<'standard' | 'express' | null>>;
  setShippingPayer: React.Dispatch<React.SetStateAction<'buyer' | 'seller' | null>>;
  setShippingCostText: React.Dispatch<React.SetStateAction<string>>;
  setDispatchDays: React.Dispatch<React.SetStateAction<number | null>>;
  setDeliveryEstimate: React.Dispatch<React.SetStateAction<number | null>>;
  setLocalPickup: React.Dispatch<React.SetStateAction<boolean>>;
  setReturnPolicy: React.Dispatch<React.SetStateAction<ReturnPolicy | null>>;
  setStartingBid: React.Dispatch<React.SetStateAction<string>>;
  setReservePrice: React.Dispatch<React.SetStateAction<string>>;
  setAuctionDurationHours: React.Dispatch<React.SetStateAction<number>>;
  setCoOwnEnabled: React.Dispatch<React.SetStateAction<boolean>>;
  setShareCountInput: React.Dispatch<React.SetStateAction<string>>;
  setSharePriceInput: React.Dispatch<React.SetStateAction<string>>;
  setOfferingWindowHours: React.Dispatch<React.SetStateAction<number>>;
  setAuthPhotos: React.Dispatch<React.SetStateAction<string[]>>;
  setAttributes: React.Dispatch<React.SetStateAction<ListingAttributes>>;
  setScheduledAt: React.Dispatch<React.SetStateAction<string>>;
}

export interface SellDraftPersistenceContext {
  /** Taxonomy category nodes (roots + children) — the id↔name vocabulary
   *  the restore path normalizes `categoryId`/`subcategoryId` through. */
  categoryNodes?: readonly TaxonomyNode[];
}

/**
 * Owns the transient "Saved" indicator state and the draft save/load
 * effects.
 *
 * Restore semantics: the persisted draft is applied on mount through
 * `readSellDraft` (typed coercion + taxonomy-id normalization + honest
 * media records — no `uri.startsWith('http')` fabrication). While the
 * screen stays mounted the hook watches the store slice so external draft
 * writes (another surface updating the shared sell draft) are picked up
 * without a remount. External updates win ONLY for fields the user has not
 * touched this session — a field is untouched when its current local value
 * still equals the value this hook last committed.
 *
 * Persist semantics: field changes rebuild the pending patch immediately
 * but the store write is debounced (~400ms trailing edge) and flushed on
 * unmount, so rapid typing costs one write per pause instead of one per
 * keystroke. The "Saved" indicator fires on commit, not on schedule — it
 * only ever claims a write that actually happened.
 */
export function useSellDraftPersistence(
  values: SellDraftPersistenceValues,
  setters: SellDraftPersistenceSetters,
  ctx?: SellDraftPersistenceContext,
) {
  const sellDraft = useStore((s) => s.sellDraft);
  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const categoryNodes = ctx?.categoryNodes;

  const [draftSavedVisible, setDraftSavedVisible] = useState(false);
  const draftSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The suppress-generation this instance mounted under. commitPersist
  // drops its write when the module counter has moved since — i.e. when a
  // publish success externally cleared the draft this instance was
  // mirroring (see suppressSellDraftPersistence above).
  const mountedGenerationRef = useRef(draftPersistGeneration);

  // Signature of the draft this hook last wrote to the store, and the local
  // values snapshot at that moment — together they define "untouched".
  const lastPersistedSigRef = useRef<string | null>(null);
  const lastPersistedValuesRef = useRef<SellDraftPersistenceValues | null>(null);
  const hydratedRef = useRef(false);
  const categoryNodesRef = useRef<readonly TaxonomyNode[]>(categoryNodes ?? []);
  useEffect(() => {
    categoryNodesRef.current = categoryNodes ?? [];
  }, [categoryNodes]);

  const applyStoreDraft = useMemo(() => {
    const apply = (draft: DraftListing | Record<string, unknown>) => {
      const { fields, media } = readSellDraft(draft, {
        categoryNodes: categoryNodesRef.current,
      });
      if (media.items.length > 0) {
        setters.setMediaDraftItems(media.items);
      }
      const nextSetters: Record<SellDraftFieldKey, (v: never) => void> = {
        title: setters.setTitle,
        desc: setters.setDesc,
        price: setters.setPrice,
        originalPrice: setters.setOriginalPrice,
        minOfferPct: setters.setMinOfferPct,
        acceptsOffers: setters.setAcceptsOffers,
        brand: setters.setBrand,
        size: setters.setSize,
        condition: setters.setCondition,
        category: setters.setCategory,
        subcategory: setters.setSubcategory,
        tags: setters.setTags,
        sustainabilityTags: setters.setSustainabilityTags,
        materialComposition: setters.setMaterialComposition,
        weightKg: setters.setWeightKg,
        listingMode: setters.setListingMode,
        shippingMethod: setters.setShippingMethod,
        shippingPayer: setters.setShippingPayer,
        shippingCostText: setters.setShippingCostText,
        dispatchDays: setters.setDispatchDays,
        deliveryEstimate: setters.setDeliveryEstimate,
        localPickup: setters.setLocalPickup,
        returnPolicy: setters.setReturnPolicy,
        startingBid: setters.setStartingBid,
        reservePrice: setters.setReservePrice,
        auctionDurationHours: setters.setAuctionDurationHours,
        coOwnEnabled: setters.setCoOwnEnabled,
        shareCountInput: setters.setShareCountInput,
        sharePriceInput: setters.setSharePriceInput,
        offeringWindowHours: setters.setOfferingWindowHours,
        authPhotos: setters.setAuthPhotos,
        attributes: setters.setAttributes,
        scheduledAt: setters.setScheduledAt,
      };
      for (const field of SELL_DRAFT_FIELD_KEYS) {
        const value = fields[field];
        if (value !== undefined) nextSetters[field](value as never);
      }
    };
    return apply;
  // Restore setters are stable useState dispatches; the apply closure is
  // created once so the mount effect and store subscription share it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -- draft restore on mount -- */
  useEffect(() => {
    applyStoreDraft(sellDraft);
    hydratedRef.current = true;
    // Restore runs once on mount; sellDraft at mount time is the persisted draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -- external draft re-sync while mounted -- */
  useEffect(() => {
    if (!hydratedRef.current) return;
    const sig = sellDraftSignature(sellDraft);
    if (sig === lastPersistedSigRef.current) return;
    // The store changed outside this hook's persist effect. Re-apply only
    // fields the user has not edited since the last commit.
    const last = lastPersistedValuesRef.current;
    if (!last) return;
    const draft = sellDraft as Record<string, unknown>;
    let hasExternalChange = false;
    // `(v: never) => void` accepts every Dispatch<SetStateAction<T>> by
    // parameter contravariance; the call site casts the store value once.
    const nextSetters: Record<SellDraftFieldKey, (v: never) => void> = {
      title: setters.setTitle,
      desc: setters.setDesc,
      price: setters.setPrice,
      originalPrice: setters.setOriginalPrice,
      minOfferPct: setters.setMinOfferPct,
      acceptsOffers: setters.setAcceptsOffers,
      brand: setters.setBrand,
      size: setters.setSize,
      condition: setters.setCondition,
      category: setters.setCategory,
      subcategory: setters.setSubcategory,
      tags: setters.setTags,
      sustainabilityTags: setters.setSustainabilityTags,
      materialComposition: setters.setMaterialComposition,
      weightKg: setters.setWeightKg,
      listingMode: setters.setListingMode,
      shippingMethod: setters.setShippingMethod,
      shippingPayer: setters.setShippingPayer,
      shippingCostText: setters.setShippingCostText,
      dispatchDays: setters.setDispatchDays,
      deliveryEstimate: setters.setDeliveryEstimate,
      localPickup: setters.setLocalPickup,
      returnPolicy: setters.setReturnPolicy,
      startingBid: setters.setStartingBid,
      reservePrice: setters.setReservePrice,
      auctionDurationHours: setters.setAuctionDurationHours,
      coOwnEnabled: setters.setCoOwnEnabled,
      shareCountInput: setters.setShareCountInput,
      sharePriceInput: setters.setSharePriceInput,
      offeringWindowHours: setters.setOfferingWindowHours,
      authPhotos: setters.setAuthPhotos,
      attributes: setters.setAttributes,
      scheduledAt: setters.setScheduledAt,
    };
    for (const field of SELL_DRAFT_FIELD_KEYS) {
      const storeKey = SELL_DRAFT_STORE_KEY[field];
      let externalValue = draft[storeKey];
      if (externalValue === undefined) continue;
      // External writes may carry the legacy display-name spelling for
      // category fields — normalize to the id contract before comparing,
      // so a name→id write is not mistaken for a semantic change and vice
      // versa.
      if (field === 'category' && typeof externalValue === 'string') {
        externalValue = resolveCategoryId(externalValue, categoryNodesRef.current);
      } else if (field === 'subcategory' && typeof externalValue === 'string') {
        externalValue = resolveSubcategoryId(externalValue, categoryNodesRef.current);
      }
      const localValue = values[field];
      const persistedValue = last[field];
      // Object-valued fields (the attributes map) compare structurally —
      // a fresh {} per render would otherwise read as perpetually changed.
      const sameValue = (a: unknown, b: unknown) =>
        a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      const untouched = sameValue(localValue, persistedValue);
      const differs = !sameValue(externalValue, persistedValue);
      if (untouched && differs) {
        nextSetters[field](externalValue as never);
        hasExternalChange = true;
      }
    }
    if (hasExternalChange) {
      // Adopt the external signature so this update is not re-applied.
      lastPersistedSigRef.current = sig;
    }
  }, [sellDraft, values, setters]);

  /* -- persist draft on change (debounced, trailing edge) -- */
  const isInitialMountRef = useRef(true);
  const pendingRef = useRef<{ patch: DraftListing; values: SellDraftPersistenceValues } | null>(null);

  // The debounce consumes a value, not an action: a memoized snapshot of
  // the field bag whose identity changes exactly when a persisted field
  // does. `values` itself is a fresh bag every render and cannot be a dep —
  // the field list below is the same contract the persist effect uses.
  // The snapshot is only a commit trigger; the patch always comes from the
  // freshest pendingRef so an unmount flush never writes stale fields.
  const persistSnapshot = useMemo(
    () => values,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [values.mediaDraftItems, values.title, values.desc, values.price, values.originalPrice, values.minOfferPct, values.acceptsOffers, values.brand, values.size, values.condition, values.category, values.subcategory, values.tags, values.sustainabilityTags, values.listingMode, values.shippingMethod, values.shippingPayer, values.shippingCostText, values.dispatchDays, values.deliveryEstimate, values.localPickup, values.returnPolicy, values.startingBid, values.reservePrice, values.auctionDurationHours, values.coOwnEnabled, values.shareCountInput, values.sharePriceInput, values.offeringWindowHours, values.authPhotos, values.attributes, values.scheduledAt],
  );
  const debouncedPersistSnapshot = useDebouncedValue(
    persistSnapshot,
    SELL_DRAFT_PERSIST_DEBOUNCE_MS,
  );

  const commitPersist = useCallback(
    (flashSaved: boolean) => {
      const pending = pendingRef.current;
      if (!pending) return;
      // Externally cleared (publish succeeded and suppressed this
      // generation): discard the pending patch — never resurrect the
      // draft with stale fields and empty media on the unmount flush.
      if (draftPersistGeneration !== mountedGenerationRef.current) {
        pendingRef.current = null;
        return;
      }
      pendingRef.current = null;
      updateSellDraft(pending.patch);
      lastPersistedSigRef.current = sellDraftSignature(pending.patch);
      lastPersistedValuesRef.current = pending.values;
      // The "Saved" flash only fires on a committed write — it is never
      // shown for a change still inside the debounce window.
      if (flashSaved) {
        setDraftSavedVisible(true);
        if (draftSavedTimerRef.current) clearTimeout(draftSavedTimerRef.current);
        draftSavedTimerRef.current = setTimeout(() => setDraftSavedVisible(false), 1500);
      }
    },
    [updateSellDraft],
  );

  useEffect(() => {
    pendingRef.current = { patch: buildSellDraftPatch(values), values };
    // Mount: persist the (just-restored) values synchronously so the
    // persisted-signature baseline is stamped before any external write
    // can merge — but no "Saved" flash for a write the user didn't make.
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      commitPersist(false);
    }
  }, [values.mediaDraftItems, values.title, values.desc, values.price, values.originalPrice, values.minOfferPct, values.acceptsOffers, values.brand, values.size, values.condition, values.category, values.subcategory, values.tags, values.sustainabilityTags, values.listingMode, values.shippingMethod, values.shippingPayer, values.shippingCostText, values.dispatchDays, values.deliveryEstimate, values.localPickup, values.returnPolicy, values.startingBid, values.reservePrice, values.auctionDurationHours, values.coOwnEnabled, values.shareCountInput, values.sharePriceInput, values.offeringWindowHours, values.authPhotos, values.attributes, values.scheduledAt, commitPersist]);

  // Debounced commit trigger: fires SELL_DRAFT_PERSIST_DEBOUNCE_MS after the
  // last field change — the same trailing edge the hand-rolled timer kept.
  // commitPersist reads pendingRef, which the effect above refreshes on
  // every change, so the committed patch is always the latest one. On mount
  // this is a no-op: the persist effect above has already committed and
  // cleared pendingRef before this effect first runs.
  const didMountPersistRef = useRef(false);
  useEffect(() => {
    if (!didMountPersistRef.current) {
      didMountPersistRef.current = true;
      return;
    }
    commitPersist(true);
  }, [debouncedPersistSnapshot, commitPersist]);

  // Unmount: cancel the indicator timer and flush any pending write so the
  // tail of a fast edit is never lost inside the debounce window.
  useEffect(() => {
    return () => {
      if (draftSavedTimerRef.current) clearTimeout(draftSavedTimerRef.current);
      commitPersist(false);
    };
  }, [commitPersist]);

  return { draftSavedVisible };
}
