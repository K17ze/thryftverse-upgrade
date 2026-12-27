import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigation } from '@react-navigation/native';

import { CURRENCIES } from '../../constants/currencies';
import { useStore } from '../../store/useStore';
import type { DraftListing } from '../../store/useStore';
import { useSignupWall } from '../useSignupWall';
import { useSellerTrust, useSellerMomentum } from '../../platform/product';
import { useCurrencyPref } from '../useCurrencyPref';
import { useToast } from '../../context/ToastContext';
import { useListingAutofill } from '../useListingAutofill';
import { useSoldComps } from '../useSoldComps';
import { useConnectivity } from '../useConnectivity';
import { useAIPreferenceEnabled } from '../useAIPreferences';
import { useBackendData } from '../../context/BackendDataContext';
import { useTaxonomy } from '../../context/TaxonomyContext';
import { sizesForCategoryRoute, type TaxonomyNode } from '../../contracts/taxonomy';
import { useFeatureFlag, trackFunnelStep } from '../../analytics';
import { computeCoOwnPricing } from '../../utils/sellScreenLogic';
import { MediaUploadQueue } from '../../services/mediaUploadQueue';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import type { PickerMode } from '../../utils/sellScreenLogic';
import type { ListingMode } from '../../constants/listingModes';

import { useSellFormState } from './useSellFormState';
import { useSellDraftPersistence } from './useSellDraftPersistence';
import { useTagAutocomplete } from './useTagAutocomplete';
import { derivePhotosFromMediaItems } from './listingDraftModel';

/**
 * Context passed into the data hook from the screen. The screen owns the
 * a11y ref and reduced-motion flag because they are render-coupled; the
 * hook owns everything else.
 */
export interface SellScreenDataContext {
  isGuest: boolean;
}

export interface SellScreenDataResult {
  /** Navigation prop (forwarded so actions can navigate). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  navigation: any;
  /** Store draft patcher (used by picker select + publish) — typed to the
   *  DraftListing grammar so a misspelt or wrong-typed key type-errors at
   *  the call site instead of silently landing in the persisted draft. */
  updateSellDraft: (updates: Partial<DraftListing>) => void;
  /** Current user (may be null for guests — gated earlier). */
  currentUser: { id: string } | null;

  /** Form field values + setters (owned by useSellFormState). */
  values: ReturnType<typeof useSellFormState>['values'];
  setters: ReturnType<typeof useSellFormState>['setters'];

  /** Tag autocomplete state. */
  tagSuggestions: ReturnType<typeof useTagAutocomplete>['tagSuggestions'];
  tagSuggestionsVisible: boolean;
  setTagSuggestionsVisible: ReturnType<typeof useTagAutocomplete>['setTagSuggestionsVisible'];
  setTagSuggestions: ReturnType<typeof useTagAutocomplete>['setTagSuggestions'];

  /** Image URIs in user order — DERIVED from `mediaDraftItems`
   *  (derivePhotosFromMediaItems), never a second source of truth. There is
   *  no setter: mutate `mediaDraftItems` and `photos` follows. */
  photos: string[];

  /** Media draft items (rich media objects for the studio) — the single
   *  media source of truth for the sell form. */
  mediaDraftItems: ListingMediaDraftItem[];
  setMediaDraftItems: React.Dispatch<React.SetStateAction<ListingMediaDraftItem[]>>;

  /** Upload queue ref + live queue state. */
  uploadQueueRef: React.MutableRefObject<MediaUploadQueue>;
  queueState: ReturnType<MediaUploadQueue['getState']>;

  /** Inline error state (field-level + banner). */
  errors: Record<string, string>;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  errorMsg: string | null;
  setErrorMsg: React.Dispatch<React.SetStateAction<string | null>>;

  /** Picker sheet mode (null = closed). */
  pickerMode: PickerMode;
  setPickerMode: React.Dispatch<React.SetStateAction<PickerMode>>;

  /** Autofill suggestion from first photo filename. */
  autofillSuggestion: ReturnType<typeof useListingAutofill>;
  autofillDismissed: boolean;
  setAutofillDismissed: React.Dispatch<React.SetStateAction<boolean>>;

  /** Transient "Saved" indicator visibility (from draft persistence). */
  draftSavedVisible: boolean;

  /** Currency preference + symbol. */
  currency: ReturnType<typeof useCurrencyPref>;
  currencySymbol: string;

  /** Connectivity state. */
  isOffline: boolean;
  isConnected: boolean | null;

  /** Toast show helper. */
  showToast: ReturnType<typeof useToast>['show'];

  /** Seller trust data + new-seller flag. */
  sellerTrust: ReturnType<typeof useSellerTrust>['data'];

  /** Seller momentum (Depop listing-screen grammar) — cumulative listings
   *  posted + today's count. Null while loading or for guests; the screen
   *  renders nothing rather than a guessed zero. */
  sellerMomentum: ReturnType<typeof useSellerMomentum>['data'] | null;

  /** Sold comparables for pricing guidance. */
  soldComps: ReturnType<typeof useSoldComps>;

  /** Taxonomy picker vocabulary — display-name option lists for the
   *  BottomSheetPicker. Category/subcategory VALUES held in `values` are
   *  taxonomy ids; these lists are labels only. */
  pickerTaxonomy: {
    category: string[];
    subcategory: string[];
    brand: string[];
    size: string[];
    condition: string[];
  };

  /** Taxonomy category nodes (roots + children) — the id↔name vocabulary
   *  for resolving the stored category/subcategory ids to display labels
   *  and mapping picker selections back to ids. */
  categoryNodes: TaxonomyNode[];

  /** Feature flag — enhanced AI listing assist banner. */
  aiListingAssistEnabled: boolean;

  /** True when the user has meaningful draft content restored. */
  hasDraftContent: boolean;
}

/**
 * Owns the data domain for the sell screen: form state, draft persistence,
 * tag autocomplete, media/upload queue state, taxonomy, sold comps, seller
 * trust, currency, connectivity, feature flags, and the network-restoration
 * + co-own math effects. The screen delegates all data ownership here so
 * it only has to orchestrate rendering.
 */
export function useSellScreenData(
  ctx: SellScreenDataContext,
): SellScreenDataResult {
  const { isGuest } = ctx;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const navigation = useNavigation<any>();
  const { requireAuth } = useSignupWall();

  // Guest gating: creating a listing requires an account. Show the soft
  // signup wall and dismiss the sell screen back to where the user came
  // from. The wall is rendered by the SignupWallProvider at the app root,
  // so it persists after this screen unmounts.
  useEffect(() => {
    if (isGuest) {
      requireAuth('create_listing');
      navigation.goBack();
    } else {
      trackFunnelStep('listing_creation', 'listing_started');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const currentUser = useStore((s) => s.currentUser);
  const { data: sellerTrust } = useSellerTrust(currentUser?.id);
  // Depop listing-screen momentum (OBSERVED via REA): the authenticated
  // seller's own counts — the endpoint reads the caller's identity.
  const { data: sellerMomentum } = useSellerMomentum(!!currentUser?.id);

  const { values, setters } = useSellFormState();
  const {
    title, desc, price, originalPrice, tags, tagInput, category, subcategory, brand, size, condition,
    shippingMethod, shippingPayer, shippingSheetOpen, listingMode, coOwnEnabled,
    shareCountInput, sharePriceInput, offeringWindowHours, authPhotos,
    startingBid, reservePrice, auctionDurationHours,
  } = values;
  const {
    setTitle, setDesc, setPrice, setOriginalPrice, setTags, setTagInput, setCategory,
    setBrand, setSize, setCondition, setShippingMethod, setShippingPayer, setShippingSheetOpen,
    setListingMode, setCoOwnEnabled, setShareCountInput, setSharePriceInput, setOfferingWindowHours,
    setAuthPhotos, setStartingBid, setReservePrice, setAuctionDurationHours,
  } = setters;

  const {
    tagSuggestions, tagSuggestionsVisible, setTagSuggestionsVisible, setTagSuggestions,
  } = useTagAutocomplete(tagInput);

  const [pickerMode, setPickerMode] = useState<PickerMode>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [mediaDraftItems, setMediaDraftItems] = useState<ListingMediaDraftItem[]>([]);

  // `photos` is derived — the image URIs of mediaDraftItems in user order.
  // The previous parallel useState array had to be hand-synced at five
  // sites and could diverge (append used `m.uri`, reorder used
  // `m.publicUrl || m.uri`); a single source removes both the drift and
  // the sync code.
  const photos = useMemo(() => derivePhotosFromMediaItems(mediaDraftItems), [mediaDraftItems]);

  // Taxonomy — single source of truth for category/brand/size/condition
  // picker vocabulary AND the id↔name resolution the draft contract needs.
  // Replaces the per-screen hard-coded arrays that had diverged from the
  // canonical set (audit P2 #25). Hoisted above draft persistence because
  // the restore path normalizes category fields through it.
  const { categories, conditions, sizes, brands } = useTaxonomy();

  const uploadQueueRef = useRef(new MediaUploadQueue());
  const [queueState, setQueueState] = useState(uploadQueueRef.current.getState());
  useEffect(() => {
    const queue = uploadQueueRef.current;
    const unsub = queue.subscribe((s) => setQueueState(s));
    // Resume anything the durable snapshot still holds — picks whose upload
    // was interrupted before publish (process kill, unmount). The bytes land
    // while the seller edits, the same promise the selection-time enqueue in
    // useSellScreenActions makes; offline-parked items stay parked until
    // NetInfo reports recovery. start() awaits the hydration gate, so this
    // is a no-op on a queue with nothing pending.
    queue.start();
    return () => {
      unsub();
      // Stop orphaned workers from uploading in the background after the
      // screen unmounts. The persisted snapshot is preserved so a new queue
      // instance can restore and resume on the next mount.
      queue.destroy();
    };
  }, []);

  const currency = useCurrencyPref();
  const currencySymbol = CURRENCIES[currency.currencyCode].symbol;
  const { isOffline, isConnected } = useConnectivity();
  const { show: showToast } = useToast();

  // ── Network-restoration flush ──
  // When the device transitions from offline → online, flush the persisted
  // offline queue so any write mutations the user authored while disconnected
  // (e.g. a listing creation that was queued instead of submitted) are
  // replayed immediately. If any queued items were successfully processed,
  // surface a toast so the user knows their listing has been published.
  // ── Draft persistence (restore on mount, persist on change) ──
  // Owns the transient "Saved" indicator state and the draft save/load
  // effects. Restores any persisted draft from the store on mount, then
  // persists on every change with a subtle 1.5s "Saved" flash.
  const { draftSavedVisible } = useSellDraftPersistence(
    { mediaDraftItems, ...values },
    { setMediaDraftItems, ...setters },
    { categoryNodes: categories },
  );

  const pickerTaxonomy = useMemo(
    () => ({
      category: categories.filter((n) => n.parentId === null).map((n) => n.name),
      // Children of the currently-selected root category — the sell flow's
      // "Type" row. `category` holds the taxonomy id now, so the filter is
      // a direct parentId match (previously resolved name → id). Empty
      // when no category is picked or it has no children.
      subcategory: categories
        .filter((n) => n.parentId === category)
        .map((n) => n.name),
      brand: brands.map((n) => n.name),
      // Category-aware routing (wave 81): the Size picker offers the family
      // the picked category's sizes belong to — shoes pick UK/EU, clothing
      // picks alpha — instead of one flat 38-item list. No category picked
      // (or none the taxonomy carries a family for) keeps the full list.
      size: sizesForCategoryRoute(sizes, categories, category, subcategory).map((n) => n.name),
      condition: conditions.map((n) => n.name),
    }),
    [categories, conditions, sizes, brands, category, subcategory],
  );

  // AI autofill suggestions from first photo filename — category hints are
  // gated through the taxonomy vocabulary so a filename heuristic can never
  // inject a string the picker/server cannot represent.
  const autofillSuggestion = useListingAutofill(mediaDraftItems, {
    categoryNames: pickerTaxonomy.category,
  });
  const [autofillDismissed, setAutofillDismissed] = useState(false);

  // Feature flag — gates the enhanced AI listing assist banner. Defaults to
  // false (current autofill-only behaviour) when PostHog is not loaded. The
  // banner is the "Listing suggestions" entry point, so it ALSO honours the
  // user's device-local listingSuggestions preference
  // (@thryftverse/ai_prefs): with the preference off the banner stays hidden
  // regardless of the rollout flag. Both hooks run unconditionally (rules of
  // hooks); the combination is a plain boolean AND.
  const aiListingAssistFeatureEnabled = useFeatureFlag('ai_listing_assist');
  const listingSuggestionsEnabled = useAIPreferenceEnabled('listingSuggestions');
  const aiListingAssistEnabled =
    aiListingAssistFeatureEnabled && listingSuggestionsEnabled;

  // ── Draft content detection ──
  // Shows a "draft in progress" hint when the user has meaningful draft
  // content (at least a title or photos). The draft is auto-restored on
  // mount, so this confirms to the user that their previous work is back.
  const hasDraftContent = useMemo(() =>
    Boolean(title.trim() || mediaDraftItems.length > 0 || price.trim()),
    [title, mediaDraftItems.length, price],
  );

  // Reset dismiss when photos change (new photo -> new suggestions)
  useEffect(() => {
    if (mediaDraftItems.length === 0) {
      setAutofillDismissed(false);
    }
  }, [mediaDraftItems.length]);

  // Sold comparables for pricing guidance -- derived from real backend data
  const { listings: backendListings } = useBackendData();
  const soldComps = useSoldComps(backendListings, category || undefined, brand || undefined);

  /* -- co-own bidirectional math -- */
  useEffect(() => {
    if (listingMode !== 'co_own') return;
    const { calculatedPrice, calculatedSharePrice } = computeCoOwnPricing(price, shareCountInput, sharePriceInput);
    if (calculatedPrice !== null && calculatedPrice !== price) {
      setPrice(calculatedPrice);
      return;
    }
    if (calculatedSharePrice !== null && calculatedSharePrice !== sharePriceInput) {
      setSharePriceInput(calculatedSharePrice);
    }
  }, [price, shareCountInput, sharePriceInput, listingMode]);

  useEffect(() => {
    setCoOwnEnabled(listingMode === 'co_own');
  }, [listingMode]);

  return {
    navigation,
    updateSellDraft,
    currentUser,
    values,
    setters,
    tagSuggestions,
    tagSuggestionsVisible,
    setTagSuggestionsVisible,
    setTagSuggestions,
    photos,
    mediaDraftItems,
    setMediaDraftItems,
    uploadQueueRef,
    queueState,
    errors,
    setErrors,
    errorMsg,
    setErrorMsg,
    pickerMode,
    setPickerMode,
    autofillSuggestion,
    autofillDismissed,
    setAutofillDismissed,
    draftSavedVisible,
    currency,
    currencySymbol,
    isOffline,
    isConnected,
    showToast,
    sellerTrust,
    sellerMomentum: sellerMomentum ?? null,
    soldComps,
    pickerTaxonomy,
    categoryNodes: categories,
    aiListingAssistEnabled,
    hasDraftContent,
  };
}
