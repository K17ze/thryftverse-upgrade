/**
 * Checkout review-section wire contract — the server-composed component
 * tree for the checkout REVIEW section (campaign decision D2, v1).
 *
 * Source of truth: backend/api/src/lib/checkoutReviewTree.ts, projected
 * additively onto POST /shipping/quote (backend/api/src/index.ts) behind
 * the `CHECKOUT_REVIEW_TREE_ENABLED` env flag read at request time. Flag
 * off (the default) → the field is absent entirely and clients render
 * today's client-composed path untouched.
 *
 * Mechanism (Coinbase U4 — UIComponentContainer trees): the backend emits
 * a typed component tree; the client renders registered components keyed
 * by `componentId`. New/changed review-section layouts can ship without an
 * app release once the client registers the new ids.
 *
 * Fail-closed rules (binding on every client):
 *  - An unknown `componentId` is SKIPPED and logged — never rendered, never
 *    a crash, never a placeholder. The rest of the tree still renders.
 *  - `props` are structured JSON only — no free-form HTML, no script, no
 *    markup. Renderers treat every string as text; a payload that carries
 *    markup is a contract violation, not a feature.
 *
 * Privacy rules (binding on the projection):
 *  - Payloads carry only the facts the review section already renders
 *    today. No user ids, no P&L, no internal identifiers — never buyerId,
 *    sellerId, listingId, orderId, quoteId, quoteHash, addressId,
 *    paymentMethodId; no email, phone or postcode. The builder constructs
 *    each node field-by-field; it never spreads caller input into a payload.
 *
 * v1 boundary (deliberate): the tree carries the QUOTE-owned facts of the
 * review section, plus the one order-frozen fact the delivery row's postage
 * precedence needs — `boundOrderPostageModel`, the bound order's frozen
 * postage model, which the route resolves through the checkout reservation
 * when this buyer holds a bound 'created' order for the listing (D2 review
 * R1). The client's shared helper (resolveReviewDeliveryPresentation in
 * frontend/src/utils/checkoutFlow.ts) combines it with the quote's payer —
 * the same expression the flag-off screen runs — so both render paths state
 * the same covered fact. Evidence whose truth source is broader
 * order-vs-quote precedence — the returns trust row (the order's frozen
 * policy wins over a re-fetched quote) and the buyer-protection row
 * (evidenced by the order's fee) — stays client-resolved; the route does not
 * project the order's policy or fee, so the tree cannot show a policy the
 * buyer did not purchase.
 *
 * Money fields are GBP major-unit numbers, per the package convention.
 *
 * Type-only module: consumers use `import type`.
 */

/** Closed vocabulary of review-section component ids. The client registry
 *  keys on these; anything else fails closed (skip + log). */
export type CheckoutReviewComponentId =
  | 'checkout_review_item_summary'
  | 'checkout_review_delivery';

/** Layout grouping hint for the section's stacking — mirrors Coinbase's
 *  `categoryName`. v1 renders slot-wise; the key documents intent. */
export type CheckoutReviewCategoryKey = 'summary' | 'delivery';

/** The item/seller summary card's server-owned facts. The client owns the
 *  image, the formatted price, quantity and the interactive handlers. */
export interface CheckoutReviewItemSummaryProps {
  /** The listing title at quote time — or, when the checkout has a bound
   *  order, the title resolved through that order (D2 review R1: the
   *  order-frozen source wins, the same precedence the flag-off screen
   *  runs). */
  title: string;
  /** Seller username as the item card shows it today ("from {seller}").
   *  Null when the seller row carries none — the client falls back the way
   *  it already does. A username is not a user id; no id ships here. */
  sellerUsername: string | null;
}

/** The delivery row's server-owned facts — the quote's own numbers. The
 *  client owns the row's interactivity, a11y copy and the GBP formatting. */
export interface CheckoutReviewDeliveryProps {
  /** Carrier label the row shows today (quote.carrierLabel). */
  carrierLabel: string;
  etaMinDays: number;
  etaMaxDays: number;
  /** What the buyer's order bills for postage — 0 when the seller covers
   *  it. The carrier's label price is NOT this figure. */
  buyerPostageGbp: number;
  /** The listing's postage payer at quote time — one input to the client's
   *  postage precedence, not the whole decision (see
   *  boundOrderPostageModel). */
  shippingPayer: 'buyer' | 'seller' | null;
  /** D2 review R1 — the bound order's frozen postage model when the route
   *  resolved a bound 'created' order for this checkout through its
   *  reservation link (the same field the flag-off screen reads off the
   *  order). Null for a listing-bound checkout and when the route resolved
   *  no bound order; absent on trees emitted before this field — treated as
   *  no bound order. The client's shared precedence helper is the only thing
   *  that combines this with the quote's shippingPayer, so the tree states
   *  the covered fact the screen states. Display-only: the quote's own
   *  numbers above are never overwritten by it, and nothing here changes a
   *  charge. */
  boundOrderPostageModel?: string | null;
  tracking: boolean;
  /** Live carrier quote vs fallback estimate — drives the "(Estimated)"
   *  marker the row already prints. */
  live: boolean;
}

/** One server-composed review-section node. Discriminated on componentId:
 *  the id, the category and the payload shape travel together, so a client
 *  can never pair an id with the wrong props by accident. */
export type CheckoutReviewComponentNode =
  | {
      componentId: 'checkout_review_item_summary';
      categoryKey: 'summary';
      props: CheckoutReviewItemSummaryProps;
    }
  | {
      componentId: 'checkout_review_delivery';
      categoryKey: 'delivery';
      props: CheckoutReviewDeliveryProps;
    };

/** The tree POST /shipping/quote emits additively as `reviewTree` when the
 *  flag is on. An empty `nodes` array is honest — the route reached the
 *  response but no review fact had evidence. */
export interface CheckoutReviewTree {
  /** Wire-version of the tree shape. Bump only with a coordinated client. */
  version: 1;
  nodes: CheckoutReviewComponentNode[];
}
