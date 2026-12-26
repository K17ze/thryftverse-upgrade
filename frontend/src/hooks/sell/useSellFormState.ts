import { useState, useCallback } from 'react';
import type { ListingMode } from '../../constants/listingModes';
import type { ListingAttributes } from '../../services/categoryAttributes';
import type { ReturnPolicy } from '../../components/sell/shippingOptionsModel';

/**
 * Owns the local useState slots for the sell listing form: title, description,
 * price, tags, brand, size, condition, shipping, co-own fields, and auction
 * fields. Returns a flat bag of values, setters, and a reset function so the
 * orchestrator can destructure and use them exactly as inline useState would.
 */
export function useSellFormState() {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  /** Minimum offer the seller will consider, as % of list price (0–100).
   *  Raw input string; '' means "no floor" — maps to `minOfferPct` on the
   *  listing create/patch contract. */
  const [minOfferPct, setMinOfferPct] = useState('');
  /** Seller offer opt-out (migration 378). Default true = platform norm;
   *  false maps to `acceptsOffers: false` and closes the Make-offer path. */
  const [acceptsOffers, setAcceptsOffers] = useState(true);
  const [tags, setTags] = useState<string[]>([]);
  const [sustainabilityTags, setSustainabilityTags] = useState<string[]>([]);
  /** Seller-declared material composition (free text) — a real listings
   *  column the create contract has always accepted (POST /listings
   *  materialComposition) but the create form collected nowhere. Mirrors the
   *  edit flow's sustainability inputs. */
  const [materialComposition, setMaterialComposition] = useState('');
  /** Raw seller input for parcel weight in kg; '' = undeclared. The publish
   *  path folds it to a number (the backend validates positive, ≤ 1000). */
  const [weightKg, setWeightKg] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [category, setCategory] = useState<string>('');
  const [subcategory, setSubcategory] = useState<string>('');
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [condition, setCondition] = useState('');
  const [shippingMethod, setShippingMethod] = useState<'standard' | 'express' | null>(null);
  const [shippingPayer, setShippingPayer] = useState<'buyer' | 'seller' | null>(null);
  /** Seller-declared postage cost in pounds (migration 424); '' = not
   *  declared. The publish path folds it to integer pence. */
  const [shippingCostText, setShippingCostText] = useState('');
  const [shippingSheetOpen, setShippingSheetOpen] = useState(false);
  /** Handling time the seller states, in business days. null = no statement,
   *  so nothing is sent and no dispatch claim appears on the listing. */
  const [dispatchDays, setDispatchDays] = useState<number | null>(null);
  /** Delivery expectation the seller states, in days. null = nothing stated:
   *  no transit estimate is published, because this flow will not state a
   *  shipping speed on the seller's behalf. */
  const [deliveryEstimate, setDeliveryEstimate] = useState<number | null>(null);
  /** In-person collection offered for this item. */
  const [localPickup, setLocalPickup] = useState(false);
  /** The seller's own returns terms. null = never authored, which keeps the
   *  listing on the platform policy rather than a terms page we invented. */
  const [returnPolicy, setReturnPolicy] = useState<ReturnPolicy | null>(null);

  const [listingMode, setListingMode] = useState<ListingMode>('sell_now');

  const [coOwnEnabled, setCoOwnEnabled] = useState(false);
  const [shareCountInput, setShareCountInput] = useState('');
  const [sharePriceInput, setSharePriceInput] = useState('');
  const [offeringWindowHours, setOfferingWindowHours] = useState(48);
  const [authPhotos, setAuthPhotos] = useState<string[]>([]);

  const [startingBid, setStartingBid] = useState('');
  const [reservePrice, setReservePrice] = useState('');
  const [auctionDurationHours, setAuctionDurationHours] = useState(48);

  /** Structured item specifics authored against the resolved category
   *  schema (services/categoryAttributes.ts). Values are the registry's
   *  scalar union — a key with no value yet is simply absent from the
   *  map; `undefined` is never stored as a value. */
  const [attributes, setAttributes] = useState<ListingAttributes>({});
  /** Seller-chosen go-live instant (ISO-8601). '' = list immediately. */
  const [scheduledAt, setScheduledAt] = useState('');

  const reset = useCallback(() => {
    setTitle('');
    setDesc('');
    setPrice('');
    setOriginalPrice('');
    setMinOfferPct('');
    setAcceptsOffers(true);
    setTags([]);
    setSustainabilityTags([]);
    setMaterialComposition('');
    setWeightKg('');
    setTagInput('');
    setCategory('');
    setSubcategory('');
    setBrand('');
    setSize('');
    setCondition('');
    setShippingMethod(null);
    setShippingPayer(null);
    setShippingSheetOpen(false);
    setDispatchDays(null);
    setDeliveryEstimate(null);
    setLocalPickup(false);
    setReturnPolicy(null);
    setListingMode('sell_now');
    setCoOwnEnabled(false);
    setShareCountInput('');
    setSharePriceInput('');
    setOfferingWindowHours(48);
    setAuthPhotos([]);
    setStartingBid('');
    setReservePrice('');
    setAuctionDurationHours(48);
    setAttributes({});
    setScheduledAt('');
  }, []);

  return {
    values: {
      title,
      desc,
      price,
      originalPrice,
      minOfferPct,
      acceptsOffers,
      tags,
      sustainabilityTags,
      materialComposition,
      weightKg,
      tagInput,
      category,
      subcategory,
      brand,
      size,
      condition,
      shippingMethod,
      shippingPayer,
      shippingCostText,
      shippingSheetOpen,
      dispatchDays,
      deliveryEstimate,
      localPickup,
      returnPolicy,
      listingMode,
      coOwnEnabled,
      shareCountInput,
      sharePriceInput,
      offeringWindowHours,
      authPhotos,
      startingBid,
      reservePrice,
      auctionDurationHours,
      attributes,
      scheduledAt,
    },
    setters: {
      setTitle,
      setDesc,
      setPrice,
      setOriginalPrice,
      setMinOfferPct,
      setAcceptsOffers,
      setTags,
      setSustainabilityTags,
      setMaterialComposition,
      setWeightKg,
      setTagInput,
      setCategory,
      setSubcategory,
      setBrand,
      setSize,
      setCondition,
      setShippingMethod,
      setShippingPayer,
      setShippingCostText,
      setShippingSheetOpen,
      setDispatchDays,
      setDeliveryEstimate,
      setLocalPickup,
      setReturnPolicy,
      setListingMode,
      setCoOwnEnabled,
      setShareCountInput,
      setSharePriceInput,
      setOfferingWindowHours,
      setAuthPhotos,
      setStartingBid,
      setReservePrice,
      setAuctionDurationHours,
      setAttributes,
      setScheduledAt,
    },
    reset,
  };
}
