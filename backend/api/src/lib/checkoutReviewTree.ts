/**
 * Checkout review-section component tree — the D2 v1 server-driven
 * projection for the checkout REVIEW section.
 *
 * Pure builder: POST /shipping/quote (backend/api/src/index.ts) calls it
 * behind the `CHECKOUT_REVIEW_TREE_ENABLED` flag and attaches the result
 * as an additive `reviewTree` field. The field is absent entirely when the
 * flag is off, so today's response shape — and the client's render path —
 * are untouched by default.
 *
 * The wire shape is declared once in packages/contracts/checkoutReview.d.ts.
 * This module is the only place that builds it, and it builds every node
 * field-by-field from an explicit source: caller input is never spread into
 * a payload, so a field the contract does not declare cannot leak through
 * (the privacy projection test pins exactly that).
 *
 * Fail-closed emission: a node exists only when its evidence exists —
 * no item-summary node without a listing title, no delivery node without a
 * quote. An empty tree is honest, never a fabricated row.
 *
 * Order-frozen precedence (D2 review R1): when the route resolved a bound
 * order for the checkout, the builder sources the order's frozen facts (the
 * same fields the flag-off screen reads) — the order-resolved title and the
 * frozen postage model — so the tree states the same review facts the
 * screen does. The quote's numbers are never overwritten; display only.
 */

import type {
  CheckoutReviewComponentNode,
  CheckoutReviewTree,
} from '../../../../packages/contracts/checkoutReview.js';

/** The quote facts the review section's delivery row renders today —
 *  the structural subset of the route's recommended-quote entry. */
export interface CheckoutReviewTreeQuoteFacts {
  carrierLabel: string;
  etaMinDays: number;
  etaMaxDays: number;
  buyerPostageGbp: number;
  shippingPayer: 'buyer' | 'seller' | null;
  tracking: boolean;
  live: boolean;
}

/** The bound order's review-relevant facts — present only when the route
 *  resolved a bound 'created' order for this checkout through its reservation
 *  link (this buyer + this listing). The same fields the flag-off screen
 *  reads off the order: the frozen postage model and the order-resolved
 *  listing title. Absent/null = listing-bound checkout: the quote facts and
 *  the listing read are the source. */
export interface CheckoutReviewTreeBoundOrderFacts {
  /** orders.postage_model as the checkout serializer names it
   *  ('per_item' | 'seller_covered' | 'combined_*'); null when the column
   *  carries none. Display-only — nothing here changes what is billed. */
  postageModel: string | null;
  /** The listing title resolved through the order (the join
   *  GET /orders/:orderId serves) — null when the order's listing row is
   *  gone. A blank resolved title emits no summary node; the client's own
   *  title chain (feed cache, generic label) then renders, exactly as the
   *  flag-off path does. */
  listingTitle: string | null;
}

/** Everything the projection is allowed to know about the checkout being
 *  reviewed. Deliberately narrow: no buyer/seller/listing/order ids, no
 *  P&L, no quote identifiers — the contract's privacy rule stated as a
 *  type, so the route cannot accidentally hand the builder more. */
export interface CheckoutReviewTreeSource {
  /** Listing title at quote time — null on postcode-only quotes. Superseded
   *  by `boundOrder.listingTitle` when a bound order exists (R1). */
  listingTitle: string | null;
  /** Seller username as the item card shows it — null when the seller row
   *  carries none. A username, never a user id. */
  sellerUsername: string | null;
  /** The recommended quote's delivery facts — null when the route returned
   *  no quotes (unavailable region, fallback path). */
  quote: CheckoutReviewTreeQuoteFacts | null;
  /** D2 review R1 — the bound order's frozen facts when the checkout has a
   *  bound order. When present, the order-resolved title is the summary's
   *  title source and the delivery node carries the frozen postage model;
   *  the quote's own numbers are never overwritten by it. */
  boundOrder?: CheckoutReviewTreeBoundOrderFacts | null;
}

/**
 * Build the review-section tree. Every node is evidence-gated:
 *  - item summary only with a non-blank title (the bound order's resolved
 *    title when one exists — R1 — else the quote-time listing title),
 *  - delivery only with a recommended quote.
 * Node order mirrors the section's stacking order (summary, then delivery).
 *
 * Order-frozen precedence (D2 review R1): when the source carries bound-order
 * facts, the order-resolved title supersedes the quote-time listing read and
 * the delivery node carries the order's frozen postage model alongside the
 * quote's payer — the client's shared helper (resolveReviewDeliveryPresentation)
 * combines the two with the same expression the flag-off screen runs, so the
 * tree states the covered fact the screen states. The builder only sources
 * facts field-by-field; it never decides covered itself and never overwrites
 * the quote's numbers.
 */
export function buildCheckoutReviewTree(source: CheckoutReviewTreeSource): CheckoutReviewTree {
  const nodes: CheckoutReviewComponentNode[] = [];

  // R1 — title precedence: a bound order's resolved title wins over the
  // quote-time listing read (the flag-off screen reads boundOrder's title
  // first). A blank resolved title emits no summary node — the client's own
  // title chain then renders, exactly as it does flag-off.
  const boundOrder = source.boundOrder ?? null;
  const rawTitle = boundOrder ? boundOrder.listingTitle : source.listingTitle;
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (title.length > 0) {
    nodes.push({
      componentId: 'checkout_review_item_summary',
      categoryKey: 'summary',
      props: {
        title,
        sellerUsername:
          typeof source.sellerUsername === 'string' && source.sellerUsername.trim().length > 0
            ? source.sellerUsername
            : null,
      },
    });
  }

  const quote = source.quote;
  if (quote) {
    nodes.push({
      componentId: 'checkout_review_delivery',
      categoryKey: 'delivery',
      props: {
        carrierLabel: quote.carrierLabel,
        etaMinDays: quote.etaMinDays,
        etaMaxDays: quote.etaMaxDays,
        buyerPostageGbp: quote.buyerPostageGbp,
        shippingPayer: quote.shippingPayer ?? null,
        // R1 — the frozen classification the client's shared precedence
        // helper combines with the quote's payer. Field-by-field: nothing
        // else off the bound-order row rides through, and the quote's own
        // numbers above stay the quote's numbers (display-only).
        boundOrderPostageModel:
          typeof boundOrder?.postageModel === 'string' ? boundOrder.postageModel : null,
        tracking: quote.tracking === true,
        live: quote.live === true,
      },
    });
  }

  return { version: 1, nodes };
}

/**
 * Resolve the feature flag at REQUEST time — the route reads
 * `process.env` per request and passes it here, so a deploy can flip the
 * flag without a restart and a test can flip it without module reload.
 *
 * Strictly opt-in: only the exact string 'true' enables the projection.
 * Unset, empty, 'false', '1', 'TRUE ' — all off. Off means the field is
 * absent from the response entirely; clients render today's path.
 */
export function isCheckoutReviewTreeEnabled(
  env: Record<string, string | undefined>,
): boolean {
  return env.CHECKOUT_REVIEW_TREE_ENABLED === 'true';
}
