import { useState, useCallback, useMemo } from 'react';
import type { ListingApiItem } from '../../services/listingsApi';
import type {
  EditListingFieldValues,
  EditListingPickerMode,
} from '../../components/listing/editListingViewModels';
import { hydrateEditListingFields } from '../../components/listing/editListingViewModels';

/**
 * Owns the local useState slots for the edit-listing form: title, description,
 * price, originalPrice, category, subcategory, brand, size, condition,
 * sustainability/material/weight, shipping and the bottom-sheet picker mode.
 * Mirrors useSellFormState — returns a flat bag of values and setters so the
 * orchestrator destructures and uses them exactly as inline useState would.
 *
 * EVERY setter clears the shared `errorMsg` — a picker or toggle fix
 * invalidates a stale inline error exactly like a free-text edit does;
 * leaving picker setters out (the previous behaviour) let a fixed field
 * keep showing the error it had already resolved.
 */
export function useEditListingForm() {
  const [title, setTitleRaw] = useState('');
  const [description, setDescriptionRaw] = useState('');
  const [price, setPriceRaw] = useState('');
  const [originalPrice, setOriginalPriceRaw] = useState('');
  const [minOfferPct, setMinOfferPctRaw] = useState('');
  const [acceptsOffers, setAcceptsOffersRaw] = useState(true);
  const [category, setCategoryRaw] = useState('');
  const [subcategory, setSubcategoryRaw] = useState('');
  const [brand, setBrandRaw] = useState('');
  const [size, setSizeRaw] = useState('');
  const [condition, setConditionRaw] = useState('');
  const [sustainabilityTags, setSustainabilityTagsRaw] = useState<string[]>([]);
  const [materialComposition, setMaterialCompositionRaw] = useState('');
  const [weightKg, setWeightKgRaw] = useState('');
  const [shippingMethod, setShippingMethodRaw] = useState<'standard' | 'express' | null>(null);
  const [shippingPayer, setShippingPayerRaw] = useState<'buyer' | 'seller' | null>(null);
  const [pickerMode, setPickerMode] = useState<EditListingPickerMode>(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Any field edit invalidates a stale inline error — free-text, picker
  // selection and toggle alike.
  const setTitle = useCallback((v: string) => { setTitleRaw(v); setErrorMsg(''); }, []);
  const setDescription = useCallback((v: string) => { setDescriptionRaw(v); setErrorMsg(''); }, []);
  const setPrice = useCallback((v: string) => { setPriceRaw(v); setErrorMsg(''); }, []);
  const setOriginalPrice = useCallback((v: string) => { setOriginalPriceRaw(v); setErrorMsg(''); }, []);
  const setMinOfferPct = useCallback((v: string) => { setMinOfferPctRaw(v); setErrorMsg(''); }, []);
  const setAcceptsOffers = useCallback((v: boolean) => { setAcceptsOffersRaw(v); setErrorMsg(''); }, []);
  const setCategory = useCallback((v: string) => { setCategoryRaw(v); setErrorMsg(''); }, []);
  const setSubcategory = useCallback((v: string) => { setSubcategoryRaw(v); setErrorMsg(''); }, []);
  const setBrand = useCallback((v: string) => { setBrandRaw(v); setErrorMsg(''); }, []);
  const setSize = useCallback((v: string) => { setSizeRaw(v); setErrorMsg(''); }, []);
  const setCondition = useCallback((v: string) => { setConditionRaw(v); setErrorMsg(''); }, []);
  const setSustainabilityTags = useCallback((v: string[]) => { setSustainabilityTagsRaw(v); setErrorMsg(''); }, []);
  const setMaterialComposition = useCallback((v: string) => { setMaterialCompositionRaw(v); setErrorMsg(''); }, []);
  const setWeightKg = useCallback((v: string) => { setWeightKgRaw(v); setErrorMsg(''); }, []);
  const setShippingMethod = useCallback((v: 'standard' | 'express' | null) => { setShippingMethodRaw(v); setErrorMsg(''); }, []);
  const setShippingPayer = useCallback((v: 'buyer' | 'seller' | null) => { setShippingPayerRaw(v); setErrorMsg(''); }, []);

  /** Hydrate every field slot from a freshly fetched listing record. The
   *  taxonomy category names let the hydration resolve a stored raw value
   *  to the canonical display name (case-insensitive). */
  const hydrate = useCallback((l: ListingApiItem, categoryNames: string[] = []) => {
    const f = hydrateEditListingFields(l, categoryNames);
    setTitleRaw(f.title);
    setDescriptionRaw(f.description);
    setPriceRaw(f.price);
    setOriginalPriceRaw(f.originalPrice);
    setMinOfferPctRaw(f.minOfferPct);
    setAcceptsOffersRaw(f.acceptsOffers);
    setCategoryRaw(f.category);
    setSubcategoryRaw(f.subcategory);
    setBrandRaw(f.brand);
    setSizeRaw(f.size);
    setConditionRaw(f.condition);
    setSustainabilityTagsRaw(f.sustainabilityTags);
    setMaterialCompositionRaw(f.materialComposition);
    setWeightKgRaw(f.weightKg);
    setShippingMethodRaw(f.shippingMethod);
    setShippingPayerRaw(f.shippingPayer);
  }, []);

  const values: EditListingFieldValues = useMemo(() => ({
    title,
    description,
    price,
    originalPrice,
    minOfferPct,
    acceptsOffers,
    category,
    subcategory,
    brand,
    size,
    condition,
    sustainabilityTags,
    materialComposition,
    weightKg,
    shippingMethod,
    shippingPayer }),
  [title, description, price, originalPrice, minOfferPct, acceptsOffers, category, subcategory, brand, size, condition, sustainabilityTags, materialComposition, weightKg, shippingMethod, shippingPayer]);

  return {
    values,
    title, setTitle,
    description, setDescription,
    price, setPrice,
    originalPrice, setOriginalPrice,
    minOfferPct, setMinOfferPct,
    acceptsOffers, setAcceptsOffers,
    category, setCategory,
    subcategory, setSubcategory,
    brand, setBrand,
    size, setSize,
    condition, setCondition,
    sustainabilityTags, setSustainabilityTags,
    materialComposition, setMaterialComposition,
    weightKg, setWeightKg,
    shippingMethod, setShippingMethod,
    shippingPayer, setShippingPayer,
    pickerMode, setPickerMode,
    errorMsg, setErrorMsg,
    hydrate };
}
