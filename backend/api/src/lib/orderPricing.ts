/**
 * orderPricing — the single source of truth for commerce order totals.
 *
 * W26-B: until now the order-pricing formula lived inline in POST /orders
 * and was re-typed inside PATCH /orders/:orderId/checkout. Both routes now
 * call `computeCheckoutOrderPricing` so the quote a checkout snapshot
 * carries and the totals an order is written with can never drift apart.
 *
 * Money convention (same as the rest of the codebase — lib/money.ts,
 * roundTo(…, 2)): GBP is persisted as NUMERIC(12,2) major units, but all
 * arithmetic here runs in INTEGER PENCE and converts at the boundary.
 * Percentage discounts round HALF-UP to the nearest penny — the same
 * rounding `roundTo`'s Math.round produces.
 *
 * Quantity (migration 392): a marketplace listing can hold more than one
 * unit. POST /orders accepts `quantity` (default 1) and prices the order as
 * unit price × quantity in integer pence; the protection fee and bundle
 * discount then run on that extended merchandise subtotal exactly as they
 * always ran on a single unit. Postage is deliberately NOT multiplied: the
 * bound carrier quote prices one shipment/parcel for the order, and the
 * combined-postage group allocates that max quote across sibling orders —
 * multiplying it per unit would invent a carrier charge no quote supports.
 *
 * Bundle discount (migration 346): a seller sets bundle_discount_pct
 * (0–50) under the existing postage_bundle_discount switch. When one
 * checkout covers BUNDLE_DISCOUNT_MIN_ITEMS+ listings from that seller,
 * each order's merchandise subtotal is discounted by pct. Orders are
 * single-listing in this schema, so "the bundle" is the set of same-seller
 * listings the buyer is checking out — declared by the client as
 * bundleListingIds and VALIDATED server-side: a declared sibling only
 * counts when the database carries real evidence the buyer is purchasing
 * it — a 'created' sibling order holding a live (unexpired) checkout
 * reservation, or a settled sibling order paid inside the session window.
 * A shipping quote alone is intent, not purchase — it is free and
 * renewable, so it can never subsidise a discount. Client-supplied
 * totals are never read.
 *
 * The discount is applied to the ITEM SUBTOTAL only — postage is the
 * carrier's quote and the Buyer Protection fee is recomputed on the
 * discounted subtotal (the merchandise amount the buyer actually pays).
 * orders.subtotal_gbp stores the NET amount so escrow release, refunds
 * and seller earnings — which all read subtotal_gbp — are seller-funded
 * correct by construction. The gross price survives as
 * subtotal_gbp + bundle_discount_gbp and quote_snapshot.listSubtotalGbp.
 */

import type { PoolClient } from 'pg';

// ─── Platform charge constants (single definition — index.ts re-exports) ────
// The Buyer Protection fee: 5% of the merchandise subtotal + £0.70, floored
// at 2% of the subtotal. Previously literals at src/index.ts:996-1105.
export const COMMERCE_PLATFORM_CHARGE_RATE = 0.05;
export const COMMERCE_PLATFORM_CHARGE_FIXED_PENCE = 70;
export const COMMERCE_PLATFORM_CHARGE_MIN_RATE = 0.02;

// ─── Bundle discount policy ──────────────────────────────────────────────────
/** Minimum same-seller items in one checkout before the discount applies. */
export const BUNDLE_DISCOUNT_MIN_ITEMS = 2;
/** Hard ceiling enforced by the CHECK constraint and PATCH /users/me/postage. */
export const BUNDLE_DISCOUNT_MAX_PCT = 50;
/**
 * A settled sibling order still proves the bundle while it is recent — the
 * checkout session bound is one hour, anchored on orders.paid_at (the
 * purchase instant, not the earlier checkout-create instant — a sibling
 * paid near the end of its reservation must not fall out of the window
 * mid-checkout). Covers a pay-then-add-more flow without letting last
 * month's purchase qualify a new single-item order.
 */
export const BUNDLE_SIBLING_ORDER_WINDOW_SQL = `INTERVAL '1 hour'`;
/** Checkout quote policy stamp — bumped whenever the formula or the
 *  evidence model changes so a quote_snapshot names the rule that
 *  produced it. (.2 = real-order evidence only; shipping quotes dropped.
 *  .3 = W30-A postage model v2: listings.shipping_payer honoured +
 *  seller combined-postage groups. .4 = quantity-aware merchandise
 *  subtotal: quote_snapshot.quantity freezes the units the order priced.) */
export const COMMERCE_CHECKOUT_QUOTE_VERSION = 'commerce-gbp-2026-11-01.4';

/** GBP major → integer pence. Negatives clamp to 0 — a charge line can
 *  never go below zero. */
export function toPence(amountGbp: number): number {
  if (!Number.isFinite(amountGbp)) return 0;
  return Math.max(0, Math.round(amountGbp * 100));
}

/** Integer pence → GBP major (kept as a number; callers roundTo when they
 *  need a formatted figure). */
export function penceToGbp(pence: number): number {
  return pence / 100;
}

/** Buyer Protection fee in integer pence, round-half-up — the same
 *  arithmetic shape as the legacy major-unit formula (roundTo(x, 2)). */
export function platformChargePence(subtotalPence: number): number {
  if (subtotalPence <= 0) return 0;
  const formulaPence =
    subtotalPence * COMMERCE_PLATFORM_CHARGE_RATE + COMMERCE_PLATFORM_CHARGE_FIXED_PENCE;
  const minimumPence = subtotalPence * COMMERCE_PLATFORM_CHARGE_MIN_RATE;
  return Math.round(Math.max(formulaPence, minimumPence));
}

/** GBP-major wrapper kept for existing call sites. */
export function calculatePlatformChargeGbp(subtotalGbp: number): number {
  return penceToGbp(platformChargePence(toPence(subtotalGbp)));
}

// ─── VAT disclosure (VAT-inclusive GBP pricing) ─────────────────────────────
/**
 * UK standard VAT rate. This is a UK-market constant, NOT a pricing input:
 * every GBP amount this marketplace charges is VAT-inclusive, so the
 * component derived below DISCLOSES tax already inside the gross amount.
 * It is never added to totalGbp, subtotalGbp or any persisted charge, and
 * the amount the buyer pays is unchanged by this disclosure.
 */
export const UK_VAT_STANDARD_RATE = 0.2;

function normaliseVatRate(rate: number): number {
  return Number.isFinite(rate) && rate >= 0 ? rate : UK_VAT_STANDARD_RATE;
}

export interface IncludedVatBreakdown {
  /** Always true — the gross amount already contains this VAT. */
  taxIncluded: true;
  /** Rate applied (0.2 = the UK standard 20%). */
  vatRate: number;
  /** The gross amount in integer pence — exactly what was passed in. */
  grossPence: number;
  /** VAT component in integer pence: gross − gross/(1+rate), rounded
   *  half-up exactly once. */
  vatPence: number;
  /** Net-of-VAT amount in integer pence: grossPence − vatPence. Making
   *  this the remainder guarantees component + net = gross to the penny. */
  netPence: number;
  grossGbp: number;
  /** The VAT component as GBP major units — the disclosure figure. */
  taxIncludedGbp: number;
  /** The gross amount net of the disclosed VAT, GBP major units. */
  netOfVatGbp: number;
}

function includedVatFromPence(grossPence: number, rate: number): IncludedVatBreakdown {
  const vatRate = normaliseVatRate(rate);
  const gross = Math.max(0, Math.round(grossPence));
  // The VAT fraction for an inclusive price: gross − gross/(1+rate).
  // Round the component once, then derive net as the remainder so the
  // ledger always reconciles exactly (never two independent roundings).
  const vatPence = gross <= 0 ? 0 : Math.round(gross - gross / (1 + vatRate));
  const netPence = gross - vatPence;
  return {
    taxIncluded: true,
    vatRate,
    grossPence: gross,
    vatPence,
    netPence,
    grossGbp: penceToGbp(gross),
    taxIncludedGbp: penceToGbp(vatPence),
    netOfVatGbp: penceToGbp(netPence),
  };
}

/**
 * Disclose the VAT component of a VAT-inclusive GBP gross amount, in
 * integer pence. Pure and arithmetic only — it cannot mutate the amount
 * passed in or any order total.
 */
export function computeIncludedVat(
  grossGbp: number,
  rate: number = UK_VAT_STANDARD_RATE,
): IncludedVatBreakdown {
  return includedVatFromPence(toPence(grossGbp), rate);
}

/** The additive quote-snapshot block a receipt/checkout payload can carry
 *  without changing any charge: `taxIncludedGbp` is disclosure, the gross
 *  total stays exactly the amount already charged. */
export interface VatDisclosureSnapshot {
  taxIncluded: true;
  vatRate: number;
  taxIncludedGbp: number;
  netOfVatGbp: number;
}

/** Build the additive `taxIncludedGbp`/`taxIncluded` fields for a gross
 *  amount. Wiring this into a snapshot adds disclosure only. */
export function vatDisclosureSnapshot(
  grossGbp: number,
  rate: number = UK_VAT_STANDARD_RATE,
): VatDisclosureSnapshot {
  const vat = computeIncludedVat(grossGbp, rate);
  return {
    taxIncluded: true,
    vatRate: vat.vatRate,
    taxIncludedGbp: vat.taxIncludedGbp,
    netOfVatGbp: vat.netOfVatGbp,
  };
}

/** Normalise a seller pct setting — non-integers and out-of-range values
 *  are clamped defensively; the CHECK constraint owns the stored bound. */
export function clampBundleDiscountPct(pct: number | null | undefined): number {
  if (!Number.isFinite(pct ?? NaN)) return 0;
  return Math.min(BUNDLE_DISCOUNT_MAX_PCT, Math.max(0, Math.round(Number(pct))));
}

// ─── Quantity ───────────────────────────────────────────────────────────────
/** Hard ceiling shared with POST /orders (`quantity` 1..999) and the
 *  listings.quantity_available CHECK upper bound. */
export const MAX_ORDER_QUANTITY = 999;

/** Coerce a caller-supplied quantity to a positive integer. The route
 *  rejects 0/fractional/oversized input before it reaches pricing; this is
 *  defence in depth so a bad internal call still prices at least one unit. */
function normaliseQuantity(quantity: number | null | undefined): number {
  if (!Number.isFinite(quantity ?? NaN)) return 1;
  return Math.min(MAX_ORDER_QUANTITY, Math.max(1, Math.round(Number(quantity))));
}

/**
 * The quantity an order bought, frozen into its quote_snapshot at write
 * (POST /orders) and carried through PATCH /orders/:orderId/checkout.
 *
 * Payment settlement reads this to decrement listings.quantity_available.
 * A snapshot without a usable integer falls back to 1 — every order written
 * by a path that predates multi-quantity checkout (auction win, accepted
 * offer, live lot, legacy direct checkout) is a single-unit order.
 */
export function orderQuantityFromSnapshot(quoteSnapshot: unknown): number {
  const raw = (quoteSnapshot as { quantity?: unknown } | null)?.quantity;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) return 1;
  return Math.min(MAX_ORDER_QUANTITY, raw);
}

/**
 * Whether a quote_snapshot was written by the direct marketplace checkout
 * (POST /orders) or its checkout re-bind (PATCH /orders/:orderId/checkout)
 * rather than an auction / accepted-offer / live-lot flow.
 *
 * Settlement uses this to decide whether a listing with stock left returns
 * to sale. The order-status trigger marks every paid listing 'sold'
 * (single-unit model); only the direct checkout path prices quantity, so
 * only it may undo that automatic sold for the units the buyer did not take.
 */
export function isDirectMarketplaceCheckoutSnapshot(quoteSnapshot: unknown): boolean {
  const source = (quoteSnapshot as { source?: unknown } | null)?.source;
  return source === 'direct' || source === 'checkout_completion';
}

export interface CheckoutOrderPricingInput {
  /** The locked listing price for ONE unit — gross, before any bundle
   *  discount. The integer quantity multiplies this figure in pence. */
  listSubtotalGbp: number;
  /** Units bought (1..999). Absent = 1, the single-unit contract every
   *  pre-multi-quantity caller still gets. */
  quantity?: number | null;
  /** The shipping quote the order binds — the buyer's carrier charge. */
  postageFeeGbp: number;
  /** The seller's configured bundle percent (0–50); anything else → 0. */
  bundleDiscountPct?: number | null;
  /** Validated same-seller items in this checkout (≥1 — includes this
   *  listing). Below BUNDLE_DISCOUNT_MIN_ITEMS no discount applies. */
  bundleItemCount?: number | null;
}

export interface CheckoutOrderPricing {
  /** Units priced — the normalised quantity the totals below cover. */
  quantity: number;
  /** Gross merchandise amount — unit price × quantity. */
  listSubtotalGbp: number;
  /** Seller-funded discount off the item subtotal — 0 when the checkout
   *  does not qualify. */
  bundleDiscountGbp: number;
  /** The percent actually applied — 0 when no discount priced. */
  bundleDiscountPct: number;
  /** NET merchandise subtotal persisted on orders.subtotal_gbp. */
  subtotalGbp: number;
  /** Buyer Protection fee — computed on the NET subtotal. */
  platformChargeGbp: number;
  postageFeeGbp: number;
  totalGbp: number;
  /** VAT disclosure for the gross total. These fields are ADDITIVE and
   *  informative only: totalGbp is unchanged and already includes this
   *  amount. Persisting them in a quote snapshot does not alter a charge. */
  taxIncluded: true;
  vatRate: number;
  taxIncludedGbp: number;
  netOfVatGbp: number;
}

/**
 * Price one commerce order in integer pence. Deterministic and pure — the
 * same inputs always produce the same totals, which is what makes the
 * quote and the order-write paths interchangeable.
 */
export function computeCheckoutOrderPricing(
  input: CheckoutOrderPricingInput,
): CheckoutOrderPricing {
  const quantity = normaliseQuantity(input.quantity);
  // Round the unit price to pence FIRST, then multiply: money never passes
  // through a floating-point running product, and a NUMERIC(12,2) listing
  // price always resolves to an exact integer pence amount.
  const listPence = toPence(input.listSubtotalGbp) * quantity;
  const postagePence = toPence(input.postageFeeGbp);

  const pct = clampBundleDiscountPct(input.bundleDiscountPct);
  const itemCount = Math.max(
    1,
    Number.isFinite(input.bundleItemCount ?? NaN) ? Math.round(Number(input.bundleItemCount)) : 1,
  );
  const qualifies = pct > 0 && itemCount >= BUNDLE_DISCOUNT_MIN_ITEMS;

  // Round-half-up pence — the codebase's money rounding (Math.round).
  const discountPence = qualifies ? Math.round((listPence * pct) / 100) : 0;
  const netPence = listPence - discountPence;
  const chargePence = platformChargePence(netPence);
  const totalPence = netPence + chargePence + postagePence;
  // VAT is derived FROM the already-final gross total; it never feeds back
  // into the sum above, so the charge is byte-for-byte unchanged.
  const vat = includedVatFromPence(totalPence, UK_VAT_STANDARD_RATE);

  return {
    quantity,
    listSubtotalGbp: penceToGbp(listPence),
    bundleDiscountGbp: penceToGbp(discountPence),
    bundleDiscountPct: qualifies ? pct : 0,
    subtotalGbp: penceToGbp(netPence),
    platformChargeGbp: penceToGbp(chargePence),
    postageFeeGbp: penceToGbp(postagePence),
    totalGbp: penceToGbp(totalPence),
    taxIncluded: true,
    vatRate: vat.vatRate,
    taxIncludedGbp: vat.taxIncludedGbp,
    netOfVatGbp: vat.netOfVatGbp,
  };
}

export interface BundleDiscountContext {
  /** Effective percent — 0 unless the seller's switch is on AND a positive
   *  pct is configured AND the validated bundle reaches the item minimum. */
  pct: number;
  /** The seller's stored setting before gating — persisted/diagnostic. */
  configuredPct: number;
  /** users.postage_bundle_discount — the seller's master switch. */
  enabled: boolean;
  /** The validated same-seller listing ids counting toward the bundle —
   *  always includes the listing being purchased. Persisted into
   *  quote_snapshot so PATCH /orders/:id/checkout re-resolves the same
   *  bundle context on re-bind. */
  qualifyingListingIds: string[];
  /** qualifyingListingIds.length — the count the pricing input reads. */
  itemCount: number;
}

/**
 * Resolve the bundle context for one order write — the seller's setting
 * plus which of the client's declared bundle ids actually qualify.
 *
 * A declared sibling listing counts only when durable PURCHASE evidence
 * exists for THIS buyer:
 *   - a 'created' sibling order holding a live checkout reservation
 *     (status='active' AND expires_at > NOW() — the same predicate the
 *     POST /orders conflict check uses, so an expired-but-unswept row
 *     never counts), or
 *   - the buyer's settled order for it inside the session window
 *     (status in the paid+ set, anchored on paid_at — the sibling was
 *     genuinely bought first, and a late-window payment keeps proving
 *     the bundle instead of expiring mid-checkout).
 *
 * A commerce_shipping_quotes row is deliberately NOT evidence: quoting is
 * free, buyer-bound and renewable forever — an unused quote is intent,
 * never purchase, so it can never subsidise a seller-funded discount.
 *
 * Declared ids that fail evidence — another seller's listings, quotes
 * that never became orders, ids the buyer never priced — are silently
 * excluded rather than rejected: the discount simply doesn't price.
 * `listingId` itself always counts — the route has already validated it
 * active and seller-owned.
 */
export async function resolveBundleDiscountContext(
  db: Pick<PoolClient, 'query'>,
  input: {
    sellerId: string;
    buyerId: string;
    listingId: string;
    /** Retained for call-site compatibility — evidence is order-based so
     *  no address binding is consulted. */
    addressId?: number | null;
    declaredListingIds?: readonly string[] | null;
  },
): Promise<BundleDiscountContext> {
  const sellerResult = await db.query<{
    postage_bundle_discount: boolean | null;
    bundle_discount_pct: number | null;
  }>(
    `SELECT postage_bundle_discount, bundle_discount_pct
       FROM users
      WHERE id = $1
      LIMIT 1`,
    [input.sellerId],
  );
  const sellerRow = sellerResult.rows[0];
  const enabled = sellerRow?.postage_bundle_discount === true;
  const configuredPct = clampBundleDiscountPct(sellerRow?.bundle_discount_pct);

  // Declared set — deduped, the purchased listing always a member. A set
  // that can't reach the minimum never runs the evidence query.
  const declared = [...new Set([input.listingId, ...(input.declaredListingIds ?? [])])];
  if (!enabled || configuredPct <= 0 || declared.length < BUNDLE_DISCOUNT_MIN_ITEMS) {
    return {
      pct: 0,
      configuredPct,
      enabled,
      qualifyingListingIds: [input.listingId],
      itemCount: 1,
    };
  }

  const qualifying = await db.query<{ id: string }>(
    `SELECT l.id
       FROM listings l
      WHERE l.id = ANY($1::text[])
        AND l.seller_id = $2
        AND (
          l.id = $3
          OR EXISTS (
            -- A real sibling order in 'created' whose checkout reservation
            -- is still live. The reservation alone would be intent; the
            -- bound order row is what makes it purchase evidence.
            SELECT 1
              FROM listing_checkout_reservations r
              JOIN orders ro ON ro.id = r.order_id
             WHERE r.listing_id = l.id
               AND r.buyer_id = $4
               AND r.status = 'active'
               AND r.expires_at > NOW()
               AND ro.status = 'created'
               AND ro.buyer_id = $4
          )
          OR EXISTS (
            -- A sibling the buyer actually paid for, inside the session
            -- window. Anchored on paid_at (the purchase instant), falling
            -- back to created_at only for rows that predate the column.
            SELECT 1
              FROM orders o
             WHERE o.listing_id = l.id
               AND o.buyer_id = $4
               AND o.seller_id = $2
               AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
               AND COALESCE(o.paid_at, o.created_at) > NOW() - ${BUNDLE_SIBLING_ORDER_WINDOW_SQL}
          )
        )
      ORDER BY l.id`,
    [declared, input.sellerId, input.listingId, input.buyerId],
  );

  const qualifyingIds = new Set(qualifying.rows.map((r) => r.id));
  qualifyingIds.add(input.listingId);
  const qualifyingListingIds = [...qualifyingIds];
  const itemCount = qualifyingListingIds.length;

  return {
    pct: itemCount >= BUNDLE_DISCOUNT_MIN_ITEMS ? configuredPct : 0,
    configuredPct,
    enabled,
    qualifyingListingIds,
    itemCount,
  };
}

/**
 * The validated bundle set frozen into a checkout quote_snapshot — the
 * ids PATCH /orders/:orderId/checkout and the payment-time re-validation
 * re-resolve. Returns undefined when the snapshot carries no usable set.
 */
export function bundleListingIdsFromSnapshot(
  quoteSnapshot: unknown,
): string[] | undefined {
  const ids = (quoteSnapshot as { bundleListingIds?: unknown } | null)
    ?.bundleListingIds;
  if (!Array.isArray(ids)) return undefined;
  const strings = ids.filter((id): id is string => typeof id === 'string');
  return strings.length > 0 ? strings : undefined;
}

// ─── Postage model v2 (W30-A) ────────────────────────────────────────────────
//
// Two product rulings, both server-authoritative:
//
//  1. listings.shipping_payer honoured — a 'seller' line bills the buyer
//     £0 postage; the seller absorbs the label cost. The flag is read at
//     order-write and FROZEN into quote_snapshot.postage.shippingPayer so
//     a re-bind or payment re-validation never re-prices a line against a
//     listing edit the buyer never saw.
//
//  2. Seller combined-postage opt-in (users.combined_postage, migration
//     354). When the seller opted in AND the validated checkout group
//     holds 2+ same-seller listings, the group's postage is the MAX
//     single-item quote rather than the per-item sum. Orders are
//     single-listing rows, so the allocation lands per order:
//       'combined_payer'  — this listing carries the group's max quote;
//                         it bills the residual (groupMax − postage
//                         already settled on paid siblings).
//       'combined_member' — a sibling order carries the group postage;
//                         this line bills £0.
//     Postage settled on paid group siblings counts toward the group so
//     a pay-then-add-more flow can never over-collect: Σ postage charged
//     across the group stays exactly the max single-item quote.
//
// The group is validated against the same PURCHASE evidence the bundle
// discount uses — a 'created' sibling order holding a live checkout
// reservation, or a settled sibling order inside the session window.
// Client-declared ids alone never form a group.

/** How an order's postage_fee_gbp was priced — persisted on
 *  orders.postage_model and replayed into quote_snapshot.postage.model so
 *  receipts can name WHY a line was free/charged without recomputing. */
export type PostageModel =
  | 'per_item'
  | 'seller_covered'
  | 'combined_payer'
  | 'combined_member';

export interface PostageGroupMember {
  listingId: string;
  /** The member's bound order id — null for the line being priced before
   *  its own INSERT lands (POST /orders). */
  orderId: string | null;
  /** The member's order already settled — its postage_fee_gbp is money
   *  already collected toward the group charge. */
  settled: boolean;
  /** The single-item BUYER postage for this line in integer pence — the
   *  bound carrier quote, or 0 when the listing is seller-covered. */
  buyerPostagePence: number;
  /** Postage actually charged on a settled member (orders.postage_fee_gbp).
   *  Meaningless on live 'created' members — their figure is whatever the
   *  current pricing pass assigns. */
  settledPostagePence?: number;
  /** The member listing's shipping_payer — a 'seller' line never carries
   *  a buyer postage, combined flag or not. */
  shippingPayer: string | null;
}

export interface PostageGroupContext {
  /** users.combined_postage — the seller's opt-in flag. */
  combinedPostageEnabled: boolean;
  /** The line being priced — always a member of `members`. */
  self: PostageGroupMember;
  /** Validated same-seller group members — self plus every declared
   *  sibling with real order evidence. */
  members: PostageGroupMember[];
}

export interface PostageChargeDecision {
  model: PostageModel;
  /** The postage_fee_gbp this order bills — integer pence. */
  chargedPence: number;
  /** The group's combined postage (max single-item quote) — set on
   *  combined_* models only. */
  groupPostagePence?: number;
  /** The member listing carrying the group charge. */
  payerListingId?: string | null;
  /** The validated group membership — frozen into quote_snapshot so
   *  re-binds and payment re-validation re-resolve the same set. */
  groupListingIds?: string[];
}

/**
 * Pure postage decision for the line being priced. Deterministic — the
 * payer is the largest single-item quote, ties broken by ascending listing
 * id, so every write path and the client projection name the same carrier
 * line. All arithmetic integer pence.
 */
export function decidePostageCharge(
  ctx: PostageGroupContext,
): PostageChargeDecision {
  const self = ctx.self;

  // shipping_payer wins over everything — a seller-covered line is free
  // to the buyer whether or not a combined group exists.
  if (self.shippingPayer === 'seller') {
    return { model: 'seller_covered', chargedPence: 0 };
  }

  if (!ctx.combinedPostageEnabled || ctx.members.length < 2) {
    return { model: 'per_item', chargedPence: self.buyerPostagePence };
  }

  const groupPostagePence = Math.max(
    ...ctx.members.map((m) => m.buyerPostagePence),
  );
  const payer = [...ctx.members].sort(
    (a, b) =>
      b.buyerPostagePence - a.buyerPostagePence ||
      (a.listingId < b.listingId ? -1 : a.listingId > b.listingId ? 1 : 0),
  )[0]!;
  // Postage already settled on OTHER group orders counts toward the
  // group — the live payer bills only what remains of the max quote.
  const settledElsewherePence = ctx.members
    .filter((m) => m.settled && m.listingId !== self.listingId)
    .reduce((sum, m) => sum + (m.settledPostagePence ?? 0), 0);
  const residualPence = Math.max(0, groupPostagePence - settledElsewherePence);
  const isPayer = payer.listingId === self.listingId;

  return {
    model: isPayer ? 'combined_payer' : 'combined_member',
    chargedPence: isPayer ? residualPence : 0,
    groupPostagePence,
    payerListingId: payer.listingId,
    groupListingIds: ctx.members.map((m) => m.listingId).sort(),
  };
}

/**
 * Resolve the postage group for one order write — the seller's
 * combined_postage flag plus which of the client's declared same-seller
 * listings carry real purchase evidence for THIS buyer:
 *   - a 'created' sibling order holding a live checkout reservation
 *     (the same predicate resolveBundleDiscountContext uses), or
 *   - a settled sibling order inside the session window — its
 *     postage_fee_gbp is money already collected toward the group.
 *
 * The line being priced is always a member, synthesized from the caller's
 * inputs (its bound quote and frozen/fresh shipping_payer) — never from
 * an existing row, so a PATCH re-bind prices the NEW quote.
 */
export async function resolvePostageGroupContext(
  db: Pick<PoolClient, 'query'>,
  input: {
    sellerId: string;
    buyerId: string;
    listingId: string;
    /** listings.shipping_payer for the line being priced — the write path
     *  passes the fresh listing flag, the re-bind path the snapshot's. */
    shippingPayer: string | null;
    /** The bound carrier quote for this line (GBP major). */
    quoteGbp: number;
    /** The order id when one exists (re-bind / payment re-validation) —
     *  kept on the self member so callers can skip it in sibling passes. */
    selfOrderId?: string | null;
    declaredListingIds?: readonly string[] | null;
  },
): Promise<PostageGroupContext> {
  const self: PostageGroupMember = {
    listingId: input.listingId,
    orderId: input.selfOrderId ?? null,
    settled: false,
    buyerPostagePence:
      input.shippingPayer === 'seller' ? 0 : toPence(input.quoteGbp),
    shippingPayer: input.shippingPayer,
  };

  const sellerResult = await db.query<{ combined_postage: boolean | null }>(
    `SELECT combined_postage
       FROM users
      WHERE id = $1
      LIMIT 1`,
    [input.sellerId],
  );
  const combinedPostageEnabled = sellerResult.rows[0]?.combined_postage === true;

  // Declared set — deduped, the purchased listing always a member. A set
  // that can't form a group never runs the evidence query.
  const declared = [
    ...new Set([input.listingId, ...(input.declaredListingIds ?? [])]),
  ];
  if (!combinedPostageEnabled || declared.length < 2) {
    return { combinedPostageEnabled, self, members: [self] };
  }

  const evidence = await db.query<{
    order_id: string;
    listing_id: string;
    status: string;
    postage_fee_gbp: number | string;
    shipping_payer: string | null;
    single_quote_gbp: number | string;
  }>(
    `SELECT DISTINCT ON (o.listing_id)
            o.id AS order_id,
            o.listing_id,
            o.status,
            o.postage_fee_gbp,
            l.shipping_payer,
            -- The member's single-item quote: the bound shipping quote,
            -- falling back to the charged postage for rows written before
            -- quotes bound to orders.
            COALESCE(sq.price_gbp, o.postage_fee_gbp) AS single_quote_gbp
       FROM orders o
       JOIN listings l ON l.id = o.listing_id
       LEFT JOIN commerce_shipping_quotes sq ON sq.id = o.shipping_quote_id
      WHERE o.listing_id = ANY($1::text[])
        AND o.buyer_id = $2
        AND o.seller_id = $3
        AND (
          (
            o.status = 'created'
            AND EXISTS (
              -- A live reservation makes the 'created' row real purchase
              -- evidence — the same predicate the bundle gate applies.
              SELECT 1
                FROM listing_checkout_reservations r
               WHERE r.order_id = o.id
                 AND r.buyer_id = $2
                 AND r.status = 'active'
                 AND r.expires_at > NOW()
            )
          )
          OR (
            o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND COALESCE(o.paid_at, o.created_at) > NOW() - ${BUNDLE_SIBLING_ORDER_WINDOW_SQL}
          )
        )
      -- One row per listing: a live 'created' order wins over any settled
      -- one (both only exist when a lapsed purchase returned to sale).
      ORDER BY o.listing_id,
               CASE WHEN o.status = 'created' THEN 0 ELSE 1 END,
               o.created_at DESC`,
    [declared, input.buyerId, input.sellerId],
  );

  const members: PostageGroupMember[] = [self];
  for (const row of evidence.rows) {
    // The line being priced is synthesized from inputs — its row (if one
    // exists) carries the OLD bound quote, not the one being priced.
    if (row.listing_id === input.listingId) continue;
    const settled = row.status !== 'created';
    members.push({
      listingId: row.listing_id,
      orderId: row.order_id,
      settled,
      buyerPostagePence:
        row.shipping_payer === 'seller' ? 0 : toPence(Number(row.single_quote_gbp)),
      settledPostagePence: settled ? toPence(Number(row.postage_fee_gbp)) : 0,
      shippingPayer: row.shipping_payer,
    });
  }

  return { combinedPostageEnabled, self, members };
}

// ─── Persisted postage breakdown (quote_snapshot.postage) ────────────────────

/** The audit block frozen into orders.quote_snapshot.postage — the
 *  "surcharge breakdown row" the receipts read back. */
export interface PostageBreakdownSnapshot {
  model: PostageModel;
  /** The listing's shipping_payer frozen at quote-write — a 'seller'
   *  line stays free across re-binds even if the listing is edited. */
  shippingPayer: 'buyer' | 'seller' | null;
  /** The single-item buyer postage for this line — 0 when seller-covered. */
  itemPostageGbp: number;
  /** Combined-group facts — present on combined_* models only. */
  groupListingIds?: string[];
  groupPostageGbp?: number;
  payerListingId?: string | null;
}

/** Build the snapshot block for a decided charge. */
export function postageBreakdownSnapshot(
  decision: PostageChargeDecision,
  self: PostageGroupMember,
): PostageBreakdownSnapshot {
  const block: PostageBreakdownSnapshot = {
    model: decision.model,
    shippingPayer: self.shippingPayer === 'seller' ? 'seller' : 'buyer',
    itemPostageGbp: penceToGbp(self.buyerPostagePence),
  };
  if (decision.model === 'combined_payer' || decision.model === 'combined_member') {
    block.groupListingIds = decision.groupListingIds;
    block.groupPostageGbp = penceToGbp(decision.groupPostagePence ?? 0);
    block.payerListingId = decision.payerListingId ?? null;
  }
  return block;
}

/**
 * Read the postage block back off a quote_snapshot — the group membership
 * PATCH /orders/:orderId/checkout and payment re-validation re-resolve,
 * and the wire field order payloads serialize. Returns null for orders
 * written before postage model v2.
 */
export function postageBreakdownFromSnapshot(
  quoteSnapshot: unknown,
): PostageBreakdownSnapshot | null {
  const block = (quoteSnapshot as { postage?: unknown } | null)?.postage;
  if (!block || typeof block !== 'object') return null;
  const b = block as Record<string, unknown>;
  const model = b.model;
  if (
    model !== 'per_item' &&
    model !== 'seller_covered' &&
    model !== 'combined_payer' &&
    model !== 'combined_member'
  ) {
    return null;
  }
  return {
    model,
    shippingPayer:
      b.shippingPayer === 'seller'
        ? 'seller'
        : b.shippingPayer === 'buyer'
          ? 'buyer'
          : null,
    itemPostageGbp:
      typeof b.itemPostageGbp === 'number' && Number.isFinite(b.itemPostageGbp)
        ? b.itemPostageGbp
        : 0,
    groupListingIds: Array.isArray(b.groupListingIds)
      ? b.groupListingIds.filter((v): v is string => typeof v === 'string')
      : undefined,
    groupPostageGbp:
      typeof b.groupPostageGbp === 'number' && Number.isFinite(b.groupPostageGbp)
        ? b.groupPostageGbp
        : undefined,
    payerListingId: typeof b.payerListingId === 'string' ? b.payerListingId : null,
  };
}
