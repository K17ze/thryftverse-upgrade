/**
 * shippingOptionsModel.ts — the structured shipping / returns contract model.
 *
 * Wire contracts (migration 395_listing_commerce_fields.sql, validated by
 * backend/api/src/lib/listingCommerceFields.ts):
 *
 *   listing.shipping_options (JSONB):
 *     { mode: 'flat' | 'calculated' | 'free',
 *       options: [{ key, label, priceGbp, estimatedDays }],
 *       dispatchDays?: number,
 *       localPickup: boolean }
 *
 *   listing.return_policy (JSONB):
 *     { accepted: boolean,
 *       windowDays: 14 | 30 | 60,
 *       refundType: 'money_back' | 'money_back_or_replacement',
 *       returnShippingPayer: 'buyer' | 'seller' }
 *     …or exactly { accepted: false } when the seller refuses returns.
 *
 * The legacy `shipping_method`/`shipping_payer` columns are what checkout
 * pricing reads (lib/orderPricing.ts); the JSONB is what the PDP advertises
 * (platform/product/listingPurchaseTerms.ts). Both remain writable, so this
 * module's job is to make them agree: `buildListingShippingContract` is the
 * single place that turns the seller's choices into the wire object, and
 * `buildShippingSummary` / `buildReturnSummary` render that same object back
 * so the seller sees exactly what the buyer will be told.
 *
 * The sell draft persists the seller's authored facts (`dispatchDays`,
 * `localPickup`, `returnPolicy`) — not this object — so a draft restores
 * what the seller actually chose, and the wire shape is assembled at the
 * moment it is sent.
 */

import type {
  ListingReturnPolicyInput,
  ListingShippingOptionPayload,
  ListingShippingOptionsInput,
} from '../../services/listingsApi';

export type ShippingMode = 'flat' | 'calculated' | 'free';

/** The wire shape is defined once, at the API boundary (services/
 *  listingsApi.ts, mirroring backend/api/src/lib/listingCommerceFields.ts).
 *  This module models the same object for authoring; it does not re-spell
 *  it. */
export type ShippingOptionEntry = ListingShippingOptionPayload;
export type ShippingOptions = ListingShippingOptionsInput;

export type ReturnRefundType = 'money_back' | 'money_back_or_replacement';
export type ReturnShippingPayer = 'buyer' | 'seller';

/** The seller's returns terms, aliased to the write contract above rather
 *  than re-declared. `accepted: false` is a complete policy: the server
 *  normalises a refusal to exactly that shape, so the authoring model has
 *  no window or payer fields to leave half-filled. */
export type ReturnPolicy = ListingReturnPolicyInput;

/** The accepted half of that union, named: an accepted policy is always
 *  complete, so an editor can patch one term without the refused variant (or
 *  `undefined`) leaking into the value it writes back. */
export type AcceptedReturnPolicy = Extract<ReturnPolicy, { accepted: true }>;

/* ── Defaults + vocabulary ───────────────────────────────────────────── */

/** Dispatch-time choices in business days — eBay's "Same business day" →
 *  "3 business days" handling-time grammar (R3 §5). */
export const DISPATCH_DAY_CHOICES = [0, 1, 2, 3] as const;

/** Return-window choices — eBay "Allowed within" grammar (R3 §6). */
export const RETURN_WINDOW_CHOICES = [14, 30, 60] as const;

/** Seller-stated delivery expectation in days. A menu, not a promise: every
 *  number here is a number the seller chose, and its absence is a state the
 *  listing page renders as no delivery row at all. Values at or below a
 *  stated handling time are filtered out by the picker — an item cannot be
 *  delivered before it is posted. */
export const DELIVERY_ESTIMATE_CHOICES = [1, 2, 3, 5, 7] as const;

export function deliveryEstimateChoicesAbove(dispatchDays: number | null): number[] {
  return DELIVERY_ESTIMATE_CHOICES.filter((days) => days > (dispatchDays ?? 0));
}

/** Delivery-service vocabulary — keys ride on shippingOptions.options[0].
 *  `key` mirrors the legacy shipping_method values so the same carrier
 *  choice keeps writing the legacy column truthfully. The vocabulary carries
 *  no transit band: the server requires every option to state an
 *  `estimatedDays`, and a band this app invented would become a delivery
 *  promise on the item page that no seller made (AGENTS §11, fail-closed).
 *  The estimate is therefore a seller input — see DELIVERY_ESTIMATE_CHOICES. */
export const SHIPPING_SERVICE_CHOICES = [
  { key: 'standard' },
  { key: 'express' },
] as const;

export type ShippingServiceKey = (typeof SHIPPING_SERVICE_CHOICES)[number]['key'];

export function shippingServiceForKey(key: string | null | undefined) {
  return SHIPPING_SERVICE_CHOICES.find((s) => s.key === key) ?? SHIPPING_SERVICE_CHOICES[0];
}

/** The terms a seller gets when they first turn returns on: the shortest
 *  window the platform offers (the same 14 days the statutory fallback
 *  uses), money back, buyer pays return postage. Choosing "accept returns"
 *  should not silently grant more than the seller agreed to. */
export const ACCEPTED_RETURN_DEFAULT: AcceptedReturnPolicy = {
  accepted: true,
  windowDays: RETURN_WINDOW_CHOICES[0],
  refundType: 'money_back',
  returnShippingPayer: 'buyer',
};

/* ── Normalizers — defensive reads of persisted draft values ─────────── */

function asMode(value: unknown): ShippingMode {
  // 'calculated' is the honest fallback: it claims nothing about a price.
  // Defaulting a malformed value to 'flat' would advertise "shipping £0.00"
  // on the PDP from a draft that never declared a price.
  return value === 'flat' || value === 'free' ? value : 'calculated';
}

/** Server bound (lib/listingCommerceFields.ts LISTING_DISPATCH_DAYS_MAX). A
 *  persisted value outside it is not a fact we can restate, so it drops. */
const DISPATCH_DAYS_MAX = 30;

/** The one dispatch-time rule, shared by the projector and the draft
 *  reader: a handling time is only a fact when it is a real integer inside
 *  the server's bound. Anything else is absent, never coerced. */
export function normalizeDispatchDays(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > DISPATCH_DAYS_MAX) {
    return undefined;
  }
  return value;
}

/** A stored transit estimate is a free-text field the server accepts up to
 *  30 characters, and existing rows hold bare numbers, ranges and whole
 *  service descriptions. A number this flow can restate as a picker value is
 *  read back as one; anything else stays verbatim, so the seller is shown the
 *  words the listing actually carries rather than a rounded version of them. */
export function normalizeDeliveryEstimate(value: unknown): number | null {
  const raw = typeof value === 'string' ? value.trim() : value;
  if (typeof raw === 'string') {
    if (!/^\d+$/.test(raw)) return null;
    return DELIVERY_ESTIMATE_CHOICES.find((days) => days === Number(raw)) ?? null;
  }
  if (typeof raw === 'number') {
    return DELIVERY_ESTIMATE_CHOICES.find((days) => days === raw) ?? null;
  }
  return null;
}

export function readListedTransit(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return String(value);
  return null;
}

function asOptionEntry(value: unknown): ShippingOptionEntry | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const key = typeof v.key === 'string' && v.key.trim() ? v.key.trim() : null;
  const label = typeof v.label === 'string' && v.label.trim() ? v.label.trim() : null;
  const estimatedDays = readListedTransit(v.estimatedDays);
  const price = typeof v.priceGbp === 'number' && Number.isFinite(v.priceGbp) && v.priceGbp >= 0
    ? v.priceGbp
    : null;
  // The server requires all four on every option. An option missing one is
  // not a service this app can describe, so it is not restated.
  if (!key || !label || estimatedDays === null || price === null) return null;
  return { key, label, priceGbp: price, estimatedDays };
}

/**
 * Coerce a persisted `shippingOptions` value into the wire shape. Returns
 * null when the value is absent, not object-shaped, or describes a contract
 * the server would not accept: `'flat'` and `'calculated'` shipping with no
 * service is rejected on write (listingCommerceFields.ts), so a stored value
 * like that has nothing for the item page to advertise.
 */
export function normalizeShippingOptions(raw: unknown): ShippingOptions | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const mode = asMode(v.mode);
  const options = Array.isArray(v.options)
    ? v.options.map(asOptionEntry).filter((o): o is ShippingOptionEntry => o !== null)
    : [];
  if (mode !== 'free' && options.length === 0) return null;
  const dispatchDays = normalizeDispatchDays(v.dispatchDays);
  return {
    mode,
    options,
    ...(dispatchDays !== undefined ? { dispatchDays } : {}),
    localPickup: v.localPickup === true,
  };
}

/**
 * Coerce a persisted `returnPolicy` value. `accepted` reads strictly — a
 * draft that never authored the toggle must not render "returns". An
 * accepted policy must carry every field with a value the seller could
 * actually have chosen; anything else returns null rather than inventing
 * terms nobody agreed to (filling a corrupt window with a number would
 * promise buyers a window the seller never set).
 */
export function normalizeReturnPolicy(raw: unknown): ReturnPolicy | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (v.accepted === false) return { accepted: false };
  if (v.accepted !== true) return null;
  const windowDays = RETURN_WINDOW_CHOICES.find((window) => window === v.windowDays);
  const refundType: ReturnRefundType | null =
    v.refundType === 'money_back' || v.refundType === 'money_back_or_replacement'
      ? v.refundType
      : null;
  const returnShippingPayer: ReturnShippingPayer | null =
    v.returnShippingPayer === 'buyer' || v.returnShippingPayer === 'seller'
      ? v.returnShippingPayer
      : null;
  if (windowDays === undefined || refundType === null || returnShippingPayer === null) return null;
  return { accepted: true, windowDays, refundType, returnShippingPayer };
}

/* ── Authoring → wire projection ─────────────────────────────────────── */

export interface ShippingAuthoring {
  /** Delivery service the seller chose. null = not chosen yet. */
  method: 'standard' | 'express' | null;
  /** Who pays postage. null = not chosen yet. */
  payer: 'buyer' | 'seller' | null;
  /** Handling time in business days. null = never stated. */
  dispatchDays: number | null;
  /** Days the seller expects postage to take. null = never stated. */
  deliveryEstimate: number | null;
  localPickup: boolean;
}

/**
 * Seller-declared postage cost (migration 424) — pounds text → integer
 * pence. '' = undeclared (null on the wire: posture-only surfaces, never a
 * fabricated figure). 0 is a real declaration ("I cover postage"). This is a
 * SELLER-STATED display figure — checkout stays authoritative and every
 * surface labels it as such. Out-of-range/unparseable input degrades to
 * null: the input sanitizer keeps garbage out and the server re-validates
 * the bound with a coded error.
 */
export function parseShippingCostMinor(raw: string | undefined | null): number | null {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return null;
  const n = Number.parseFloat(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  const minor = Math.round(n * 100);
  if (minor > 100_000) return null;
  return minor;
}

/** Declared minor units → the pounds string the input shows; null/absent → ''. */
export function shippingCostMinorToText(minor: number | null | undefined): string {
  if (typeof minor !== 'number' || !Number.isFinite(minor) || minor < 0) return '';
  return String(minor / 100);
}

/**
 * Assemble `listings.shipping_options` from the seller's choices. Returns
 * null while either required choice is still missing — nothing is sent, and
 * nothing is claimed, until the seller has actually decided.
 *
 * `mode` is derived from the payer choice rather than authored beside it,
 * because the two must agree: `listings.shipping_payer` is what checkout
 * pricing reads (lib/orderPricing.ts), while `shipping_options` is what the
 * PDP advertises. A seller who says they cover postage gets mode 'free' AND
 * `shippingPayer: 'seller'`; a seller who leaves it to the buyer gets mode
 * 'calculated' AND `shippingPayer: 'buyer'`.
 *
 * This flow never produces mode 'flat'. Postage here is priced from the
 * carrier quote for the buyer's destination at checkout, so there is no
 * per-listing flat price to declare — and the PDP only shows an advertised
 * price for 'flat' (platform/product/listingPurchaseTerms.ts), so inventing
 * one would promise a number the order never charges.
 *
 * `label` is the seller's own wording in the language they were writing in,
 * the same as a title or description. `estimatedDays` is only ever a number
 * the seller stated: 'free' may carry no option at all, so a seller-pays
 * listing publishes no transit claim when none was made; 'calculated'
 * requires a service and every service requires an estimate, so a buyer-pays
 * listing without a stated estimate publishes no structured contract at all —
 * this app will not fill that in on the seller's behalf, and the item page
 * describes such a listing from `shipping_method` + `shipping_payer` instead.
 */
export function buildListingShippingContract(
  authoring: ShippingAuthoring,
  serviceLabels: Record<ShippingServiceKey, string>,
): ShippingOptions | null {
  if (!authoring.method || !authoring.payer) return null;
  const service = shippingServiceForKey(authoring.method);
  const dispatchDays = normalizeDispatchDays(authoring.dispatchDays);
  const estimate = normalizeDeliveryEstimate(authoring.deliveryEstimate);
  const options: ShippingOptionEntry[] = estimate !== null
    ? [{
        key: service.key,
        label: serviceLabels[service.key],
        priceGbp: 0,
        estimatedDays: String(estimate),
      }]
    : [];
  if (options.length === 0 && authoring.payer === 'buyer') return null;
  const contract: ShippingOptions = {
    mode: authoring.payer === 'seller' ? 'free' : 'calculated',
    options,
    localPickup: authoring.localPickup === true,
  };
  if (dispatchDays !== undefined) contract.dispatchDays = dispatchDays;
  return contract;
}

/* ── Summary derivation (section row + preview share the grammar) ────── */

/**
 * The published shipping terms as the seller is shown them. Each line is a
 * line the item page carries in the same words, so the row previews the
 * contract instead of restating the form. A null line means nothing was
 * stated and nothing is published — the seller sees no claim exactly as the
 * buyer sees no claim.
 */
export interface ShippingSummaryModel {
  /** 'Free shipping' or 'Calculated at checkout' — one of the two is always
   *  true once both required choices exist. */
  postageLine: string;
  /** The service the seller named, or null when no option was published. */
  serviceLine: string | null;
  /** 'Within 2 business days' — null when no handling time was stated. */
  dispatchLine: string | null;
  /** '3 days', or a legacy range verbatim — null when none was stated. */
  transitLine: string | null;
  /** 'Seller lists local pickup' when collection is offered. */
  pickupLine: string | null;
}

type ShippingStrings = {
  freeShipping: string;
  calculatedAtCheckout: string;
  dispatchLabel: (days: number) => string;
  transitLabel: (days: number) => string;
  localPickup: string;
};

/**
 * Build the summary lines for a published shipping contract. The wording
 * callbacks come from the caller's i18n layer so this stays pure, and the
 * sell row, the preview and the item page read one vocabulary — including
 * `detail.buying.dispatchSameDay` / `detail.buying.dispatchDays`, the app's
 * single owner of the dispatch phrase.
 */
export function buildShippingSummary(
  options: ShippingOptions,
  strings: ShippingStrings,
): ShippingSummaryModel {
  const first = options.options[0];
  const estimate = first ? normalizeDeliveryEstimate(first.estimatedDays) : null;
  return {
    postageLine: options.mode === 'free' ? strings.freeShipping : strings.calculatedAtCheckout,
    // A service name appears only when an option was actually published.
    serviceLine: first ? first.label : null,
    // No claim without a stated handling time — the PDP applies the same
    // rule (listingPurchaseTerms.ts resolves a null dispatchDays).
    dispatchLine: options.dispatchDays != null ? strings.dispatchLabel(options.dispatchDays) : null,
    // A range or a full service description stays verbatim, exactly as
    // describeListedTransit renders it on the item page.
    transitLine: first
      ? (estimate !== null
        ? strings.transitLabel(estimate)
        : readListedTransit(first.estimatedDays))
      : null,
    pickupLine: options.localPickup === true ? strings.localPickup : null,
  };
}

/**
 * The returns terms as the seller is shown them, in the words the item page
 * uses (`detail.buying.sellerReturnsDeclined`, `detail.buying.refund*`,
 * `detail.buying.returnPostage*`). Null when nothing was authored: the
 * listing keeps the platform's terms and no row may imply otherwise.
 */
/**
 * The returns promise as the seller is shown it, in the words they used to make
 * it. Null when nothing was authored: the listing keeps the platform's terms,
 * and a row that says nothing about returns is the truthful rendering.
 *
 * Only the promise belongs here. The window is part of it because a window is
 * the promise's shape; the refund type and who pays return postage are terms
 * that live inside the editor that authored them, not in a summary line.
 */
export function buildReturnSummary(
  policy: ReturnPolicy | null,
  strings: {
    accepted: string;
    windowLabel: (days: number) => string;
    declined: string;
  },
): string | null {
  if (!policy) return null;
  if (!policy.accepted) return strings.declined;
  return `${strings.accepted} · ${strings.windowLabel(policy.windowDays)}`;
}

