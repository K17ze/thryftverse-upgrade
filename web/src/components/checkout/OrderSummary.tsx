'use client';

/**
 * OrderSummary — checkout's right rail, read as a box manifest: one numbered
 * seller group per parcel (orders remain per listing), each group with
 * its own postage and bundle lines, then the checkout-wide fee ledger and
 * total. Flat hairline grammar; the Pay CTA lives on the page, not here.
 *
 * Postage honesty: fixture and live modes both create one order per item.
 * Opted-in sellers bill the highest buyer-paid quote once; without opt-in,
 * each buyer-paid item bills its own quote. Seller-covered items remain
 * free in either mode. The carrier name renders when the whole
 * parcel agrees on one shippingMethod; per-item ETA/dispatch truth
 * lives on the PDP delivery block and the order's trust cluster under
 * the payment row, not here.
 */

import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { BUNDLE_RULE_LABEL, sellerGroups, type SellerGroup } from '@/lib/data/fixtures';
import { type CheckoutTotals } from '@/lib/commerce/postage';
import type { CheckoutDeliveryQuote } from '@/lib/data/fixtures-checkout';
import {
  liveBundleLedgerLabel,
  type LiveBundleSellerLine,
} from '@/lib/commerce/bundlePricing';
import {
  COMBINED_POSTAGE_LABEL,
  SELLER_COVERED_POSTAGE_LABEL,
  parcelPostageCharged,
  parcelQuote,
  parcelSellerCovered,
  postagePendingFor,
  type DeliverySelection,
} from '@/components/checkout/checkoutViewModel';
import { useDisplayCurrency } from '@/lib/currency';
import { getCategoryFocalPoint, getListingCoverUri } from '@/lib/utils/media';
import { computeIncludedVat } from '@/lib/commerce/vatDisclosure';

/** The parcel's carrier only when every item in it names the same
 *  shippingMethod — a mixed or silent group has no honest carrier line. */
function sharedCarrier(group: SellerGroup): string | null {
  const first = group.items[0]?.shippingMethod;
  return first && group.items.every((i) => i.shippingMethod === first) ? first : null;
}

function SummaryLineItem({ item }: { item: Listing }) {
  // Display-currency pref — the item price converts post-hydration; GBP
  // until a real rate exists (the charge itself stays GBP).
  const { formatPrice } = useDisplayCurrency();
  return (
    <li className="flex items-center gap-3">
      <Link
        href={`/item/${item.id}`}
        className="pressable w-12 shrink-0 overflow-hidden rounded-md"
        aria-label={item.title}
      >
        <AppImage
          src={getListingCoverUri(item.images)}
          alt={item.title}
          focalPoint={getCategoryFocalPoint(item.category)}
          sizes="48px"
          className="aspect-product w-full"
        />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="clamp-1 text-body text-text-primary">{item.title}</p>
        <p className="clamp-1 text-caption text-text-secondary">
          {[item.brand, item.size ? `Size ${item.size}` : null, item.condition]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {/* Seller-covered listings never pass their delivery quote to the
            buyer, in live or fixture checkout. */}
        {item.shippingPayer === 'seller' ? (
          <p className="clamp-1 text-caption font-medium text-success-text">
            {SELLER_COVERED_POSTAGE_LABEL}
          </p>
        ) : null}
      </div>
      <span className="tnum shrink-0 text-body font-semibold text-text-primary">
        {formatPrice(item.price)}
      </span>
    </li>
  );
}

/** One seller's parcel — the box manifest: items plus that parcel's own
 *  postage and bundle lines, so combined shipping reads where it happens. */
function SellerParcel({
  group,
  postageLabel,
  serviceLabel,
  index,
  count,
  bundleCharged = true,
  liveBundleLine = null,
  postagePerItem = null,
  postageCombined = false,
}: {
  group: SellerGroup;
  /** The parcel's own postage — the per-seller charge (fixture) or the
   *  Σ-per-item charge (live), or "Free" when the seller covers it. */
  postageLabel: string;
  /** Live only — the parcel's postage is the group's max single-item
   *  quote (the seller opted into combined postage) — the line names
   *  it exactly. */
  postageCombined?: boolean;
  /** Live only — appended to the postage label so the per-item charge
   *  reads as billed: "· 2 × £3.49" when rates agree, "· 2 items" when
   *  they differ. */
  postagePerItem?: string | null;
  /** The chosen delivery service (carrier + service name) — wins over the
   *  listings' static shippingMethod when the buyer picked a quote. */
  serviceLabel?: string | null;
  /** 1-based parcel position — the manifest reads "Parcel 1 of 2". */
  index: number;
  count: number;
  /** Fixture-only: when false (live mode) the BUNDLE_RULE line is omitted —
   *  live savings render from liveBundleLine instead. */
  bundleCharged?: boolean;
  /** Live mode only — this seller's server-priced discount (the pct the
   *  order write applies), or null when the group earns no saving. */
  liveBundleLine?: LiveBundleSellerLine | null;
}) {
  // Display-currency pref — the parcel's bundle-saving lines convert
  // post-hydration; GBP until a real rate exists.
  const { formatPrice } = useDisplayCurrency();
  const username = group.seller?.username ?? null;
  const carrier = serviceLabel ?? sharedCarrier(group);
  const combined = postageCombined;

  return (
    <section aria-label={username ? `Parcel from @${username}` : 'Parcel'}>
      <h3 className="flex items-center gap-1.5 text-caption font-semibold text-text-primary">
        <Icon name="box" size={14} className="shrink-0 text-text-muted" />
        {count > 1 ? (
          <span className="tnum">Parcel {index} of {count}</span>
        ) : (
          <span>Parcel</span>
        )}
        <span className="tnum font-normal text-text-muted">
          · {username ? `@${username}` : 'Seller'} · {group.items.length}{' '}
          {group.items.length === 1 ? 'item' : 'items'}
          {combined ? ' · combined postage rate' : ''}
        </span>
      </h3>
      <ul className="mt-2.5 flex flex-col gap-3">
        {group.items.map((item) => (
          <SummaryLineItem key={item.id} item={item} />
        ))}
      </ul>
      <dl className="mt-2.5 flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3 text-caption">
          <dt className="text-text-secondary">
            {/* Names the opt-in price rule without implying one combined
                order or a merged shipping label. */}
            {postageCombined ? COMBINED_POSTAGE_LABEL : 'Postage'}
            {carrier ? ` · ${carrier}` : ''}
            {postagePerItem ? ` · ${postagePerItem}` : ''}
          </dt>
          <dd className="tnum text-text-primary">{postageLabel}</dd>
        </div>
        {bundleCharged && group.qualifies ? (
          <div className="flex items-baseline justify-between gap-3 text-caption">
            <dt className="flex items-center gap-1 text-text-secondary">
              <Icon name="pricetag" size={14} className="text-success-text" />
              Bundle discount ({BUNDLE_RULE_LABEL})
            </dt>
            <dd className="tnum shrink-0 font-semibold text-success-text">
              −{formatPrice(group.discount)}
            </dd>
          </div>
        ) : null}
        {/* Live: the server-priced saving — only ever a figure the order
            write will actually charge. */}
        {liveBundleLine ? (
          <div className="flex items-baseline justify-between gap-3 text-caption">
            <dt className="flex items-center gap-1 text-text-secondary">
              <Icon name="pricetag" size={14} className="text-success-text" />
              Bundle saving ({liveBundleLine.pct}% off)
            </dt>
            <dd className="tnum shrink-0 font-semibold text-success-text">
              −{formatPrice(liveBundleLine.savingGbp)}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

export function OrderSummary({
  items,
  totals,
  bundleDiscount = 0,
  couponDiscount = 0,
  couponCode = null,
  bundleBySeller = null,
  delivery = {},
  verificationLabel,
  bundleCharged = true,
  liveQuotes,
  liveDelivery = false,
  combinedPostage,
}: {
  items: Listing[];
  totals: CheckoutTotals;
  /** Total per-seller bundle deduction — fixture BUNDLE_RULE or the live
   *  server-priced saving; itemized before the total. */
  bundleDiscount?: number;
  /** Live seller-coupon deduction (redeem's own answer, frozen at apply) —
   *  itemized before the total and subtracted from it, so the summary, the
   *  breakdown and the commit CTA all state the SAME figure. */
  couponDiscount?: number;
  /** The applied coupon's code, named on the money line exactly as the
   *  breakdown sheet names it ("Coupon · CODE"). */
  couponCode?: string | null;
  /** Live mode — sellerId → the server-priced bundle line for that
   *  parcel (each carries the seller's own pct). Fixture passes null. */
  bundleBySeller?: ReadonlyMap<string, LiveBundleSellerLine> | null;
  /** Chosen delivery quote per parcel (sellerId → quote) — prices the
   *  postage lines with the buyer's pick, not the flat default. */
  delivery?: DeliverySelection;
  /** When set, an "Item verification" ledger line renders with this value
   *  ("Free" — the backend exposes no verification price). */
  verificationLabel?: string;
  /** Fixture-only switch — gates the BUNDLE_RULE parcel chrome. Live
   *  savings render from bundleBySeller regardless. */
  bundleCharged?: boolean;
  /** Live mode — per-item quote map (listingId → quotes). */
  liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
  /** Live mode — unresolved parcels have no selection entry; totals wait
   *  for real quotes rather than carrying a fabricated flat fee. */
  liveDelivery?: boolean;
  /** SellerId → combined-postage opt-in. Live uses the server map;
   *  fixture mode falls back to an explicit seller preference. */
  combinedPostage?: ReadonlyMap<string, boolean>;
}) {
  // Display-currency pref — itemised lines + postage + ledger + total all
  // convert post-hydration; GBP until a real rate exists. The commit CTA
  // on CheckoutAside stays GBP — that's the charge-truth surface.
  const { formatPrice } = useDisplayCurrency();
  const groups = sellerGroups(items);
  const hasCombinedRate = groups.some((group) =>
    parcelPostageCharged(group, delivery, {
      liveQuotes: liveDelivery ? liveQuotes : undefined,
      combinedPostage,
    })?.combinedApplied,
  );
  const postagePending =
    liveDelivery && postagePendingFor(items, delivery, liveQuotes, combinedPostage);
  const payableTotal =
    Math.round(
      (totals.total - bundleDiscount - (couponDiscount > 0 ? couponDiscount : 0)) * 100,
    ) / 100;
  // VAT-included disclosure — the same integer-pence decomposition the
  // backend freezes into the quote snapshot and mobile states on its
  // order summary. Display-only: it decomposes tax already inside the
  // payable gross, never a charge of its own. '—' while live postage is
  // unresolved, matching the Total row — the gross isn't final yet.
  const vatIncludedGbp = computeIncludedVat(payableTotal).taxIncludedGbp;
  // Live ledger label — one qualifying seller names its pct; several
  // sellers (each with their own pct) read flat "Bundle saving".
  const liveBundleLabel =
    liveDelivery && bundleBySeller ? liveBundleLedgerLabel(bundleBySeller) : null;

  return (
    <div>
      {/* "Review order", not "Order confirmed" — this is pre-submit; the
          summary must never read as a receipt (Baymard review-step rule). */}
      <h2 className="text-section-title font-semibold text-text-primary">Review order</h2>

      <div className="mt-3 flex flex-col gap-5 border-b border-border-subtle pb-4">
        {groups.map((group, i) => {
          const quote = parcelQuote(group, delivery, {
            allowDefault: !liveDelivery,
          });
          // Live: seller-covered groups still resolve a quote (the label
          // is still bound at order-write) — the selection entry carries
          // the carrier when parcelQuote bows out.
          const shownQuote =
            quote ?? (liveDelivery ? (delivery[group.sellerId] ?? null) : null);
          // The seller group's actual postage: each item pays its own
          // quote unless this seller opted into the max-quote combined rate.
          const charge = parcelPostageCharged(group, delivery, {
            liveQuotes: liveDelivery ? liveQuotes : undefined,
            combinedPostage,
          });
          return (
            <SellerParcel
              key={group.sellerId}
              group={group}
              postageLabel={
                parcelSellerCovered(group)
                  ? SELLER_COVERED_POSTAGE_LABEL
                    : charge
                      ? liveDelivery || quote?.live
                        ? formatPrice(charge.totalGbp)
                        : `Est. ${formatPrice(charge.totalGbp)}`
                      : 'Calculating…'
              }
              postageCombined={charge?.combinedApplied === true}
              postagePerItem={
                charge && !charge.combinedApplied && charge.itemCount > 1
                  ? charge.eachGbp != null
                    ? `${charge.itemCount} × ${formatPrice(charge.eachGbp)}`
                    : `${charge.itemCount} items`
                  : null
              }
              serviceLabel={
                shownQuote ? `${shownQuote.carrierId} ${shownQuote.serviceName}` : null
              }
              index={i + 1}
              count={groups.length}
              bundleCharged={bundleCharged}
              liveBundleLine={liveDelivery ? (bundleBySeller?.get(group.sellerId) ?? null) : null}
            />
          );
        })}
      </div>

      <dl className="mt-4 flex flex-col gap-2.5">
        <div className="flex justify-between text-body text-text-secondary">
          <dt>Items ({items.length})</dt>
          <dd className="tnum text-text-primary">{formatPrice(totals.items)}</dd>
        </div>
        <div className="flex justify-between text-body text-text-secondary">
          <dt>
            {hasCombinedRate
              ? 'Postage · combined rate'
              : `Postage${items.length > 1 ? ` · ${items.length} item orders` : ''}`}
          </dt>
          <dd className={postagePending ? 'text-text-muted' : 'tnum text-text-primary'}>
            {postagePending ? 'Calculating…' : formatPrice(totals.shippingFee)}
          </dd>
        </div>
        {/* eBay order-summary taxonomy (mobile CheckoutFooter /
            CheckoutBreakdownSheet parity): VAT is a first-class row
            directly after shipping and before fees/discounts/total — a
            disclosure of VAT already inside the prices, never a charge. */}
        <div className="flex justify-between text-body text-text-secondary">
          <dt>VAT included</dt>
          <dd className={postagePending ? 'text-text-muted' : 'tnum text-text-primary'}>
            {postagePending ? '—' : formatPrice(vatIncludedGbp)}
          </dd>
        </div>
        <div className="flex justify-between text-body text-text-secondary">
          <dt>Buyer Protection fee</dt>
          <dd className="tnum text-text-primary">{formatPrice(totals.protectionFee)}</dd>
        </div>
        {verificationLabel ? (
          <div className="flex justify-between text-body text-text-secondary">
            <dt>Item verification</dt>
            <dd className="text-text-primary">{verificationLabel}</dd>
          </div>
        ) : null}
        {/* The discount line renders whenever a real saving exists —
            fixture rule in preview, server-priced pct in live. */}
        {bundleDiscount > 0 ? (
          <div className="flex justify-between text-body text-text-secondary">
            <dt className="flex items-center gap-1.5">
              <Icon name="pricetag" size={16} className="text-success-text" />
              {liveBundleLabel ?? `Bundle discount (${BUNDLE_RULE_LABEL})`}
            </dt>
            <dd className="tnum font-semibold text-success-text">−{formatPrice(bundleDiscount)}</dd>
          </div>
        ) : null}
        {/* Coupon money line (migrations 428/429) — redeem's own deduction,
            named exactly as the breakdown sheet names it, printed so the
            summary's lines sum to the summary's total. */}
        {couponDiscount > 0 ? (
          <div className="flex justify-between text-body text-text-secondary">
            <dt className="flex items-center gap-1.5">
              <Icon name="pricetag" size={16} className="text-success-text" />
              {couponCode ? `Coupon · ${couponCode}` : 'Coupon'}
            </dt>
            <dd className="tnum font-semibold text-success-text">−{formatPrice(couponDiscount)}</dd>
          </div>
        ) : null}
        {/* The ONE dominant figure on the surface (native
            CheckoutFooter.authoritativeTotal grammar): the total wears
            the priceHero rung and nothing else above the commit does —
            the item and fee rows stay quiet and tabular. A reprice or a
            delivery pick is announced politely, never silently. */}
        <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3">
          <dt className="text-body font-semibold text-text-primary">Total</dt>
          <dd
            aria-live="polite"
            className="tnum text-price-hero text-text-primary"
          >
            {postagePending ? '—' : formatPrice(payableTotal)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
