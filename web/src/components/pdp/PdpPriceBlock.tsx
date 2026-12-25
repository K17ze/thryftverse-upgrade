'use client';

/**
 * PdpPriceBlock — brand line, title, price hero with discount text, the
 * all-in price total decomposed the Vinted way (item + Buyer Protection
 * fee = total, all contract numbers — the fee is the server-declared
 * priceWithProtection minus the row price, never a client-guessed rate),
 * and the Item details module (Condition, Size, Category, size guide
 * trigger).
 *
 * The Condition fact is a disclosure, not just a value (eBay VI grammar):
 * its affordance expands the canonical grade definition plus the
 * seller's own condition notes where the listing declares them — the
 * terms are decided before the CTA, not discovered below the fold.
 *
 * Item details is a titled module, not a hairline band. It used to be a
 * three-cell row bounded by two rules with nothing naming it, with the
 * size-guide control sitting outside it as a fourth row — the row-stack
 * idiom the design-language register calls out (gap register D4), and the
 * one block on this page that the benchmarks all name: eBay's item page
 * has an "Item specifics" module after the buy box, Vinted's has
 * "Details". The column already titles its other module ("Delivery and
 * returns") with the same heading role, so this now reads as two modules
 * in one column rather than a stack of ruled rows. The size guide moved
 * to the Size cell it explains, and the condition expansion took the
 * same in-place panel the Buyer Protection row in this column already
 * uses — the house treatment for an expansion, not a new one.
 */

import { useState } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { Icon } from '@/components/ui/Icon';
import { useDisplayCurrency } from '@/lib/currency';
import { listingIdentity } from '@/lib/utils/listingAlt';
import { categoryLabel } from '@/components/search/categoryDirectoryStore';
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
  // Display-currency pref — converts the price hero / struck original /
  // all-in total post-hydration; source GBP until a real rate exists.
  const { formatPrice } = useDisplayCurrency();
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

  // The category cell names the category the item was filed under. `listing.category` is a
  // taxonomy row id, and this block's own `capitalize` renders `women-shoes` as "Women-shoes" —
  // a buyer reading a slug as a product category. The About section on this same page already
  // resolves the row through `categoryLabel`, so this reads the same name. A row that names
  // nothing is left out rather than given an invented value.
  const categoryValue = categoryLabel(listing.subcategory?.trim() || listing.category).trim() || null;

  const facts = [
    { label: 'Condition', value: listing.condition },
    { label: 'Size', value: listing.size ?? 'One size' },
    ...(categoryValue ? [{ label: 'Category', value: categoryValue }] : []),
  ];

  return (
    <div>
      {/* Identity seam — the placement/state facts above the title, one quiet
          meta grammar. Both are server-stamped and fail-closed: the bump
          marker renders only while an active bump row exists (migration
          423), the disclosure only on a promoted unit. */}
      {listing.isBumped || listing.promoted ? (
        <span className="flex items-center gap-2 text-meta text-text-muted">
          {listing.isBumped ? <span>Bumped</span> : null}
          {listing.promoted ? <span>{listing.disclosure ?? 'Sponsored'}</span> : null}
        </span>
      ) : null}
      <h1 className="mt-0.5 text-screen-title font-semibold text-text-primary">
        {listingIdentity(listing.title, listing.brand ?? null)}
      </h1>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="tnum text-price-hero font-bold text-text-primary">
          {formatPrice(listing.price)}
        </span>
        {hasPriceDrop ? (
          <>
            <s className="tnum text-body text-text-muted line-through">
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
            <p className="mt-1.5 flex items-baseline gap-1.5 text-body text-text-secondary">
              <Icon name="shieldCheck" size={16} className="shrink-0 self-center text-commerce-trust" />
              <span>
                <span className="tnum font-semibold text-text-primary">
                  {formatPrice(listing.priceWithProtection)}
                </span>{' '}
                incl. Buyer Protection
              </span>
              {protectionFee > 0 ? (
                <span className="tnum text-caption text-text-muted">
                  {formatPrice(protectionFee)} protection fee
                </span>
              ) : null}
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

      {/* Item details — a titled module, not a ruled band. The heading and
          the spacing are what make it one thing; the rules came off.
          The condition cell carries the disclosure affordance: definition
          + seller notes expand in place, inside the same module, on the
          panel treatment this column already uses for Buyer Protection. */}
      <section className="mt-5" aria-labelledby="pdp-item-details">
        <h2 id="pdp-item-details" className="text-item-title font-semibold text-text-primary">
          Item details
        </h2>
        <dl className="mt-3 grid grid-cols-3 gap-3">
          {facts.map((f) => {
            const disclose = f.label === 'Condition' && canDisclose;
            /* The guide stays inside the Size cell's <dd>, not as a third
               child of the dl's wrapper div — axe's definition-list rule
               requires those wrappers to hold only a dt/dd pair, and a
               control is description of the term, not a sibling of it. */
            const withGuide = f.label === 'Size' && hasSizeGuide;
            return (
              <div key={f.label}>
                <dt className="text-caption text-text-muted">{f.label}</dt>
                <dd
                  className={`mt-0.5 text-body font-medium capitalize text-text-primary ${
                    disclose || withGuide ? '' : 'clamp-1'
                  }`}
                >
                  {disclose ? (
                    <button
                      type="button"
                      aria-expanded={conditionOpen}
                      onClick={() => setConditionOpen((v) => !v)}
                      className="pressable -ml-2 -my-1.5 inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-left font-medium text-text-primary hover:text-text-secondary"
                    >
                      <span className="capitalize">{f.value}</span>
                      <Icon
                        name={conditionOpen ? 'chevronUp' : 'info'}
                        size={14}
                        className="shrink-0 text-text-muted"
                      />
                    </button>
                  ) : (
                    <span className={withGuide ? 'block' : undefined}>{f.value}</span>
                  )}
                  {/* The guide belongs with the size it describes (Vinted
                     puts it under the size row); it used to sit outside the
                     block as its own row. */}
                  {withGuide ? (
                    <button
                      type="button"
                      onClick={onOpenSizeGuide}
                      className="pressable -ml-2 mt-1 flex min-h-11 items-center gap-1.5 rounded-md px-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
                    >
                      <Icon name="scan" size={14} className="shrink-0" />
                      Size guide
                    </button>
                  ) : null}
                </dd>
              </div>
            );
          })}
          {conditionOpen && canDisclose ? (
            <div className="col-span-3 mt-1 rounded-lg bg-surface-alt p-3.5">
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
      </section>
    </div>
  );
}
