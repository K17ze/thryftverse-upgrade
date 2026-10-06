'use client';

/**
 * PdpSignalRow — the eBay View Item "conversational" placement: a compact
 * fulfilment-trust line directly under the buy/offer CTAs ("Free
 * shipping · 30-day returns"), which eBay's VI research found lifts
 * conversion by derisking the purchase at the exact decision point —
 * Baymard likewise ranks trust evidence beside the CTA above generic
 * safety copy elsewhere on the page.
 *
 * Every row is a real `Listing` contract field, read the same way the
 * delivery block below reads it — free postage (shippingPayer /
 * shippingPrice), the seller's declared returns terms (returnPolicy),
 * and the server-authored protection claim (protectionPolicy). Listings
 * that declare none of them render nothing — the row never fabricates a
 * benefit, and a refusal ('No returns') never dresses up as one: the
 * factual policy already sits in PdpShippingInfo below.
 */

import type { Listing } from '@/lib/contracts/domain';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';

interface PdpSignalRowProps {
  listing: Listing;
}

export function PdpSignalRow({ listing }: PdpSignalRowProps) {
  // Sold pages get no benefits pitch — the only honest urgency left is
  // "it's gone", which the sold state already owns.
  if (listing.isSold === true || listing.status === 'sold') return null;

  // W30-A: shipping_payer IS honoured at order write — a 'seller' line
  // bills £0, so the covered claim is true in live mode. A bare "0
  // shipping" price still isn't a payer flag — fixture only.
  const freePostage =
    listing.shippingPayer === 'seller' ||
    (DATA_MODE !== 'live' &&
      (typeof listing.shippingPrice === 'number' && listing.shippingPrice === 0));

  const policy = listing.returnPolicy;
  const returnsLabel =
    policy?.accepted === true
      ? typeof policy.windowDays === 'number' && policy.windowDays > 0
        ? `${Math.round(policy.windowDays)}-day returns`
        : 'Returns accepted'
      : null;

  // The server's own claim wins; a bare `available` flag still carries
  // the platform name — never an invented scope.
  const protectionLabel =
    listing.protectionPolicy?.available === true
      ? (listing.protectionPolicy.label ?? 'Buyer Protection included')
      : null;

  // The VI research caps the conversational placement at 1–2 signals —
  // postage first (the conversion lever), then the concrete policy; the
  // platform protection claim still sits in PdpShippingInfo below.
  const signals: { icon: AppIconName; label: string }[] = [];
  if (freePostage) signals.push({ icon: 'box', label: SELLER_COVERED_POSTAGE_LABEL });
  if (returnsLabel) signals.push({ icon: 'repeat', label: returnsLabel });
  if (protectionLabel) signals.push({ icon: 'shieldCheck', label: protectionLabel });
  const visible = signals.slice(0, 2);

  if (visible.length === 0) return null;

  return (
    <ul className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-caption text-text-secondary">
      {visible.map((s) => (
        <li key={s.label} className="flex items-center gap-1">
          <Icon name={s.icon} size={14} className="shrink-0 text-commerce-trust" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
