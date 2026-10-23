'use client';

/**
 * OrderSummary — checkout's right rail, read as a box manifest: one numbered
 * parcel per seller (items from one seller post together), each parcel with
 * its own postage and bundle lines, then the checkout-wide fee ledger and
 * total. Flat hairline grammar; the Pay CTA lives on the page, not here.
 *
 * Postage honesty: the fixture postage model is one flat charge per
 * seller parcel (lib/commerce/postage) — each parcel in the manifest
 * shows its own real postage, free only when every item in it is
 * seller-covered. Live mode is billed per ITEM (one order per listing,
 * each binding its own shipping quote), so a parcel's postage line is
 * the Σ over its items — "2 × £3.49" when the rates agree — never one
 * figure per parcel (W27-D). The carrier name renders when the whole
 * parcel agrees on one shippingMethod; per-item ETA/dispatch truth
 * lives on the PDP delivery block and the dispatch line beside the Pay
 * button, not here.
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

/** The parcel's carrier only when every item in it names the same
 *  shippingMethod — a mixed or silent group has no honest carrier line. */
function sharedCarrier(group: SellerGroup): string | null {
  const first = group.items[0]?.shippingMethod;
  return first && group.items.every((i) => i.shippingMethod === first) ? first : null;
}

function SummaryLineItem({ item, live }: { item: Listing; live?: boolean }) {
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
        {/* W30-A: the server bills this line £0 postage — the exact product
            label, live mode only (the fixture parcel model has no per-item
            postage to explain). */}
        {live && item.shippingPayer === 'seller' ? (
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
  liveDelivery = false,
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
  /** Live mode — postage is billed per item, so "combined"/"post
   *  together" copy (which implies one merged charge) never renders. */
  liveDelivery?: boolean;
}) {
  // Display-currency pref — the parcel's bundle-saving lines convert
  // post-hydration; GBP until a real rate exists.
  const { formatPrice } = useDisplayCurrency();
  const username = group.seller?.username ?? null;
  const carrier = serviceLabel ?? sharedCarrier(group);
  // "Combined" language is fixture-only — live orders bill per item.
  const combined = !liveDelivery && group.items.length > 1;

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
          {combined ? ' · post together' : ''}
        </span>
      </h3>
      <ul className="mt-2.5 flex flex-col gap-3">
        {group.items.map((item) => (
          <SummaryLineItem key={item.id} item={item} live={liveDelivery} />
        ))}
      </ul>
      <dl className="mt-2.5 flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3 text-caption">
          <dt className="text-text-secondary">
            {/* W30-A: "Combined postage" names the server-confirmed group
                rate — only ever when the seller's opt-in priced it. */}
            {postageCombined ? COMBINED_POSTAGE_LABEL : 'Postage'}
            {combined ? ' — combined' : ''}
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
  /** Live mode — the per-item quote map (listingId → quotes). Live
   *  postage is billed per item, so each parcel's postage line is the
   *  Σ over its items and unresolved items render "Calculating…"
   *  rather than a fabricated per-parcel figure (W27-D). */
  liveQuotes?: Record<string, CheckoutDeliveryQuote[]>;
  /** Live mode — unresolved parcels have no selection entry; their
   *  postage renders "Calculating…" and the total reads "—" rather
   *  than carrying a fabricated flat-fee figure. */
  liveDelivery?: boolean;
  /** Live mode — sellerId → the seller's server-published
   *  combined-postage opt-in; the "Combined postage" label renders only
   *  when this map confirms the group rate applies. */
  combinedPostage?: ReadonlyMap<string, boolean>;
}) {
  // Display-currency pref — itemised lines + postage + ledger + total all
  // convert post-hydration; GBP until a real rate exists. The commit CTA
  // on CheckoutAside stays GBP — that's the charge-truth surface.
  const { formatPrice } = useDisplayCurrency();
  const groups = sellerGroups(items);
  const postagePending =
    liveDelivery && postagePendingFor(items, delivery, liveQuotes, combinedPostage);
  const payableTotal =
    Math.round((totals.total - bundleDiscount) * 100) / 100;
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
          // Live: what the parcel's orders will actually bill — seller-
          // covered items £0, buyer-paid items their own quote, or the
          // group's max quote when the seller opted into combined postage
          // (null while any buyer-paid item's quote is unresolved).
          const charge = liveDelivery
            ? parcelPostageCharged(group, delivery, { liveQuotes, combinedPostage })
            : null;
          return (
            <SellerParcel
              key={group.sellerId}
              group={group}
              postageLabel={
                parcelSellerCovered(group)
                  ? SELLER_COVERED_POSTAGE_LABEL
                  : liveDelivery
                    ? charge
                      ? formatPrice(charge.totalGbp)
                      : 'Calculating…'
                    : quote
                      ? quote.live
                        ? formatPrice(quote.priceFromGbp)
                        : `Est. ${formatPrice(quote.priceFromGbp)}`
                      : 'Calculating…'
              }
              postageCombined={liveDelivery && charge?.combinedApplied === true}
              postagePerItem={
                liveDelivery && charge && !charge.combinedApplied && charge.itemCount > 1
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
              liveDelivery={liveDelivery}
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
            {liveDelivery
              ? // Live bills postage per item — the label names items,
                // not parcels, so a multi-item seller group never reads
                // as one merged charge.
                `Postage${items.length > 1 ? ` · ${items.length} items` : ''}`
              : `Postage${totals.parcels > 1 ? ` · ${totals.parcels} parcels` : ''}`}
          </dt>
          <dd className={postagePending ? 'text-text-muted' : 'tnum text-text-primary'}>
            {postagePending ? 'Calculating…' : formatPrice(totals.shippingFee)}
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
        <div className="mt-1 flex justify-between border-t border-border-subtle pt-3">
          <dt className="text-body font-semibold text-text-primary">Total</dt>
          <dd className="tnum text-price-list font-bold text-text-primary">
            {postagePending ? '—' : formatPrice(payableTotal)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
