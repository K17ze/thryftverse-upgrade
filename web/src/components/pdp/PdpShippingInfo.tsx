'use client';

/**
 * PdpShippingInfo — delivery estimates, dispatch SLA, returns policy,
 * physical authenticity guarantees, and expandable Buyer Protection accordion.
 */

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { SellerPolicyDisclosure } from './SellerPolicyDisclosure';
import { AUTHENTICATION_THRESHOLD_GBP } from '@/lib/data/fixtures-commerce';
import { DISPATCH_SLA_DAYS } from '@/lib/commerce/dispatch';
import { DATA_MODE } from '@/lib/api/client';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';
import { formatPrice, type DisplayPriceTarget } from '@/lib/utils/format';
import { useDisplayCurrency } from '@/lib/currency';

interface PdpShippingInfoProps {
  listing: Listing;
  sellerLocation?: string | null;
  /** Optional trailing control row merged into this hairline section
   *  (e.g. the price-drop alert switch) so coupled controls read as one
   *  block instead of two stacked competitors. */
  children?: ReactNode;
}

function formatEtaDay(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function deliveryCostLine(listing: Listing, display?: DisplayPriceTarget): string {
  // Seller-declared postage (migration 424) is the stated figure when the
  // seller declared one — the checkout quote stays authoritative either
  // way. A declared 0 is the seller covering postage. The legacy
  // shippingPrice/payer posture below remains the fallback for undeclared
  // rows and fixtures.
  if (typeof listing.shippingCostMinor === 'number' && listing.shippingCostMinor >= 0) {
    return listing.shippingCostMinor === 0
      ? SELLER_COVERED_POSTAGE_LABEL
      : `${formatPrice(listing.shippingCostMinor / 100, 'GBP', display)} postage`;
  }
  // W30-A: the order write honours listings.shipping_payer — a 'seller'
  // line bills the buyer £0, so the covered claim is true in live mode.
  // A bare declared "0 shipping" price is still only a fixture claim.
  if (DATA_MODE === 'live') {
    if (listing.shippingPayer === 'seller') {
      return SELLER_COVERED_POSTAGE_LABEL;
    }
    return typeof listing.shippingPrice === 'number' && listing.shippingPrice > 0
      ? `${formatPrice(listing.shippingPrice, 'GBP', display)} postage`
      : 'Postage calculated at checkout';
  }
  if (listing.shippingPayer === 'seller') {
    return SELLER_COVERED_POSTAGE_LABEL;
  }
  if (typeof listing.shippingPrice === 'number') {
    return listing.shippingPrice > 0
      ? `${formatPrice(listing.shippingPrice, 'GBP', display)} postage`
      : SELLER_COVERED_POSTAGE_LABEL;
  }
  return 'Postage calculated at checkout';
}

function deliveryEtaLine(listing: Listing): string | null {
  const end = listing.estimatedDeliveryEnd ? formatEtaDay(listing.estimatedDeliveryEnd) : null;
  const start = listing.estimatedDeliveryStart
    ? formatEtaDay(listing.estimatedDeliveryStart)
    : null;
  if (!start && !end) return null;
  const _d = new Date();
  const today = Date.UTC(_d.getUTCFullYear(), _d.getUTCMonth(), _d.getUTCDate());
  const endMs = listing.estimatedDeliveryEnd
    ? Date.parse(listing.estimatedDeliveryEnd)
    : Date.parse(listing.estimatedDeliveryStart ?? '');
  if (Number.isFinite(endMs) && endMs < today) return null;
  if (start && end) return start === end ? `Arrives ${start}` : `Arrives ${start} – ${end}`;
  if (end) return `Arrives by ${end}`;
  return `Arrives from ${start}`;
}

function returnsLine(listing: Listing): string {
  const policy = listing.returnPolicy;
  if (!policy) return 'Return policy confirmed at checkout';
  if (policy.summary) return policy.summary;
  if (policy.accepted === true) {
    return policy.windowDays ? `${policy.windowDays}-day returns` : 'Returns accepted';
  }
  if (policy.accepted === false) return 'No returns';
  return 'Return policy confirmed at checkout';
}

export function PdpShippingInfo({ listing, sellerLocation, children }: PdpShippingInfoProps) {
  const [protectionOpen, setProtectionOpen] = useState(false);
  // Display-currency pref — postage line + threshold copy convert
  // post-hydration; GBP until a real rate exists.
  const { formatPrice: formatDisplayPrice, target: displayTarget } =
    useDisplayCurrency();

  return (
    <div className="py-4">
      <h2 className="text-item-title font-semibold text-text-primary">
        Delivery and returns
      </h2>

      {/* Postage + location */}
      <div className="mt-4 flex items-start gap-3">
        <Icon name="box" size={20} className="mt-0.5 shrink-0 text-text-secondary" />
        <div className="min-w-0">
          <p className="text-body font-medium text-text-primary">
            {listing.shippingMethod ?? 'Delivery'}
            {sellerLocation ? ` · from ${sellerLocation}` : ''}
          </p>
          <p className="tnum mt-0.5 text-caption text-text-secondary">
            {deliveryCostLine(listing, displayTarget)}
            {deliveryEtaLine(listing) ? ` · ${deliveryEtaLine(listing)}` : ''}
            {/* Declared in-person collection (mobile parity — the native
                commerce summary joins the same fact with '·'). Fail-closed:
                only a server-validated shipping_options.localPickup states
                it; nothing here is synthesised. */}
            {listing.localPickup ? ' · Seller lists local pickup' : ''}
          </p>
        </div>
      </div>

      {/* Dispatch SLA */}
      <div className="mt-4 flex items-start gap-3">
        <Icon name="clock" size={20} className="mt-0.5 shrink-0 text-text-secondary" />
        <p className="text-body font-medium text-text-primary">
          {typeof listing.dispatchSlaDays === 'number' && listing.dispatchSlaDays > 0 ? (
            <>
              Dispatches within{' '}
              <span className="tnum">{Math.round(listing.dispatchSlaDays)}</span>{' '}
              {Math.round(listing.dispatchSlaDays) === 1 ? 'day' : 'days'}
            </>
          ) : (
            <>
              Typically dispatches in{' '}
              <span className="tnum">{DISPATCH_SLA_DAYS}</span> days
            </>
          )}
        </p>
      </div>

      {/* Returns policy */}
      <div className="mt-4 flex items-start gap-3">
        <Icon name="repeat" size={20} className="mt-0.5 shrink-0 text-text-secondary" />
        <div className="min-w-0">
          <p className="text-body font-medium text-text-primary">{returnsLine(listing)}</p>
          {listing.returnPolicy?.conditions ? (
            <p className="mt-0.5 text-caption text-text-secondary">
              {listing.returnPolicy.conditions}
            </p>
          ) : null}
        </div>
      </div>

      {/* Seller's published shop policies — sits directly after the
          returns row, mirroring the native purchase-details sheet order
          (returns → policies → authenticity). Self-omits when the seller
          authored no policy text. */}
      <SellerPolicyDisclosure policies={listing.sellerPolicies} />

      {/* Physical authentication guarantees */}
      {listing.authenticity?.status === 'verified' ? (
        <div className="mt-4 flex items-start gap-3">
          <Icon name="verified" size={20} className="mt-0.5 shrink-0 text-commerce-trust" />
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">
              {listing.authenticity.label ?? 'Authenticated'}
            </p>
            <p className="mt-0.5 text-caption text-text-secondary">
              This item has passed Thryftverse authentication.
            </p>
          </div>
        </div>
      ) : listing.authenticity?.status === 'in_progress' ? (
        <div className="mt-4 flex items-start gap-3">
          <Icon name="clock" size={20} className="mt-0.5 shrink-0 text-text-secondary" />
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">
              Authentication in progress
            </p>
            <p className="mt-0.5 text-caption text-text-secondary">
              Our verification team is checking this item.
            </p>
          </div>
        </div>
      ) : listing.price >= AUTHENTICATION_THRESHOLD_GBP ? (
        <div className="mt-4 flex items-start gap-3">
          <Icon name="verified" size={20} className="mt-0.5 shrink-0 text-commerce-trust" />
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">
              Physical authentication included
            </p>
            <p className="mt-0.5 text-caption text-text-secondary">
              Orders over{' '}
              <span className="tnum">{formatDisplayPrice(AUTHENTICATION_THRESHOLD_GBP)}</span> are
              checked by our verification team before they reach you.
            </p>
          </div>
        </div>
      ) : null}

      {/* Buyer Protection lockup — the eBay "Money Back Guarantee" beat:
          the named guarantee and its operational promise stay visible
          (never collapsed), the detail still sits behind the row. The
          server's own label/summary wins when the commerce block
          declares them; the platform name and the escrow promise are
          authored copy, not a per-listing claim. */}
      <button
        type="button"
        aria-expanded={protectionOpen}
        onClick={() => setProtectionOpen((v) => !v)}
        className="pressable mt-2 flex min-h-11 w-full items-start gap-3 rounded-md py-1.5 text-left"
      >
        <Icon name="shieldCheck" size={20} className="mt-0.5 shrink-0 text-commerce-trust" />
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium text-text-primary">
            {listing.protectionPolicy?.available === true &&
            listing.protectionPolicy.label
              ? listing.protectionPolicy.label
              : 'Buyer Protection'}
          </span>
          <span className="mt-0.5 block text-caption text-text-secondary">
            {listing.protectionPolicy?.available === true &&
            listing.protectionPolicy.summary
              ? listing.protectionPolicy.summary
              : 'Get the item you ordered or your money back'}
          </span>
        </span>
        <Icon
          name={protectionOpen ? 'chevronUp' : 'chevronDown'}
          size={14}
          className="mt-1.5 ml-auto shrink-0 text-text-muted"
        />
      </button>

      {protectionOpen ? (
        <div className="mt-2 flex flex-col gap-2 rounded-lg bg-surface-alt p-3.5 text-caption text-text-secondary">
          <p>
            Your payment is held in escrow until you receive your order and confirm it matches the listing.
          </p>
          <ul className="flex flex-col gap-1 list-disc pl-4 text-text-muted">
            <li>Full refund if the item does not arrive</li>
            <li>Returns accepted within 14 days if the item isn&apos;t as described</li>
            <li>Dispute resolution team on standby for every transaction</li>
          </ul>
          <Link
            href="/buyer-protection"
            className="pressable mt-1 self-start font-semibold text-brand hover:underline"
          >
            Learn more about Buyer Protection
          </Link>
        </div>
      ) : null}

      {children}
    </div>
  );
}
