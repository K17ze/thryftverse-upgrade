import type { ListingCommerceContext } from './listingDetailContract';
import { namespaceT } from '../../i18n/i18n';
import { sellerCoveredPostageLabel, sellerCoveredPostageValue } from '../../utils/checkoutFlow';

type Translate = (key: string, values?: Record<string, string | number>) => string;

function amount(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function cleanText(value: string | null | undefined): string | null {
  return typeof value === 'string' ? value.trim() || null : null;
}

/**
 * The name a listing's delivery service is shown under.
 *
 * `listings.shipping_method` is a free-text column that two very different
 * things write into it. A seller typing into the edit form puts their own
 * words there ("Royal Mail tracked", "Tracked") — those are a person's
 * statement about their service and are displayed exactly as a title is.
 * This app's own sell flow writes a machine key from the authoring vocabulary
 * ('standard', 'express'), which is a value, not copy: shown raw it renders
 * as lowercase text a buyer would never write, in the seller's language rather
 * than the reader's.
 *
 * So a value that matches a service key this app authors is named with this
 * app's words for it — the same two keys the sell sheet renders and the same
 * strings `shipping_options.options[].label` publishes — and anything else is
 * left exactly as it was written.
 */
const AUTHORED_SERVICE_KEYS = ['standard', 'express'] as const;

export function describeListedService(value: string | null | undefined): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const key = text.toLowerCase();
  const match = AUTHORED_SERVICE_KEYS.find((candidate) => candidate === key);
  if (match) return namespaceT('listing')(match === 'standard' ? 'shipping.standard' : 'shipping.express');
  return text;
}

/** A listing advertises services. The order charges the persisted destination quote. */
export function resolveListingPurchaseTerms(commerce: ListingCommerceContext) {
  const structured = commerce.shippingOptions;
  const sellerCoversPostage = commerce.shippingPayer === 'seller';
  const legacyListedPrice = sellerCoversPostage || structured ? null : amount(commerce.shippingPrice);
  const shippingMethod = cleanText(commerce.shippingMethod);
  const listedServices = Array.isArray(structured?.options) ? structured.options.flatMap((option) => {
    const label = cleanText(option?.label);
    if (!label) return [];
    const estimate = cleanText(option.estimatedDays);
    return [{
      key: option.key,
      label,
      estimate,
      listedPrice: !sellerCoversPostage && structured.mode === 'flat' ? amount(option.priceGbp) : null,
    }];
  }) : [];
  const listedPrices = listedServices.flatMap(({ listedPrice }) => listedPrice == null ? [] : [listedPrice]);
  const listedFrom = listedPrices.length > 0 ? Math.min(...listedPrices) : legacyListedPrice;
  const dispatchDays = amount(structured?.dispatchDays);
  // A structured contract names its own services. The legacy column is a name
  // only when nothing structured was published, so one listing never carries
  // two competing names for the same promise.
  const legacyService = listedServices.length > 0 ? null : describeListedService(shippingMethod);
  // The name safe to put in a single sentence. Two published services get no
  // name at all: picking one would be a guess about what the buyer is offered.
  const advertisedService = listedServices.length === 1
    ? listedServices[0].label
    : listedServices.length === 0 ? legacyService : null;
  const policy = commerce.returnPolicy;
  const window = amount(policy?.windowDays);
  const returnDays = window != null && Number.isInteger(window) && window > 0 ? window : null;
  // Seller-declared postage (migration 424) — minor units → GBP for display.
  // Null = undeclared: the PDP keeps the posture/quote wording only.
  const declaredCostMinor = amount(commerce.shippingCostMinor);
  const declaredCostGbp = declaredCostMinor != null ? declaredCostMinor / 100 : null;

  return {
    sellerCoversPostage,
    declaredCostGbp,
    legacyListedPrice,
    shippingMethod,
    legacyService,
    advertisedService,
    listedServices,
    listedFrom,
    listedPricesVary: listedFrom != null && listedPrices.some((price) => price !== listedFrom),
    listsFreeShipping: structured?.mode === 'free' && !sellerCoversPostage,
    listsPickup: structured?.localPickup === true,
    dispatchDays: dispatchDays != null && Number.isInteger(dispatchDays) ? dispatchDays : null,
    returnPolicy: policy ?? null,
    returnDays,
    returnSummary: cleanText(policy?.summary),
    buyerProtectionFee: amount(commerce.buyerProtectionFee),
    itemAndProtection: amount(commerce.estimatedTotal),
    hasTerms: Boolean(structured || sellerCoversPostage || legacyListedPrice != null || shippingMethod ||
      declaredCostGbp != null ||
      policy || commerce.protectionPolicy || commerce.authenticity && commerce.authenticity.status !== 'not_offered' ||
      amount(commerce.estimatedTotal) != null || amount(commerce.buyerProtectionFee) != null ||
      commerce.sellerPolicies && Object.values(commerce.sellerPolicies).some(cleanText)),
  };
}

type PurchaseTerms = ReturnType<typeof resolveListingPurchaseTerms>;

export function describeListingPostage(terms: PurchaseTerms, fiat: (price: number) => string, t: Translate) {
  const { sellerCoversPostage, advertisedService, listedFrom, listedPricesVary, declaredCostGbp } = terms;
  // A declared figure (migration 424) is what the seller states the postage
  // costs — 0 means they cover it. The checkout row still states the quote
  // (authoritative); the price fact carries the seller-stated figure.
  const checkout = sellerCoversPostage || declaredCostGbp === 0
    ? sellerCoveredPostageValue()
    : t('detail.sheets.calculatedAtCheckout');
  const priceFact = sellerCoversPostage || declaredCostGbp === 0
    ? sellerCoveredPostageLabel()
    : declaredCostGbp != null
      ? t('detail.buying.declaredShipping', { price: fiat(declaredCostGbp) })
      : listedFrom != null
      ? t(listedPricesVary ? 'detail.buying.listedShippingFrom' : 'detail.buying.listedShipping', { price: fiat(listedFrom) })
      // No advertised price exists for this listing. Say what happens to the
      // postage instead of leaving the row blank: the quote is built at
      // checkout from the destination, which is also what `checkout` above
      // states for the order.
      : namespaceT('commerce')('checkout.postage.shippingAtCheckout');
  return { checkout, priceFact, deliverySummary: [priceFact, advertisedService].filter(Boolean).join(' · ') };
}

export function describeListingReturns(terms: PurchaseTerms, t: Translate): string {
  if (terms.returnPolicy?.accepted === false) return t('detail.buying.sellerReturnsDeclined');
  if (terms.returnPolicy?.accepted === true) {
    // The window sentence is the checkout trust row's, from the same owner:
    // the buyer must not read a differently-worded promise in the item page
    // than the one they are about to buy under. (The seller's own wording —
    // "I accept returns · 14 days" — belongs to the sell flow, where the
    // seller is confirming a declaration they made.)
    if (terms.returnDays != null) {
      return namespaceT('commerce')('checkout.returns.windowDays', { count: terms.returnDays });
    }
    // An accepted policy always carries a window on the wire; a stored row
    // without one is corrupt, and the honest answer is the bare acceptance.
    return t('detail.sheets.accepted');
  }
  // No policy on the row: the listing is on the platform's terms, and what
  // those terms are is settled at checkout. That is the honest sentence, not a
  // guessed window.
  return terms.returnSummary ?? t('detail.buying.returnPolicyAtCheckout');
}

/** Existing sellers can store a range or a full service description. */
export function describeListedTransit(estimate: string | null, t: Translate): string | null {
  const text = cleanText(estimate);
  if (!text) return null;
  // A bare number is a duration the app can phrase in the reader's language.
  if (/^\d+$/u.test(text)) return t('detail.buying.transitDays', { count: Number(text) });
  // A stored range keeps its own numbers and only borrows the word.
  if (/^\d+(?:\s*[-–]\s*\d+)?$/u.test(text)) return t('detail.buying.transitRange', { range: text });
  // Anything else is the seller's own description of their service: their
  // words, verbatim, like a title or a description.
  return text;
}

/**
 * The one postage fact a listing card is allowed to state.
 *
 * eBay's card model separates the two kinds of postage knowledge: a definite
 * `isFreeShippingForBuyer` / `buyerResponsibleForShipping` boolean beside a
 * `buyerEstimatedPriceState` — the cost is a *state* because the listing does
 * not carry it, so the app fetches it and has to model loading, cached and
 * failed.
 *
 * Since migration 424 the row CAN carry a seller-declared cost
 * (`shipping_cost_minor`), so a declared figure is stateable the same way
 * eBay/Vinted state it on the card ("£X postage"; 0 = "Free delivery"). The
 * figure is seller-stated — the checkout quote stays authoritative — and an
 * UNDECLARED row keeps the old posture-only rule: the card states the payer
 * (the part a database row vouches for) and nothing else. A buyer-paid or
 * unstated row still renders nothing — the absence of a stated price on a
 * card is not evidence of a charge, and "shipping extra" would be invented.
 */
export function describeListingCardPostage(
  shippingPayer: string | null | undefined,
  shippingCostMinor?: number | null,
  formatAmount?: (gbp: number) => string,
): string | null {
  if (
    typeof shippingCostMinor === 'number' &&
    Number.isFinite(shippingCostMinor) &&
    shippingCostMinor >= 0 &&
    formatAmount
  ) {
    if (shippingCostMinor === 0) return namespaceT('listing')('card.freeDelivery');
    return namespaceT('listing')('card.declaredPostage', {
      amount: formatAmount(shippingCostMinor / 100),
    });
  }
  return shippingPayer === 'seller' ? namespaceT('listing')('card.freeDelivery') : null;
}
