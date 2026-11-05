/**
 * shippingOptionsModel.ts — the structured shipping/returns draft model.
 *
 * Wire contracts (GAP shared contracts, migration 393):
 *
 *   listing.shipping_options (JSONB):
 *     { mode: 'flat' | 'calculated' | 'free',
 *       options: [{ key, label, priceGbp, estimatedDays }],
 *       dispatchDays: number,
 *       localPickup: boolean }
 *
 *   listing.return_policy (JSONB):
 *     { accepted: boolean,
 *       windowDays: 14 | 30 | 60,
 *       refundType: 'money_back' | 'money_back_or_replacement',
 *       returnShippingPayer: 'buyer' | 'seller' }
 *
 * Legacy `shipping_method`/`shipping_payer` columns stay readable; the new
 * JSONB wins when present. This module is the ONE place that defines,
 * normalizes and summarizes the frontend side of those objects so the
 * picker sheet, the summary section and the preview all read the same
 * spelling.
 *
 * ── DRAFT PERSISTENCE SEAM (FE1 merge dependency) ─────────────────────
 * `DraftListing` lives in store/useStore.ts (FE1's file). Until their
 * merge lands, the three new draft slots are declared here via module
 * augmentation so reads/writes typecheck end-to-end. When FE1 adds the
 * fields to the interface proper, this `declare module` block collapses
 * to nothing — delete it if the declarations land with the same types.
 * The names match the GAP contract exactly: `shippingOptions`,
 * `dispatchDays` (top-level mirror the brief names, kept in sync with
 * `shippingOptions.dispatchDays` by `buildShippingOptionsPatch`), and
 * `returnPolicy` — plus `attributes`, FE1's item-specifics slot the
 * preview reads defensively.
 */
import type { ListingAttributes } from '../../services/categoryAttributes';

export type ShippingMode = 'flat' | 'calculated' | 'free';

export interface ShippingOptionEntry {
  key: string;
  label: string;
  priceGbp: number;
  estimatedDays: string;
}

export interface ShippingOptions {
  mode: ShippingMode;
  options: ShippingOptionEntry[];
  dispatchDays: number;
  localPickup: boolean;
}

export type ReturnRefundType = 'money_back' | 'money_back_or_replacement';
export type ReturnShippingPayer = 'buyer' | 'seller';

export interface ReturnPolicy {
  accepted: boolean;
  windowDays: number;
  refundType: ReturnRefundType;
  returnShippingPayer: ReturnShippingPayer;
}

declare module '../../store/useStore' {
  interface DraftListing {
    /** Structured shipping model (GAP migration 393) — supersedes the
     *  legacy shippingMethod/shippingPayer pair when present. FE1 owns the
     *  interface proper; declared here until their merge lands. */
    shippingOptions?: ShippingOptions;
    /** Dispatch handling time — mirrored top-level for the draft key the
     *  brief names; the wire object nests the same value. */
    dispatchDays?: number;
    /** Per-listing returns policy (GAP migration 393). */
    returnPolicy?: ReturnPolicy;
    /** Structured per-category item specifics — FE1's authoring surface
     *  writes this; the preview reads it defensively. */
    attributes?: ListingAttributes;
  }
}

/* ── Defaults + vocabulary ───────────────────────────────────────────── */

/** Dispatch-time choices in business days — eBay's "Same business day" →
 *  "3 business days" handling-time grammar (R3 §5). */
export const DISPATCH_DAY_CHOICES = [0, 1, 2, 3] as const;

/** Return-window choices — eBay "Allowed within" grammar (R3 §6). */
export const RETURN_WINDOW_CHOICES = [14, 30, 60] as const;

/** Delivery-service vocabulary — keys ride on shippingOptions.options[0].
 *  `key` mirrors the legacy shipping_method values so the same carrier
 *  choice keeps writing the legacy column truthfully. */
export const SHIPPING_SERVICE_CHOICES = [
  { key: 'standard', estimatedDays: '2-4' },
  { key: 'express', estimatedDays: '1-2' },
] as const;

export type ShippingServiceKey = (typeof SHIPPING_SERVICE_CHOICES)[number]['key'];

export function shippingServiceForKey(key: string | null | undefined) {
  return SHIPPING_SERVICE_CHOICES.find((s) => s.key === key) ?? SHIPPING_SERVICE_CHOICES[0];
}

export const DEFAULT_RETURN_POLICY: ReturnPolicy = {
  accepted: false,
  windowDays: 30,
  refundType: 'money_back',
  returnShippingPayer: 'buyer',
};

/* ── Normalizers — defensive reads of persisted draft values ─────────── */

function asMode(value: unknown): ShippingMode {
  return value === 'flat' || value === 'calculated' || value === 'free' ? value : 'flat';
}

function asNonNegativeNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function asOptionEntry(value: unknown): ShippingOptionEntry | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const price = typeof v.priceGbp === 'number' && Number.isFinite(v.priceGbp) && v.priceGbp >= 0
    ? v.priceGbp
    : null;
  if (price === null) return null;
  return {
    key: typeof v.key === 'string' && v.key ? v.key : 'standard',
    label: typeof v.label === 'string' && v.label ? v.label : 'Standard delivery',
    priceGbp: price,
    estimatedDays: typeof v.estimatedDays === 'string' && v.estimatedDays ? v.estimatedDays : '2-4',
  };
}

/**
 * Coerce a persisted `shippingOptions` value into the GAP shape. Returns
 * null only when the value is absent or not object-shaped — a partial
 * object still yields a usable model with field defaults (drafts written
 * by an older build stay readable).
 */
export function normalizeShippingOptions(raw: unknown): ShippingOptions | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const options = Array.isArray(v.options)
    ? v.options.map(asOptionEntry).filter((o): o is ShippingOptionEntry => o !== null)
    : [];
  return {
    mode: asMode(v.mode),
    options,
    dispatchDays: Math.floor(asNonNegativeNumber(v.dispatchDays, 1)),
    localPickup: v.localPickup === true,
  };
}

/**
 * Coerce a persisted `returnPolicy` value. `accepted` reads strictly —
 * a draft that never authored the toggle must not render "returns".
 */
export function normalizeReturnPolicy(raw: unknown): ReturnPolicy | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.accepted !== 'boolean') return null;
  const windowDays = RETURN_WINDOW_CHOICES.includes(v.windowDays as 14 | 30 | 60)
    ? (v.windowDays as number)
    : DEFAULT_RETURN_POLICY.windowDays;
  const refundType: ReturnRefundType =
    v.refundType === 'money_back_or_replacement' ? 'money_back_or_replacement' : 'money_back';
  const returnShippingPayer: ReturnShippingPayer =
    v.returnShippingPayer === 'seller' ? 'seller' : 'buyer';
  return { accepted: v.accepted, windowDays, refundType, returnShippingPayer };
}

/* ── Patch builder ───────────────────────────────────────────────────── */

export interface ShippingDraftPatchInput {
  shippingOptions: ShippingOptions;
}

/**
 * The draft patch a shipping mutation writes. `shippingOptions` carries
 * the GAP wire shape verbatim (dispatchDays + localPickup nested) and
 * `dispatchDays` is mirrored top-level — the draft key the brief names —
 * so either consumer spelling reads the same truth.
 */
export function buildShippingOptionsPatch(input: ShippingDraftPatchInput) {
  return {
    shippingOptions: input.shippingOptions,
    dispatchDays: input.shippingOptions.dispatchDays,
  };
}

export function buildReturnPolicyPatch(policy: ReturnPolicy) {
  return { returnPolicy: policy };
}

/* ── Summary derivation (section row + preview share the grammar) ────── */

export interface ShippingSummaryModel {
  /** e.g. 'Flat · Standard delivery · £3.49 · 2-4 days' or 'Free shipping'. */
  modeText: string;
  /** e.g. 'Dispatches in 1 business day' — null when never set. */
  dispatchText: string | null;
  /** 'Local pickup available' when toggled. */
  localPickupText: string | null;
}

type ShippingStrings = {
  modeLabel: (mode: ShippingMode) => string;
  optionLabel: (entry: ShippingOptionEntry) => string;
  freeShipping: string;
  dispatchLabel: (days: number) => string;
  localPickup: string;
};

/**
 * Build the summary strings for a shippingOptions model. The label
 * callbacks come from the caller's i18n layer so this stays pure and the
 * sheet, section and preview share the same sentence shape.
 */
export function buildShippingSummary(
  options: ShippingOptions,
  strings: ShippingStrings,
  formatPrice: (gbp: number) => string,
): ShippingSummaryModel {
  const first = options.options[0];
  let modeText: string;
  if (options.mode === 'free') {
    modeText = strings.freeShipping;
  } else if (first) {
    const price = options.mode === 'flat' ? ` · ${formatPrice(first.priceGbp)}` : '';
    modeText = `${strings.modeLabel(options.mode)} · ${strings.optionLabel(first)}${price} · ${first.estimatedDays}`;
  } else {
    modeText = strings.modeLabel(options.mode);
  }
  return {
    modeText,
    dispatchText: options.dispatchDays >= 0 ? strings.dispatchLabel(options.dispatchDays) : null,
    localPickupText: options.localPickup ? strings.localPickup : null,
  };
}

/** Return-policy summary — '14 days · buyer pays' style, or null when the
 *  draft carries no authored policy (the platform statutory default is
 *  rendered by callers, not fabricated here). */
export function buildReturnSummary(
  policy: ReturnPolicy | null,
  strings: {
    days: (n: number) => string;
    payerBuyer: string;
    payerSeller: string;
    moneyBack: string;
    moneyBackOrReplacement: string;
    acceptedPrefix: string;
    notAccepted: string;
  },
): string | null {
  if (!policy) return null;
  if (!policy.accepted) return strings.notAccepted;
  const payer = policy.returnShippingPayer === 'seller' ? strings.payerSeller : strings.payerBuyer;
  const refund = policy.refundType === 'money_back_or_replacement'
    ? strings.moneyBackOrReplacement
    : strings.moneyBack;
  return `${strings.acceptedPrefix} · ${strings.days(policy.windowDays)} · ${refund} · ${payer}`;
}
