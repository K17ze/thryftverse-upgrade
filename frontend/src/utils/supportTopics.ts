/**
 * Order support-topic eligibility — the single owner layer for "which
 * topics can this viewer file against this order".
 *
 * Two gates, both duplicated server-side (the client gate exists to keep
 * ineligible topics out of the picker, not to authorise anything):
 *
 *  - Role: buyer-semantics topics (claims about receipt, condition, contents,
 *    authenticity, or return) must not be fileable by the seller viewing the order.
 *  - Status: a topic only appears while the order is in a status where the
 *    claim is meaningful (e.g. 'not_received' only once the parcel has
 *    shipped or failed/returned; 'not_as_described' only after delivery).
 *    The 'return' topic additionally requires the 14-day return window.
 */

import { isWithinReturnWindow } from './returnCase';
import {
  CARRIER_FAILURE_STATUSES,
  IN_TRANSIT_STATUSES,
} from '../../../packages/domain/orderStatus';

/**
 * The states in which a buyer's claim about a parcel is meaningful: the carrier
 * has it, the buyer has it, or the shipment failed. Composed from the shared
 * order vocabulary rather than spelled out here — this table used to carry the
 * same 'shipped'/'in transit'/'out for delivery' list four times, which is how
 * a status added on one side goes missing on the other.
 */
const PARCEL_CLAIM_STATUSES: readonly string[] = [
  ...IN_TRANSIT_STATUSES,
  'delivered',
  ...CARRIER_FAILURE_STATUSES,
];
/** The parcel is with the carrier and the buyer has no claim on the item yet. */
const PARCEL_IN_TRANSIT_STATUSES: readonly string[] = [...IN_TRANSIT_STATUSES];

export interface SupportTopicRule {
  id: string;
  label: string;
  description: string;
  requiresStatus: readonly string[] | null;
  /** Buyer-claim semantics — never fileable by the seller. */
  buyerOnly?: boolean;
  /** Offered from state-specific order context, not the general topic picker. */
  contextualOnly?: boolean;
}

export const SUPPORT_TOPIC_RULES = [
  // 'delivery_failed'/'returned' belong in "not received" — a failed or
  // returned parcel is precisely the not-received case for the buyer.
  { id: 'not_received', label: 'Item not received', description: 'My order has not arrived within the expected timeframe.', requiresStatus: PARCEL_CLAIM_STATUSES, buyerOnly: true },
  { id: 'not_as_described', label: 'Not as described', description: 'The item condition, size, or authenticity does not match the listing.', requiresStatus: ['delivered'], buyerOnly: true },
  { id: 'counterfeit', label: 'Authenticity issue', description: 'The item may not be authentic.', requiresStatus: ['delivered'], buyerOnly: true },
  { id: 'damaged', label: 'Item arrived damaged', description: 'The item was damaged during shipping or arrived broken.', requiresStatus: ['delivered'], buyerOnly: true },
  { id: 'parcel_issue', label: 'Parcel issue', description: 'The parcel was damaged, opened, or tampered with.', requiresStatus: PARCEL_CLAIM_STATUSES, buyerOnly: true },
  { id: 'missing_contents', label: 'Missing contents', description: 'Parts or items are missing from the parcel.', requiresStatus: ['delivered'], buyerOnly: true },
  { id: 'carrier_not_scanned', label: 'Carrier has not scanned parcel', description: 'The seller marked the parcel as sent, but tracking has not updated.', requiresStatus: PARCEL_IN_TRANSIT_STATUSES, buyerOnly: true, contextualOnly: true },
  { id: 'delivery_delayed', label: 'Delivery is delayed', description: 'Tracking has not updated for this delivery.', requiresStatus: PARCEL_IN_TRANSIT_STATUSES, buyerOnly: true, contextualOnly: true },
  { id: 'parcel_not_found', label: 'Parcel not found', description: 'The order says delivered, but the parcel is missing.', requiresStatus: ['delivered'], buyerOnly: true, contextualOnly: true },
  { id: 'item_problem', label: 'Problem with the item', description: 'Something is wrong with the item that arrived.', requiresStatus: ['delivered'], buyerOnly: true, contextualOnly: true },
  { id: 'wrong_item', label: 'Wrong item sent', description: 'I received a different item than what I ordered.', requiresStatus: ['delivered'], buyerOnly: true },
  { id: 'return', label: 'Request a return', description: 'I want to return the item for a refund.', requiresStatus: ['delivered', 'completed'], buyerOnly: true },
  { id: 'payment_issue', label: 'Payment issue', description: 'There was a problem with payment or billing.', requiresStatus: ['created', 'paid'] },
  { id: 'other', label: 'Other issue', description: 'Something else is wrong with my order.', requiresStatus: null },
] as const satisfies readonly SupportTopicRule[];

/** Stable category codes passed from order detail and stored on support tickets. */
export type SupportTopicId = typeof SUPPORT_TOPIC_RULES[number]['id'];

export function filterSupportTopics<T extends SupportTopicRule>(
  topics: readonly T[],
  input: {
    /** Normalised order status (already lowercased/space-normalised). */
    orderStatus: string;
    /** True when the viewer is the order's buyer. False until the order loads. */
    viewerIsBuyer: boolean;
    /** True once the order payload has loaded — before that we cannot prove role. */
    orderLoaded: boolean;
    deliveredAt: string | null;
    /** Explicit issue chosen from an order-state prompt may expose its rule. */
    contextualTopicId?: string;
  },
): T[] {
  return topics.filter((topic) => {
    if (topic.contextualOnly && topic.id !== input.contextualTopicId) {
      return false;
    }
    // Until the order loads we cannot prove the viewer is the buyer —
    // withhold buyer-only topics rather than flash them to a seller.
    if (topic.buyerOnly && (!input.orderLoaded || !input.viewerIsBuyer)) {
      return false;
    }
    if (topic.requiresStatus !== null && !topic.requiresStatus.includes(input.orderStatus)) {
      return false;
    }
    // The return window (14 days from delivery) is enforced server-side too;
    // gating here just keeps an ineligible topic out of the picker.
    if (topic.id === 'return' && !isWithinReturnWindow(input.deliveredAt)) {
      return false;
    }
    return true;
  });
}
