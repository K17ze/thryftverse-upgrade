/**
 * Checkout review-section renderer registry — the client half of the D2 v1
 * server-driven review section.
 *
 * The backend emits a component tree (packages/contracts/checkoutReview.d.ts,
 * projected in backend/api/src/lib/checkoutReviewTree.ts) behind a default-off
 * flag. This module is the single place that maps a tree `componentId` to the
 * component that renders it — today's existing review components, registered
 * under their contract ids.
 *
 * Fail-closed rules (contract-binding):
 *  - An unknown `componentId` is SKIPPED and logged (console.warn) — never
 *    rendered, never a crash, never a placeholder. The rest of the tree
 *    still renders, so a newer backend never breaks an older client.
 *  - Node payloads are structured JSON; every string is rendered as text.
 *    No payload field is ever interpreted as markup or script.
 *
 * Composition model (v1): the tree supplies the SERVER-OWNED facts of the
 * review section's slots — the item/seller summary's title + seller username
 * and the delivery row's quote facts. Everything the server cannot know —
 * interactive handlers, a11y copy, GBP formatting, the client-resolved price
 * and quantity — comes from the render context the screen builds from today's
 * derivations, so a rendered slot is byte-identical to the flag-off path when
 * the tree carries the same facts (the golden parity test pins exactly that).
 *
 * Order-vs-quote precedence (D2 review R1): the delivery row's postage
 * classification now travels WITH the tree — the node carries the bound
 * order's frozen postage model alongside the quote's payer, and the shared
 * helper (resolveReviewDeliveryPresentation) makes the same decision the
 * flag-off screen makes, so the two paths can never diverge. The returns
 * trust row and the buyer-protection row stay client-resolved and are
 * deliberately NOT tree-composed — see the contract header for why.
 */

import React from 'react';
import type {
  CheckoutReviewComponentId,
  CheckoutReviewComponentNode,
  CheckoutReviewTree,
} from '../../../../packages/contracts/checkoutReview';
import { CheckoutItemSummary } from './CheckoutItemSummary';
import { CheckoutSelectionRow } from './CheckoutSelectionRow';
import {
  resolveReviewDeliveryPresentation,
  sellerCoveredPostageLabel,
  toEtaLabelFromRange,
} from '../../utils/checkoutFlow';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** The screen-derived layer a tree node is composed into. Built by the
 *  checkout screen from today's derivations — the same values the flag-off
 *  path renders — so the only delta a tree introduces is its own facts. */
export interface CheckoutReviewRenderContext {
  /** The item-summary slot's client-owned props (image, seller record,
   *  formatted price, quantity, interactive handlers). */
  itemSummary: {
    imageUrl: string;
    seller: {
      id: string;
      username: string | null;
      avatar: string | null;
      rating?: number | null;
      reviewCount?: number | null;
    };
    priceLabel: string;
    quantity?: number;
    onPressSeller?: () => void;
    onPressMessage?: () => void;
  };
  /** The delivery row's interactive layer — label, icon, press handler,
   *  warning/error text and a11y. The tree supplies the carrier facts. */
  deliveryRow: Pick<
    React.ComponentProps<typeof CheckoutSelectionRow>,
    | 'label'
    | 'icon'
    | 'onPress'
    | 'isFilled'
    | 'warningText'
    | 'errorText'
    | 'accessibilityLabel'
    | 'accessibilityHint'
  >;
  /** The screen's GBP formatter (formatFromFiat) — the tree ships numbers,
   *  the client owns display formatting. */
  formatPrice: (gbp: number) => string;
}

interface CheckoutReviewNodeProps {
  node: CheckoutReviewComponentNode;
  context: CheckoutReviewRenderContext;
}

/** The item/seller summary node — today's CheckoutItemSummary, with the
 *  tree's title and seller username. The seller record's other fields
 *  (trust facts, avatar, id) stay client-owned; a null username falls back
 *  to the client's own seller record exactly as the flag-off path does. */
function CheckoutReviewItemSummaryNode({ node, context }: CheckoutReviewNodeProps) {
  if (node.componentId !== 'checkout_review_item_summary') return null;
  const { title, sellerUsername } = node.props;
  return (
    <CheckoutItemSummary
      title={title}
      imageUrl={context.itemSummary.imageUrl}
      seller={{
        ...context.itemSummary.seller,
        username: sellerUsername ?? context.itemSummary.seller.username,
      }}
      priceLabel={context.itemSummary.priceLabel}
      quantity={context.itemSummary.quantity}
      onPressSeller={context.itemSummary.onPressSeller}
      onPressMessage={context.itemSummary.onPressMessage}
    />
  );
}

/** The delivery row node — today's CheckoutSelectionRow, with the tree's
 *  quote facts composed into the same subtitle/action copy the screen
 *  builds from the selected quote: the ETA range, the "(Estimated)" marker
 *  for a non-live quote, the tracking suffix, and the seller-covered vs
 *  buyer-paid postage label. */
function CheckoutReviewDeliveryNode({ node, context }: CheckoutReviewNodeProps) {
  const { t } = useAppTranslation('commerce');
  if (node.componentId !== 'checkout_review_delivery') return null;
  const {
    carrierLabel, etaMinDays, etaMaxDays, buyerPostageGbp,
    shippingPayer, tracking, live, boundOrderPostageModel,
  } = node.props;
  // D2 review R1 — the SAME order-frozen precedence the flag-off screen
  // runs (resolveReviewDeliveryPresentation): a bound order's frozen
  // 'seller_covered' model wins over the live quote's payer, so the tree
  // states the covered fact the screen states — never a price the order
  // does not bill. A tree emitted before the field (or a listing-bound
  // checkout) carries null/absent and defers to the quote alone, exactly
  // as the flag-off formula does with no bound order.
  const { covered } = resolveReviewDeliveryPresentation(
    { sellerCovered: shippingPayer === 'seller' },
    boundOrderPostageModel == null ? null : { postageModel: boundOrderPostageModel },
  );
  const etaLabel = toEtaLabelFromRange(etaMinDays, etaMaxDays);
  const subtitle = `${etaLabel}${live ? '' : ` (${t('checkout.estimated')})`}${tracking ? ` · ${t('checkout.tracking')}` : ''}`;
  const actionLabel = covered
    ? sellerCoveredPostageLabel()
    : context.formatPrice(buyerPostageGbp);
  return (
    <CheckoutSelectionRow
      {...context.deliveryRow}
      title={carrierLabel}
      subtitle={subtitle}
      actionLabel={actionLabel}
    />
  );
}

/** The slot a registered component renders into. v1 renders slot-wise: the
 *  tree decides WHICH server-owned slots carry content and with what facts;
 *  the section's stacking order stays the screen's (order-aware composition
 *  is a later step — it needs the tree to carry interactive rows or the
 *  client to accept reordering, and golden parity forbids both today). */
export type CheckoutReviewSlot = 'itemSummary' | 'delivery';

interface CheckoutReviewRegistryEntry {
  slot: CheckoutReviewSlot;
  component: React.ComponentType<CheckoutReviewNodeProps>;
}

const registry = new Map<CheckoutReviewComponentId, CheckoutReviewRegistryEntry>();

// Today's existing review components, registered under their contract ids.
// Adding a surface later means adding an entry here and a node type in the
// contract — nothing else changes.
registry.set('checkout_review_item_summary', {
  slot: 'itemSummary',
  component: CheckoutReviewItemSummaryNode,
});
registry.set('checkout_review_delivery', {
  slot: 'delivery',
  component: CheckoutReviewDeliveryNode,
});

/** Registry lookup — the single source of truth for "can this client render
 *  this componentId". Exported for tests and diagnostics. */
export function getCheckoutReviewRegistryEntry(
  componentId: string,
): CheckoutReviewRegistryEntry | undefined {
  return registry.get(componentId as CheckoutReviewComponentId);
}

/** The tree's nodes grouped into the slots they render. Unknown componentIds
 *  are skipped and logged — the fail-closed rule — and the rest of the tree
 *  still renders. Within a slot the first node wins; a duplicate id is a
 *  server bug the client neither renders twice nor crashes on. */
export interface CheckoutReviewNodeSlots {
  itemSummary?: Extract<CheckoutReviewComponentNode, { componentId: 'checkout_review_item_summary' }>;
  delivery?: Extract<CheckoutReviewComponentNode, { componentId: 'checkout_review_delivery' }>;
}

export function groupCheckoutReviewNodes(tree: CheckoutReviewTree): CheckoutReviewNodeSlots {
  const slots: CheckoutReviewNodeSlots = {};
  for (const node of tree?.nodes ?? []) {
    const componentId = node?.componentId;
    const entry = typeof componentId === 'string' ? getCheckoutReviewRegistryEntry(componentId) : undefined;
    if (!entry) {
      // Fail closed: an id this client does not know is skipped and logged,
      // never rendered and never a crash.
      console.warn(
        '[checkout-review] unknown review componentId skipped:',
        typeof componentId === 'string' ? componentId : String(componentId),
      );
      continue;
    }
    if (entry.slot === 'itemSummary' && !slots.itemSummary) {
      slots.itemSummary = node as CheckoutReviewNodeSlots['itemSummary'];
    } else if (entry.slot === 'delivery' && !slots.delivery) {
      slots.delivery = node as CheckoutReviewNodeSlots['delivery'];
    }
  }
  return slots;
}

// Re-exported for the slot renderers in CheckoutSelectionSection.
export { CheckoutReviewItemSummaryNode, CheckoutReviewDeliveryNode };
