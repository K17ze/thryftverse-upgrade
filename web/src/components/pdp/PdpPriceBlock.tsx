'use client';

/**
 * PdpPriceBlock — brand line, title, price hero with discount text, the
 * all-in price total decomposed the Vinted way (item + Buyer Protection
 * fee = total, all contract numbers — the fee is the server-declared
 * priceWithProtection minus the row price, never a client-guessed rate),
 * structured facts grid (Condition, Size, Category), and size guide
 * modal trigger.
 *
 * The Condition fact is a disclosure, not just a value (eBay VI grammar):
 * its affordance expands the canonical grade definition plus the
 * seller's own condition notes where the listing declares them — the
 * terms are decided before the CTA, not discovered below the fold.
 */

import { useState } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import { CONDITION_META } from './PdpAbout';

interface PdpPriceBlockProps {
  listing: Listing;
  isSold: boolean;
  hasSizeGuide: boolean;
  onOpenSizeGuide: () => void;
}

export function PdpPriceBlock({
  listing,
  isSold,
  hasSizeGuide,
  onOpenSizeGuide,
}: PdpPriceBlockProps) {
  const hasPriceDrop =
    typeof listing.originalPrice === 'number' && listing.originalPrice > listing.price;
  const discountPercent = hasPriceDrop
    ? Math.round(((listing.originalPrice! - listing.price) / listing.originalPrice!) * 100)
    : 0;

  // Condition disclosure — the canonical grade definition (one shared
  // vocabulary with PdpAbout) plus the seller's own condition notes
  // where the contract declares them (attributes; the same keys the
  // evidence ledger resolves).
  const conditionMeta = CONDITION_META[listing.condition];
  const record = listing as unknown as Record<string, unknown>;
  const sellerNotes = (() => {
    for (const key of ['conditionNotes', 'condition_notes', 'flaws']) {
      const v = record[key] ?? listing.attributes?.[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
  })();
  const [conditionOpen, setConditionOpen] = useState(false);
  const canDisclose = Boolean(conditionMeta) || Boolean(sellerNotes);

  const facts = [
    { label: 'Condition', value: listing.condition },
    { label: 'Size', value: listing.size ?? 'One size' },
    { label: 'Category', value: listing.subcategory ?? listing.category },
  ];

  return (
    <div>
      {/* Identity seam */}
      {listing.promoted ? (
        <span className="text-meta text-text-muted">{listing.disclosure ?? 'Sponsored'}</span>
      ) : null}
      {listing.brand ? (
        <span className="text-body-emphasis font-semibold text-text-secondary">
          {listing.brand}
        </span>
      ) : null}
      <h1 className="mt-0.5 text-item-title font-semibold text-text-primary sm:text-screen-title">
        {listing.title}
      </h1>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="tnum text-price-hero font-bold text-text-primary">
          {formatPrice(listing.price)}
        </span>
        {hasPriceDrop ? (
          <>
            <s className="tnum text-body-large text-text-muted line-through">
              <span className="sr-only">Was </span>
              {formatPrice(listing.originalPrice)}
            </s>
            <span className="text-body font-semibold text-commerce-trust">
              {discountPercent}% off
            </span>
          </>
        ) : null}
      </div>

      {typeof listing.priceWithProtection === 'number' && !isSold ? (
        (() => {
          // Vinted's all-in pattern: price + protection fee = total. The
          // fee is only ever the declared total minus the row price —
          // a zero/negative delta renders the un-decomposed total line.
          const protectionFee =
            Math.round((listing.priceWithProtection! - listing.price) * 100) / 100;
          return (
            <p className="mt-1.5 flex items-center gap-1.5 text-body text-text-secondary">
              <Icon name="shieldCheck" size={16} className="shrink-0 text-commerce-trust" />
              {protectionFee > 0 ? (
                <span>
                  <span className="tnum">
                    {formatPrice(listing.price)} + {formatPrice(protectionFee)}
                  </span>{' '}
                  Buyer Protection ={' '}
                  <span className="tnum font-semibold text-text-primary">
                    {formatPrice(listing.priceWithProtection)}
                  </span>
                </span>
              ) : (
                <span>
                  <span className="tnum font-semibold text-text-primary">
                    {formatPrice(listing.priceWithProtection)}
                  </span>{' '}
                  incl. Buyer Protection
                </span>
              )}
            </p>
          );
        })()
      ) : null}

      {listing.authenticity?.status === 'verified' ? (
        <p className="mt-1 flex items-center gap-1.5 text-body font-medium text-commerce-trust">
          <Icon name="verified" size={16} className="shrink-0 text-commerce-trust" />
          {/* The strong "Authenticity Guaranteed" claim needs the wire's
              explicit label — an unlabeled verified row just says so. */}
          <span>{listing.authenticity.label ?? 'Verified'}</span>
        </p>
      ) : null}

      {/* Facts grid — the condition cell carries the disclosure
          affordance: definition + seller notes expand in place inside
          the same ledger block. */}
      <dl className="mt-5 grid grid-cols-3 gap-3 border-y border-border-subtle py-4">
        {facts.map((f) => (
          <div key={f.label}>
            <dt className="text-meta text-text-muted">{f.label}</dt>
            <dd
              className={`mt-0.5 text-body font-medium capitalize text-text-primary ${
                f.label === 'Condition' && canDisclose ? '' : 'clamp-1'
              }`}
            >
              {f.label === 'Condition' && canDisclose ? (
                <button
                  type="button"
                  aria-expanded={conditionOpen}
                  onClick={() => setConditionOpen((v) => !v)}
                  className="pressable -ml-1 inline-flex items-center gap-1 rounded-md px-1 text-left font-medium text-text-primary hover:text-text-secondary"
                >
                  <span className="capitalize">{f.value}</span>
                  <Icon
                    name={conditionOpen ? 'chevronUp' : 'info'}
                    size={14}
                    className="shrink-0 text-text-muted"
                  />
                </button>
              ) : (
                f.value
              )}
            </dd>
          </div>
        ))}
        {conditionOpen && canDisclose ? (
          <div className="col-span-3 border-t border-border-subtle pt-3">
            {conditionMeta ? (
              <p className="text-caption leading-relaxed text-text-secondary">
                {conditionMeta.definition}
              </p>
            ) : null}
            {sellerNotes ? (
              <p className="mt-1 text-caption leading-relaxed text-text-secondary">
                <span className="font-medium text-text-primary">
                  Seller notes ·{' '}
                </span>
                {sellerNotes}
              </p>
            ) : null}
          </div>
        ) : null}
      </dl>

      {/* Size guide link */}
      {hasSizeGuide ? (
        <button
          type="button"
          onClick={onOpenSizeGuide}
          className="pressable -ml-2 mt-1 inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1.5 text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          <Icon name="scan" size={14} className="shrink-0" />
          Size guide
        </button>
      ) : null}
    </div>
  );
}
