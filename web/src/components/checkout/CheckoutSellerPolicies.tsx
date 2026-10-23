'use client';

/**
 * CheckoutSellerPolicies — web port of the native
 * components/checkout/CheckoutSellerPolicies: renders the immutable
 * SellerPolicySnapshot the selected artifact (shipping quote or bound
 * order) captured, as the shared SellerPolicyDisclosure block plus the
 * provenance caption naming which artifact the wording was saved with.
 * Renders nothing when there's no snapshot or no authored policy text —
 * the snapshot is review evidence, never a reconstructed read of the
 * seller's current storefront.
 */

import type { SellerPolicySnapshot } from '@/lib/api/services/storefront';
import { SellerPolicyDisclosure } from '@/components/pdp/SellerPolicyDisclosure';

export interface CheckoutSellerPoliciesProps {
  snapshot?: SellerPolicySnapshot | null;
  /** true while the quote is the bound artifact ("saved with this
   *  quote", collapsed preview); false on the settled order ("saved
   *  with this order", starts expanded — it is the receipt). */
  reviewing?: boolean;
}

/** Whether the snapshot carries at least one authored policy entry —
 *  the component's own null-render guard, exported so a caller wrapping
 *  it in a bordered section can self-omit the same way. */
export function sellerPolicySnapshotHasText(
  snapshot: SellerPolicySnapshot | null | undefined,
): boolean {
  const policies = snapshot?.policies;
  return (
    !!policies &&
    [policies.shipping, policies.returns, policies.additional].some(
      (value) => typeof value === 'string' && value.trim().length > 0,
    )
  );
}

export function CheckoutSellerPolicies({
  snapshot,
  reviewing = true,
}: CheckoutSellerPoliciesProps) {
  if (!sellerPolicySnapshotHasText(snapshot) || !snapshot) return null;

  return (
    <div className="py-2">
      <SellerPolicyDisclosure policies={snapshot.policies} initiallyExpanded={!reviewing} />
      <p className="mt-1 pl-8 text-meta text-text-muted">
        {reviewing
          ? 'Shop policies saved with this quote'
          : 'Shop policies saved with this order'}
      </p>
    </div>
  );
}
