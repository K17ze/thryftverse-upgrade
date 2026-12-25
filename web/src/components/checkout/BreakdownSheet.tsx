'use client';

/**
 * BreakdownSheet — the itemised ledger, a Sheet port of mobile's
 * CheckoutBreakdownSheet ("Full breakdown"), extended for the web's
 * multi-parcel bag: every line the total is made of — items, postage per
 * parcel, buyer protection, verification, bundle discount — reconciling
 * exactly to the payable total.
 */

import { Sheet } from '@/components/ui/Sheet';
import { Icon } from '@/components/ui/Icon';
import type { Listing } from '@/lib/contracts/domain';
import type { CheckoutTotals } from '@/lib/commerce/postage';
import {
  BUNDLE_RULE_LABEL,
  sellerGroups,
} from '@/lib/data/fixtures';
import {
  COMBINED_POSTAGE_LABEL,
  SELLER_COVERED_POSTAGE_LABEL,
  parcelPostageCharged,
  parcelQuote,
  parcelSellerCovered,
  postagePendingFor,
  type DeliverySelection,
} from '@/components/checkout/checkoutViewModel';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import { useDisplayCurrency } from '@/lib/currency';
import { computeIncludedVat } from '@/lib/commerce/vatDisclosure';

function Line({
  label,
  value,
  strong = false,
  tone,
}: {
  label: React.ReactNode;
  value: string;
  strong?: boolean;
  tone?: 'success' | 'muted';
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt
        className={`text-body ${
          strong ? 'font-semibold text-text-primary' : 'text-text-secondary'
        }`}
      >
        {label}
      </dt>
      <dd
        className={`tnum shrink-0 ${
          strong
            ? 'font-semibold text-text-primary'
            : tone === 'success'
              ? 'font-semibold text-success-text'
              : 'text-text-primary'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function BreakdownSheet({
  open,
  onClose,
  items,
  delivery,
  liveQuotes,
  totals,
  bundleDiscount,
  bundleLabel,
  /** Coupon money line (migrations 428/429) — the server-validated
   *  redemption's deduction. The sheet's contract is that every printed
   *  line sums to the printed total, so the coupon must subtract here too. */
  couponDiscount = 0,
  couponCode = null,
  verificationRequested,
  /** "Free" (requested add-on) or "Included" (threshold-qualified) — the
   *  caller owns the honest wording. */
  verificationLabel,
  liveDelivery = false,
  combinedPostage,
}: {
  open: boolean;
  onClose: () => void;
  items: Listing[];
  delivery: DeliverySelection;
  /** Live mode — the per-item quote map (listingId → quotes). Live
   *  postage is billed per item, so each parcel line is the Σ over its
   *  buyer-paid items — or the group's max quote under combined postage
   *  (W27-D, W30-A). */
  liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
  /** Live mode — sellerId → the server-published combined-postage opt-in
   *  (GET /sellers/:id). "Combined postage" renders only off this map. */
  combinedPostage?: ReadonlyMap<string, boolean>;
  totals: CheckoutTotals;
  bundleDiscount: number;
  /** Override the discount line label — live mode passes the
   *  server-priced "Bundle saving" copy (with the seller's pct when one
   *  seller qualifies); fixture keeps the BUNDLE_RULE default. */
  bundleLabel?: string;
  couponDiscount?: number;
  couponCode?: string | null;
  verificationRequested: boolean;
  verificationLabel?: string;
  /** Live mode — unresolved parcels read "Calculating…" and the total
   *  reads "—" rather than a fabricated flat-fee figure. */
  liveDelivery?: boolean;
}) {
  // Display-currency pref — every ledger line (items, postage, fee,
  // discount, total) converts post-hydration; GBP until a real rate
  // exists. The pay CTA keeps the GBP charge amount.
  const { formatPrice } = useDisplayCurrency();
  const groups = sellerGroups(items);
  const postagePending =
    liveDelivery && postagePendingFor(items, delivery, liveQuotes, combinedPostage);
  const payableTotal = Math.round(
    (totals.total - bundleDiscount - (couponDiscount > 0 ? couponDiscount : 0)) * 100,
  ) / 100;
  // VAT-included disclosure — same integer-pence decomposition the
  // backend freezes into the quote snapshot (mobile vatDisclosure.ts
  // parity). Display-only: tax already inside the payable gross, never
  // a charge. '—' while live postage is unresolved, like the total.
  const vatIncludedGbp = computeIncludedVat(payableTotal).taxIncludedGbp;

  return (
    <Sheet open={open} onClose={onClose} title="Full breakdown" maxWidth={480}>
      <div className="flex flex-col gap-4 px-5 pb-6">
        {/* Items — one line each so the subtotal is auditable. */}
        <dl className="flex flex-col gap-2">
          {items.map((item) => (
            <Line
              key={item.id}
              label={<span className="clamp-1">{item.title}</span>}
              value={formatPrice(item.price)}
            />
          ))}
        </dl>

        <dl className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          {groups.map((group, i) => {
            const quote = parcelQuote(group, delivery, {
              allowDefault: !liveDelivery,
            });
            // Each listing order uses per-item postage unless this seller
            // opted into the max-quote combined rate.
            const charge = parcelPostageCharged(group, delivery, {
              liveQuotes: liveDelivery ? liveQuotes : undefined,
              combinedPostage,
            });
            const covered = parcelSellerCovered(group);
            const seller = group.seller?.username ? `@${group.seller.username}` : 'Seller';
            return (
              <Line
                key={group.sellerId}
                label={
                  <>
                    {/* Combined postage names the opt-in price rule; orders
                        remain one per listing. */}
                    {charge?.combinedApplied ? COMBINED_POSTAGE_LABEL : 'Postage'}
                    {groups.length > 1 ? ` · parcel ${i + 1}` : ''} · {seller}
                    {quote ? ` · ${quote.serviceName}` : ''}
                    {charge && !charge.combinedApplied && charge.itemCount > 1
                      ? charge.eachGbp != null
                        ? ` · ${charge.itemCount} × ${formatPrice(charge.eachGbp)}`
                        : ` · ${charge.itemCount} items`
                      : ''}
                    {!liveDelivery && quote && !quote.live ? ' (Estimated)' : ''}
                  </>
                }
                value={
                  covered
                    ? SELLER_COVERED_POSTAGE_LABEL
                      : charge
                        ? liveDelivery || quote?.live
                          ? formatPrice(charge.totalGbp)
                          : `Est. ${formatPrice(charge.totalGbp)}`
                        : 'Calculating…'
                }
              />
            );
          })}
          {/* VAT sits directly after shipping and before fees/discounts/
              total — the mobile CheckoutBreakdownSheet row order. A
              disclosure of VAT already inside the prices, never a
              charge of its own. */}
          <Line
            label="VAT included"
            value={postagePending ? '—' : formatPrice(vatIncludedGbp)}
          />
          <Line label="Buyer protection fee" value={formatPrice(totals.protectionFee)} />
          {verificationRequested ? (
            <Line label="Item verification" value={verificationLabel ?? 'Free'} />
          ) : null}
          {bundleDiscount > 0 ? (
            <Line
              label={
                <span className="inline-flex items-center gap-1">
                  <Icon name="pricetag" size={14} className="text-success-text" />
                  {bundleLabel ?? `Bundle discount (${BUNDLE_RULE_LABEL})`}
                </span>
              }
              value={`−${formatPrice(bundleDiscount)}`}
              tone="success"
            />
          ) : null}
          {/* Coupon money line (migrations 428/429) — redeem's own deduction,
              printed so the lines sum to the printed total. */}
          {couponDiscount > 0 ? (
            <Line
              label={
                <span className="inline-flex items-center gap-1">
                  <Icon name="pricetag" size={14} className="text-success-text" />
                  {couponCode ? `Coupon · ${couponCode}` : 'Coupon'}
                </span>
              }
              value={`−${formatPrice(couponDiscount)}`}
              tone="success"
            />
          ) : null}
        </dl>

        <p className="flex items-start gap-1.5 text-meta text-success-text">
          <Icon name="check" size={14} className="mt-0.5 shrink-0" filled />
          Includes buyer protection — funds are held until you receive your order
        </p>

        <div className="flex items-baseline justify-between border-t border-border-subtle pt-3">
          <span className="text-price-list font-semibold text-text-primary">Total</span>
          <span className="tnum text-screen-title text-text-primary">
            {postagePending ? '—' : formatPrice(payableTotal)}
          </span>
        </div>

        <p className="flex items-start gap-2 border-t border-border-subtle pt-3 text-body text-text-secondary">
          <Icon name="refresh" size={16} className="mt-0.5 shrink-0 text-text-muted" />
          Returns accepted within 14 days. Refunds are issued to your original
          payment method.
        </p>
      </div>
    </Sheet>
  );
}
