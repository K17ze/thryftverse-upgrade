/**
 * Listing commerce fields — validators + serializers for the migration-395
 * columns (sellflow-v2 BE1; GAP.md shared wire contract).
 *
 * eBay carries shipping / returns / scheduling / auto-relist inside the one
 * ListingDraftRequestParams body (R1 §1a). Ours persist as columns + JSONB:
 *
 *   listings.shipping_options JSONB
 *     { "mode": "flat" | "calculated" | "free",
 *       "options": [{ "key", "label", "priceGbp", "estimatedDays" }],
 *       "dispatchDays": 1, "localPickup": false }
 *   listings.return_policy JSONB
 *     { "accepted": true, "windowDays": 14|30|60,
 *       "refundType": "money_back" | "money_back_or_replacement",
 *       "returnShippingPayer": "buyer" | "seller" }
 *   listings.scheduled_at TIMESTAMPTZ — eBay cap: <= 21 days ahead
 *   listings.auto_relist_max / auto_relist_count SMALLINT — max ∈ {0..3}
 *
 * Every validator returns a typed result — { ok:true, value } with the
 * NORMALISED value to persist, or { ok:false, error } with a coded,
 * field-addressed error. Nothing throws; the shape mirrors the
 * categoryAttributes registry idiom ({ok, errors[].code/message}) adapted
 * to single-field validation so callers can surface eBay-style
 * Field/FieldId errors (GAP #14).
 *
 * The exported `*Schema` fragments are Zod wrappers around the same
 * validators so the PATCH whitelist (lib/listingPatch.ts) and the create
 * body (index.ts) cannot drift from the imperative callers (BE2's
 * /listings/:id/schedule).
 */
import { z } from 'zod';

// ── Wire shapes ──────────────────────────────────────────────────────────

export type ListingShippingMode = 'flat' | 'calculated' | 'free';

export interface ListingShippingOption {
  key: string;
  label: string;
  priceGbp: number;
  estimatedDays: string;
}

export interface ListingShippingOptions {
  mode: ListingShippingMode;
  options: ListingShippingOption[];
  /** Seller dispatch time in days (eBay handlingDuration). 0–30. */
  dispatchDays?: number;
  localPickup: boolean;
}

export type ListingReturnRefundType = 'money_back' | 'money_back_or_replacement';
export type ListingReturnShippingPayer = 'buyer' | 'seller';
export type ListingReturnWindowDays = 14 | 30 | 60;

export interface ListingReturnPolicy {
  accepted: boolean;
  /** Required when accepted — eBay "Allowed within" grammar. */
  windowDays?: ListingReturnWindowDays;
  refundType?: ListingReturnRefundType;
  returnShippingPayer?: ListingReturnShippingPayer;
}

/** PDP commerce block shape — replaces the literal null stub. */
export interface PdpReturnPolicy {
  accepted: boolean;
  windowDays: number | null;
  refundType: ListingReturnRefundType | null;
  returnShippingPayer: ListingReturnShippingPayer | null;
  /** Reserved free-text conditions slot — nothing stores it yet. */
  conditions: null;
  /** 'seller' = per-listing policy; 'platform_statutory' = 14-day default. */
  source: 'seller' | 'platform_statutory';
  summary: string;
}

// ── Typed results ────────────────────────────────────────────────────────

export type ListingCommerceFieldErrorCode =
  | 'invalid_type'
  | 'unknown_field'
  | 'invalid_mode'
  | 'missing_options'
  | 'too_many_options'
  | 'invalid_option'
  | 'invalid_dispatch_days'
  | 'invalid_local_pickup'
  | 'invalid_accepted'
  | 'invalid_window_days'
  | 'invalid_refund_type'
  | 'invalid_return_shipping_payer'
  | 'scheduled_at_invalid'
  | 'scheduled_at_not_future'
  | 'scheduled_at_too_far'
  | 'auto_relist_max_out_of_range';

export interface ListingCommerceFieldError {
  code: ListingCommerceFieldErrorCode;
  /** Dot-path of the offending key (e.g. 'options.0.priceGbp'). */
  field: string;
  message: string;
}

export type ListingCommerceFieldValidation<T> =
  | { ok: true; value: T }
  | { ok: false; error: ListingCommerceFieldError };

const ok = <T>(value: T): ListingCommerceFieldValidation<T> => ({ ok: true, value });

const fail = <T>(
  code: ListingCommerceFieldErrorCode,
  field: string,
  message: string,
): ListingCommerceFieldValidation<T> => ({ ok: false, error: { code, field, message } });

// ── Bounds (single source of truth — tests + DB CHECK mirror these) ──────

export const LISTING_SCHEDULE_MAX_DAYS_AHEAD = 21;
export const LISTING_AUTO_RELIST_MAX_LIMIT = 3;
export const LISTING_SHIPPING_OPTION_LIMIT = 8;
export const LISTING_SHIPPING_PRICE_MAX_GBP = 100_000;
export const LISTING_DISPATCH_DAYS_MAX = 30;
export const LISTING_RETURN_WINDOWS_DAYS: readonly number[] = [14, 30, 60];

const SHIPPING_MODES: readonly ListingShippingMode[] = ['flat', 'calculated', 'free'];
const REFUND_TYPES: readonly ListingReturnRefundType[] = [
  'money_back',
  'money_back_or_replacement',
];
const RETURN_SHIPPING_PAYERS: readonly ListingReturnShippingPayer[] = ['buyer', 'seller'];

const SHIPPING_TOP_LEVEL_KEYS = new Set(['mode', 'options', 'dispatchDays', 'localPickup']);
const SHIPPING_OPTION_KEYS = new Set(['key', 'label', 'priceGbp', 'estimatedDays']);
const RETURN_POLICY_KEYS = new Set([
  'accepted',
  'windowDays',
  'refundType',
  'returnShippingPayer',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unknownKey(
  value: Record<string, unknown>,
  declared: Set<string>,
  prefix: string,
): string | null {
  for (const key of Object.keys(value)) {
    if (!declared.has(key)) return prefix ? `${prefix}.${key}` : key;
  }
  return null;
}

// ── Validators ───────────────────────────────────────────────────────────

/**
 * Validate the shipping_options blob (GAP contract). Returns the
 * normalised object — declared keys only, `localPickup` defaulted false —
 * so persisted rows always carry the canonical shape.
 */
export function validateShippingOptions(
  value: unknown,
): ListingCommerceFieldValidation<ListingShippingOptions> {
  if (!isPlainObject(value)) {
    return fail('invalid_type', 'shippingOptions', 'Shipping options must be an object');
  }
  const extra = unknownKey(value, SHIPPING_TOP_LEVEL_KEYS, '');
  if (extra) {
    return fail('unknown_field', extra, `Unknown shipping option field '${extra}'`);
  }

  const mode = value.mode;
  if (typeof mode !== 'string' || !SHIPPING_MODES.includes(mode as ListingShippingMode)) {
    return fail(
      'invalid_mode',
      'mode',
      `Shipping mode must be one of: ${SHIPPING_MODES.join(', ')}`,
    );
  }

  const rawOptions = value.options;
  if (!Array.isArray(rawOptions)) {
    return fail('invalid_option', 'options', 'Shipping options must be an array');
  }
  if (rawOptions.length > LISTING_SHIPPING_OPTION_LIMIT) {
    return fail(
      'too_many_options',
      'options',
      `At most ${LISTING_SHIPPING_OPTION_LIMIT} shipping options are allowed`,
    );
  }
  // 'free' may carry no priced option (buyer pays nothing); flat and
  // calculated modes are meaningless without at least one service.
  if (rawOptions.length === 0 && mode !== 'free') {
    return fail(
      'missing_options',
      'options',
      `At least one shipping option is required for '${mode}' shipping`,
    );
  }

  const options: ListingShippingOption[] = [];
  for (let i = 0; i < rawOptions.length; i++) {
    const raw = rawOptions[i];
    const prefix = `options.${i}`;
    if (!isPlainObject(raw)) {
      return fail('invalid_option', prefix, `Shipping option at ${prefix} must be an object`);
    }
    const extraOptionKey = unknownKey(raw, SHIPPING_OPTION_KEYS, prefix);
    if (extraOptionKey) {
      return fail(
        'unknown_field',
        extraOptionKey,
        `Unknown shipping option field '${extraOptionKey}'`,
      );
    }
    const { key, label, priceGbp, estimatedDays } = raw;
    if (typeof key !== 'string' || key.trim().length === 0 || key.length > 60) {
      return fail(
        'invalid_option',
        `${prefix}.key`,
        `Shipping option key at ${prefix} must be a non-empty string of at most 60 characters`,
      );
    }
    if (typeof label !== 'string' || label.trim().length === 0 || label.length > 80) {
      return fail(
        'invalid_option',
        `${prefix}.label`,
        `Shipping option label at ${prefix} must be a non-empty string of at most 80 characters`,
      );
    }
    if (
      typeof priceGbp !== 'number' ||
      !Number.isFinite(priceGbp) ||
      priceGbp < 0 ||
      priceGbp > LISTING_SHIPPING_PRICE_MAX_GBP
    ) {
      return fail(
        'invalid_option',
        `${prefix}.priceGbp`,
        `Shipping option price at ${prefix} must be a number between 0 and ${LISTING_SHIPPING_PRICE_MAX_GBP}`,
      );
    }
    if (
      typeof estimatedDays !== 'string' ||
      estimatedDays.trim().length === 0 ||
      estimatedDays.length > 30
    ) {
      return fail(
        'invalid_option',
        `${prefix}.estimatedDays`,
        `Shipping option estimated days at ${prefix} must be a non-empty string of at most 30 characters`,
      );
    }
    options.push({ key, label, priceGbp, estimatedDays });
  }

  let dispatchDays: number | undefined;
  if (value.dispatchDays !== undefined) {
    const dispatch = value.dispatchDays;
    if (
      typeof dispatch !== 'number' ||
      !Number.isInteger(dispatch) ||
      dispatch < 0 ||
      dispatch > LISTING_DISPATCH_DAYS_MAX
    ) {
      return fail(
        'invalid_dispatch_days',
        'dispatchDays',
        `Dispatch days must be an integer between 0 and ${LISTING_DISPATCH_DAYS_MAX}`,
      );
    }
    dispatchDays = dispatch;
  }

  let localPickup = false;
  if (value.localPickup !== undefined) {
    if (typeof value.localPickup !== 'boolean') {
      return fail('invalid_local_pickup', 'localPickup', 'localPickup must be a boolean');
    }
    localPickup = value.localPickup;
  }

  const normalised: ListingShippingOptions = {
    mode: mode as ListingShippingMode,
    options,
    localPickup,
  };
  if (dispatchDays !== undefined) normalised.dispatchDays = dispatchDays;
  return ok(normalised);
}

/**
 * Validate the return_policy blob (GAP contract). An `accepted:false`
 * policy is normalised to exactly { accepted:false } — window/refund/payer
 * only exist while returns are accepted, so storing them would tell a
 * dishonest story on the PDP.
 */
export function validateReturnPolicy(
  value: unknown,
): ListingCommerceFieldValidation<ListingReturnPolicy> {
  if (!isPlainObject(value)) {
    return fail('invalid_type', 'returnPolicy', 'Return policy must be an object');
  }
  const extra = unknownKey(value, RETURN_POLICY_KEYS, '');
  if (extra) {
    return fail('unknown_field', extra, `Unknown return policy field '${extra}'`);
  }

  if (typeof value.accepted !== 'boolean') {
    return fail('invalid_accepted', 'accepted', 'Return policy accepted must be a boolean');
  }
  if (value.accepted === false) {
    return ok({ accepted: false });
  }

  const { windowDays, refundType, returnShippingPayer } = value;
  if (
    typeof windowDays !== 'number' ||
    !LISTING_RETURN_WINDOWS_DAYS.includes(windowDays)
  ) {
    return fail(
      'invalid_window_days',
      'windowDays',
      `Return window must be one of: ${LISTING_RETURN_WINDOWS_DAYS.join(', ')} days`,
    );
  }
  if (
    typeof refundType !== 'string' ||
    !REFUND_TYPES.includes(refundType as ListingReturnRefundType)
  ) {
    return fail(
      'invalid_refund_type',
      'refundType',
      `Refund type must be one of: ${REFUND_TYPES.join(', ')}`,
    );
  }
  if (
    typeof returnShippingPayer !== 'string' ||
    !RETURN_SHIPPING_PAYERS.includes(returnShippingPayer as ListingReturnShippingPayer)
  ) {
    return fail(
      'invalid_return_shipping_payer',
      'returnShippingPayer',
      `Return shipping payer must be one of: ${RETURN_SHIPPING_PAYERS.join(', ')}`,
    );
  }

  return ok({
    accepted: true,
    windowDays: windowDays as ListingReturnWindowDays,
    refundType: refundType as ListingReturnRefundType,
    returnShippingPayer: returnShippingPayer as ListingReturnShippingPayer,
  });
}

/**
 * Validate a scheduled go-live timestamp. Accepts an ISO string, epoch-ms
 * number or Date (eBay's wire sends a Long); returns the canonical ISO
 * string to persist. Must be strictly in the future and no more than 21
 * days ahead — eBay's schedule cap (GAP.md).
 *
 * `now` is injectable so tests and sweeps pin the comparison point.
 */
export function validateScheduledAt(
  value: unknown,
  now: Date = new Date(),
): ListingCommerceFieldValidation<string> {
  let ms: number;
  if (value instanceof Date) {
    ms = value.getTime();
  } else if (typeof value === 'number') {
    ms = value;
  } else if (typeof value === 'string') {
    ms = Date.parse(value);
  } else {
    return fail(
      'scheduled_at_invalid',
      'scheduledAt',
      'Scheduled time must be an ISO 8601 timestamp',
    );
  }
  if (!Number.isFinite(ms)) {
    return fail(
      'scheduled_at_invalid',
      'scheduledAt',
      'Scheduled time must be an ISO 8601 timestamp',
    );
  }

  const nowMs = now.getTime();
  if (ms <= nowMs) {
    return fail(
      'scheduled_at_not_future',
      'scheduledAt',
      'Scheduled time must be in the future',
    );
  }
  const capMs = nowMs + LISTING_SCHEDULE_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000;
  if (ms > capMs) {
    return fail(
      'scheduled_at_too_far',
      'scheduledAt',
      `Scheduled time must be at most ${LISTING_SCHEDULE_MAX_DAYS_AHEAD} days ahead`,
    );
  }
  return ok(new Date(ms).toISOString());
}

/** eBay per-site auto-relist cap grammar — ours is a flat 0..3. */
export function validateAutoRelistMax(
  value: unknown,
): ListingCommerceFieldValidation<number> {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > LISTING_AUTO_RELIST_MAX_LIMIT
  ) {
    return fail(
      'auto_relist_max_out_of_range',
      'autoRelistMax',
      `Auto-relist max must be an integer between 0 and ${LISTING_AUTO_RELIST_MAX_LIMIT}`,
    );
  }
  return ok(value);
}

// ── Zod fragments ────────────────────────────────────────────────────────
//
// The PATCH whitelist and the create body wire these in place of a hand
// `.refine` so a rejected value carries the typed code + field path in the
// Zod issue (`issue.params.code` / `issue.params.field`) — the same
// field-addressed error idiom the validators return.

function addCommerceIssue(ctx: z.RefinementCtx, error: ListingCommerceFieldError): void {
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: error.message,
    params: { code: error.code, field: error.field },
  });
}

/** Non-optional by design — call sites add `.optional()`/`.nullable()`. */
export const listingShippingOptionsSchema = z.unknown().transform((value, ctx) => {
  const result = validateShippingOptions(value);
  if (!result.ok) {
    addCommerceIssue(ctx, result.error);
    return z.NEVER;
  }
  return result.value;
});

export const listingReturnPolicySchema = z.unknown().transform((value, ctx) => {
  const result = validateReturnPolicy(value);
  if (!result.ok) {
    addCommerceIssue(ctx, result.error);
    return z.NEVER;
  }
  return result.value;
});

export const listingScheduledAtSchema = z.unknown().transform((value, ctx) => {
  const result = validateScheduledAt(value);
  if (!result.ok) {
    addCommerceIssue(ctx, result.error);
    return z.NEVER;
  }
  return result.value;
});

export const listingAutoRelistMaxSchema = z.unknown().transform((value, ctx) => {
  const result = validateAutoRelistMax(value);
  if (!result.ok) {
    addCommerceIssue(ctx, result.error);
    return z.NEVER;
  }
  return result.value;
});

// ── Serializers ──────────────────────────────────────────────────────────

/** Column view of a listings row for the commerce fields (snake_case). */
export interface ListingCommerceColumns {
  shipping_options?: unknown;
  return_policy?: unknown;
  scheduled_at?: Date | string | null;
  auto_relist_max?: number | string | null;
  auto_relist_count?: number | string | null;
}

/** camelCase emit contract for GET /listings/:listingId (detail + PDP). */
export interface SerializedListingCommerceFields {
  shippingOptions: ListingShippingOptions | null;
  returnPolicy: ListingReturnPolicy | null;
  /** ISO 8601, or null when the listing is not scheduled. */
  scheduledAt: string | null;
  autoRelistMax: number;
  autoRelistCount: number;
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function toCount(value: number | string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * snake→camel emit mapper for the listing-detail response. Stored JSONB is
 * emitted verbatim when it is a plain object (the write path already
 * validated it — re-validating on read would hide corruption behind a
 * null); non-objects degrade to null rather than crashing the PDP.
 */
export function serializeListingCommerceFields(
  row: ListingCommerceColumns,
): SerializedListingCommerceFields {
  return {
    shippingOptions: isPlainObject(row.shipping_options)
      ? (row.shipping_options as unknown as ListingShippingOptions)
      : null,
    returnPolicy: isPlainObject(row.return_policy)
      ? (row.return_policy as unknown as ListingReturnPolicy)
      : null,
    scheduledAt: toIsoString(row.scheduled_at),
    autoRelistMax: toCount(row.auto_relist_max),
    autoRelistCount: toCount(row.auto_relist_count),
  };
}

/**
 * Resolve the PDP commerce.returnPolicy block — the replacement for the
 * literal `{accepted:null,…}` stub (R4 §I). A seller-authored policy wins;
 * absent or unreadable blobs fall back to the platform 14-day statutory
 * policy, which is the honest statement of what a buyer actually gets.
 */
export function resolvePdpReturnPolicy(stored: unknown): PdpReturnPolicy {
  const validation = validateReturnPolicy(stored);
  if (validation.ok) {
    const policy = validation.value;
    if (policy.accepted) {
      return {
        accepted: true,
        windowDays: policy.windowDays ?? null,
        refundType: policy.refundType ?? null,
        returnShippingPayer: policy.returnShippingPayer ?? null,
        conditions: null,
        source: 'seller',
        summary:
          `Seller accepts returns within ${policy.windowDays} days of delivery. ` +
          `Return postage paid by ${policy.returnShippingPayer}.`,
      };
    }
    return {
      accepted: false,
      windowDays: null,
      refundType: null,
      returnShippingPayer: null,
      conditions: null,
      source: 'seller',
      summary: 'This seller does not accept returns.',
    };
  }
  return {
    accepted: true,
    windowDays: 14,
    refundType: 'money_back',
    returnShippingPayer: 'buyer',
    conditions: null,
    source: 'platform_statutory',
    summary:
      'Returns accepted within 14 days of delivery under the platform statutory return policy.',
  };
}

/**
 * Reads a `returnPolicy` block previously captured into shipping-quote
 * metadata or an order's quote_snapshot. Both envelopes persist the
 * resolved PdpReturnPolicy verbatim under the same top-level key, so one
 * reader serves both — the same pattern sellerPolicySnapshotFromMetadata /
 * sellerPolicySnapshotFromOrderSnapshot use. Returns null for absent or
 * malformed blocks: orders written before the snapshot existed, auction
 * orders (no quote_snapshot), and postcode-only quotes all degrade to an
 * honest absence the client must not paper over with a fabricated window.
 */
export function returnPolicySnapshotFromEnvelope(raw: unknown): PdpReturnPolicy | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = (raw as Record<string, unknown>).returnPolicy;
  if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const policy = candidate as Record<string, unknown>;
  if (typeof policy.accepted !== 'boolean') return null;
  if (
    policy.windowDays !== null &&
    policy.windowDays !== undefined &&
    (typeof policy.windowDays !== 'number' || !Number.isInteger(policy.windowDays))
  ) {
    return null;
  }
  if (
    policy.refundType !== null &&
    policy.refundType !== undefined &&
    typeof policy.refundType !== 'string'
  ) {
    return null;
  }
  if (
    policy.returnShippingPayer !== null &&
    policy.returnShippingPayer !== undefined &&
    typeof policy.returnShippingPayer !== 'string'
  ) {
    return null;
  }
  if (policy.source !== 'seller' && policy.source !== 'platform_statutory') return null;
  if (typeof policy.summary !== 'string' || policy.summary.trim().length === 0) return null;
  return candidate as PdpReturnPolicy;
}
