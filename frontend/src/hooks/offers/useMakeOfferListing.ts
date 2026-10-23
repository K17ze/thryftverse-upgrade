import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction } from 'react';
import {
  fetchListingByIdFromApi,
  type ListingApiItem,
  type ListingSeller } from '../../services/listingsApi';
import {
  calculateOfferSummaryFromDisplay,
  convertGbpToDisplayAmount } from '../../utils/currencyAuthoringFlows';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface MakeOfferListingResult {
  /** The fetched listing detail, exactly as the server returned it. Typed, so the
   *  counterparty fields the detail route already emits are visible to the screen
   *  instead of being reached through an untyped object. */
  listing: ListingApiItem | null;
  /** The listing's seller as the detail route states it — id, name, avatar, and whatever
   *  standing the listing read carries. Null until the listing is fetched, and null when
   *  the row has no seller to name. The offer flow composes its counterparty from here:
   *  an offer is an agreement with a person, and the record names that person. */
  sellerId: string | null;
  seller: ListingSeller | null;
  isLoading: boolean;
  offerPrice: string;
  setOfferPrice: Dispatch<SetStateAction<string>>;
  isMountedRef: MutableRefObject<boolean>;
  numericOffer: number;
  numericOfferGbp: number;
  platformChargeGbp: number;
  total: number;
  discountPct: number | null;
  /** Live listing price in GBP once fetched — falls back to the route
   *  param. All money math (seed, cap, discount, summary) must read this,
   *  never the possibly-stale navigation payload. */
  livePriceGbp: number;
  itemImageUri: string | undefined;
}

/**
 * Listing + offer-amount state for MakeOfferScreen: fetches the listing,
 * seeds the default offer amount (midpoint between the previous offer and
 * asking price for counters), and derives the GBP summary + discount
 * percentage shown live while the buyer edits the amount.
 */
export function useMakeOfferListing(params: {
  itemId: string;
  price: number;
  isCounterOffer: boolean;
  previousOffer: number | undefined;
}): MakeOfferListingResult {
  const { itemId, price, isCounterOffer, previousOffer } = params;
  const { currencyCode, fxRates } = useCurrencyContext();
  const { t } = useAppTranslation('offers');
  const { show } = useToast();
  const [offerPrice, setOfferPriceState] = useState('');
  const [listing, setListing] = useState<ListingApiItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const isMountedRef = useRef(true);
  // True once the user has typed/tapped an amount — the live-price reseed
  // must never stomp an in-progress edit.
  const userEditedRef = useRef(false);
  const setOfferPrice = useCallback((value: SetStateAction<string>) => {
    userEditedRef.current = true;
    setOfferPriceState(value);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    setIsLoading(true);
    fetchListingByIdFromApi(itemId)
      .then((res) => {
        if (!mounted) return;
        if (res.ok && res.listing) setListing(res.listing);
      })
      .catch(() => { if (mounted) show(t('offers:make.toast.couldNotLoadListing'), 'error'); })
      .finally(() => { if (mounted) setIsLoading(false); });
    return () => { mounted = false; };
  }, [itemId, show, t]);

  // The counterparty of an offer is a person, and the listing row names one: `seller_id`
  // is a column on the row and GET /listings/:id joins the account beside it. Read from the
  // fetched listing, never from the navigation payload — a route param carries whatever was
  // true when the buyer tapped, and a seller's name, avatar and standing are the seller's
  // own record to state. Null is the honest value while the detail read is in flight or when
  // the row has no seller account joined: the offer surface then says nothing about the
  // counterparty rather than inventing one (§11).
  const sellerId = listing?.sellerId ?? null;
  const seller = listing?.seller ?? null;

  // Live listing price wins over the navigation payload — the param can be
  // stale by minutes (price drop between PDP tap and sheet submit).
  const livePriceGbp =
    listing && Number.isFinite(listing.priceGbp) && listing.priceGbp > 0
      ? listing.priceGbp
      : price;

  useEffect(() => {
    if (userEditedRef.current) return;
    // For counter-offers, default to halfway between previous offer and asking price
    const basePrice = isCounterOffer && previousOffer ? (previousOffer + livePriceGbp) / 2 : livePriceGbp;
    const defaultOffer = convertGbpToDisplayAmount(basePrice, currencyCode, fxRates);
    setOfferPriceState((Number.isFinite(defaultOffer) ? defaultOffer : basePrice).toFixed(2));
  }, [currencyCode, fxRates, livePriceGbp, isCounterOffer, previousOffer]);

  const numericOffer = parseFloat(offerPrice) || 0;
  const {
    offerGbp: numericOfferGbp,
    platformChargeGbp,
    totalGbp: total } = calculateOfferSummaryFromDisplay(numericOffer, currencyCode, fxRates);

  // Discount percentage relative to listing price — key trust signal
  // shown dynamically as the buyer adjusts their offer. Resale
  // marketplaces all show this prominently.
  const discountPct = useMemo(() => {
    if (!livePriceGbp || livePriceGbp <= 0) return null;
    const pct = ((livePriceGbp - numericOfferGbp) / livePriceGbp) * 100;
    if (pct <= 0) return null;
    return Math.round(pct);
  }, [livePriceGbp, numericOfferGbp]);

  // Item image — use listing image if available, fall back to icon
  const itemImageUri = listing?.images?.[0] ?? listing?.imageUrl ?? undefined;

  return {
    listing,
    sellerId,
    seller,
    isLoading,
    offerPrice,
    setOfferPrice,
    isMountedRef,
    numericOffer,
    numericOfferGbp,
    platformChargeGbp,
    total,
    discountPct,
    livePriceGbp,
    itemImageUri };
}
