import { useMemo, useEffect, useCallback } from 'react';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  evaluatePriceVsMarket,
  computeDiscount,
  type PriceVsMarket,
} from '../../utils/sellScreenLogic';
import {
  evaluateListingCompleteness,
  evaluatePublishReady,
  LISTING_FIELD_LABEL_KEYS,
  type ListingFieldValues,
  type ListingFieldKey,
  type ListingCompletenessResult,
} from './listingValidation';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SoldCompsResult } from '../useSoldComps';
import type { useSellFormState } from './useSellFormState';

type FormValues = ReturnType<typeof useSellFormState>['values'];

export interface SellScreenFormParams {
  values: FormValues;
  photos: string[];
  soldComps: SoldCompsResult;
  errors: Record<string, string>;
  errorMsg: string | null;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setErrorMsg: React.Dispatch<React.SetStateAction<string | null>>;
}

export interface SellScreenFormResult {
  hasBasePhotos: boolean;
  hasDescription: boolean;
  numericPrice: number;
  hasValidPrice: boolean;
  numericStartingBid: number;
  hasValidStartingBid: boolean;
  parsedShareCount: number;
  hasValidShareCount: boolean;
  parsedSharePrice: number;
  hasValidSharePrice: boolean;
  coOwnFinancialReady: boolean;
  coOwnAuthReady: boolean;
  priceVsMarket: PriceVsMarket;
  completeness: ListingCompletenessResult;
  publishReady: boolean;
  /** i18n-keyed label builder — resolves `sell:form.fields.*` for a
   *  ListingFieldKey at call time (locale changes propagate). F2 renders
   *  this anywhere a missing-field name must be shown. */
  fieldLabel: (field: ListingFieldKey) => string;
  completenessLabel: string;
  recommendedLabel: string | null;
  /** Publish-blocking error that lives inside the collapsed "enhance"
   *  section (today: the minOfferPct floor). F2 renders this on the
   *  enhance-section header row so a hidden-field error is still
   *  discoverable without expanding the section. */
  enhanceError: string | null;
  hasDiscount: boolean;
  discountPercent: number;
}

/**
 * Owns the validation/computed-value domain for the sell screen: field-level
 * validity flags, category-aware completeness evaluation, publish-readiness
 * derivation, price-vs-market guidance, discount preview, and the effect that
 * auto-clears errors once the listing becomes publish-ready. The screen and
 * actions hook consume these computed values so neither duplicates the logic.
 *
 * Validation itself lives in `listingValidation.ts` — this hook wires the
 * form's values into those shared functions (the same ones bulk/AI flows
 * consume) rather than owning a private grammar.
 */
export function useSellScreenForm(params: SellScreenFormParams): SellScreenFormResult {
  const { values, photos, soldComps, errors, setErrors } = params;
  const { t: tSell } = useAppTranslation('sell');
  const {
    title, desc, price, originalPrice, category, subcategory, brand, size, condition,
    shippingMethod, shippingPayer, listingMode, shareCountInput, sharePriceInput,
    authPhotos, startingBid,
  } = values;

  /* -- validation computed -- */
  const hasBasePhotos = photos.length > 0;
  const hasDescription = desc.trim().length >= 10;
  const numericPrice = Number(sanitizeDecimalInput(price));
  const hasValidPrice = Number.isFinite(numericPrice) && numericPrice > 0;
  const numericStartingBid = Number(sanitizeDecimalInput(startingBid));
  const hasValidStartingBid = Number.isFinite(numericStartingBid) && numericStartingBid > 0;
  const parsedShareCount = Math.floor(Number(shareCountInput));
  const hasValidShareCount = Number.isFinite(parsedShareCount) && parsedShareCount > 0;
  const parsedSharePrice = Number(sanitizeDecimalInput(sharePriceInput));
  const hasValidSharePrice = Number.isFinite(parsedSharePrice) && parsedSharePrice > 0;
  const coOwnFinancialReady = listingMode !== 'co_own' || (hasValidShareCount && hasValidSharePrice);
  const coOwnAuthReady = listingMode !== 'co_own' || authPhotos.length > 0;

  const priceVsMarket = useMemo(() => {
    return evaluatePriceVsMarket(soldComps.hasComps, hasValidPrice, numericPrice, soldComps.minPrice, soldComps.maxPrice);
  }, [soldComps, hasValidPrice, numericPrice]);

  // ── Category-aware completeness (Phase 5 WP7) ──
  // Truthful completeness indicators based on the category policy, not
  // universal brand/size assumptions. Brandless vintage and sizeless home
  // goods are valid when the policy says so. `category`/`subcategory` hold
  // taxonomy ids — the same vocabulary the policy maps are keyed on.
  const completeness = useMemo(() => {
    const fieldValues: ListingFieldValues = {
      title: title.trim() || null,
      description: desc.trim() || null,
      price: numericPrice > 0 ? numericPrice : null,
      category: category || null,
      subcategory: subcategory || null,
      brand: brand || null,
      size: size || null,
      condition: condition || null,
      images: photos.length > 0 ? photos : null,
      shippingMethod: shippingMethod || null,
      shippingPayer: shippingPayer || null,
    };
    return evaluateListingCompleteness(fieldValues);
  }, [title, desc, numericPrice, category, subcategory, brand, size, condition, photos, shippingMethod, shippingPayer]);

  const publishReady = useMemo(() => evaluatePublishReady({
    completeness,
    hasDescription,
    listingMode,
    hasValidPrice,
    hasValidStartingBid,
    hasValidShareCount,
    hasValidSharePrice,
    hasAuthPhotos: authPhotos.length > 0,
  }), [completeness, hasDescription, listingMode, hasValidPrice, hasValidStartingBid, hasValidShareCount, hasValidSharePrice, authPhotos.length]);

  // i18n-keyed field label builder — the key map is a module constant so
  // the builder closes over nothing render-scoped (the previous literal
  // sat inside the hook and inside memo deps, recomputing every render).
  const fieldLabel = useCallback(
    (field: ListingFieldKey) => tSell(LISTING_FIELD_LABEL_KEYS[field]),
    [tSell],
  );

  const completenessLabel = useMemo(() => completeness.canActivate
    ? tSell('form.ready')
    : tSell('form.missing', {
        fields: completeness.missingRequired.map((f) => fieldLabel(f)).join(', '),
      }),
    [completeness.canActivate, completeness.missingRequired, fieldLabel, tSell]);

  const recommendedLabel = useMemo(() => completeness.missingRecommended.length > 0
    ? tSell('form.suggested', {
        fields: completeness.missingRecommended.map((f) => fieldLabel(f)).join(', '),
      })
    : null,
    [completeness.missingRecommended, fieldLabel, tSell]);

  // The "enhance" section (tags / original price / offer floor) collapses
  // by default — a publish-blocking error on a field inside it must still
  // be discoverable, so it is surfaced here for the section header row.
  const enhanceError = errors.minOfferPct ? errors.minOfferPct : null;

  const { hasDiscount, discountPercent } = useMemo(
    () => computeDiscount(originalPrice, price),
    [originalPrice, price],
  );

  // Auto-clear field-level validation errors once the listing becomes
  // publish-ready. Publish-stage errorMsg is intentionally NOT cleared here:
  // it persists until the user dismisses it or attempts another publish.
  useEffect(() => {
    if (publishReady && Object.keys(errors).length > 0) {
      setErrors({});
    }
  }, [publishReady, errors, setErrors]);

  return {
    hasBasePhotos,
    hasDescription,
    numericPrice,
    hasValidPrice,
    numericStartingBid,
    hasValidStartingBid,
    parsedShareCount,
    hasValidShareCount,
    parsedSharePrice,
    hasValidSharePrice,
    coOwnFinancialReady,
    coOwnAuthReady,
    priceVsMarket,
    completeness,
    publishReady,
    fieldLabel,
    completenessLabel,
    recommendedLabel,
    enhanceError,
    hasDiscount,
    discountPercent,
  };
}
