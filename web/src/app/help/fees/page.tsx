import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { BUYER_PROTECTION_HOLD_LABEL } from '@/lib/commerce/marketplaceWindows';
import { protectionFeeGbp } from '@/components/sell/model/sellPricing';

export const metadata: Metadata = {
  title: 'Fees',
  description:
    'What buyers pay and what sellers keep on ThryftVerse — the Buyer Protection fee, payouts and optional promoted listings.',
};

/**
 * /help/fees — the fee truth. Sellers keep 100% of the item price: escrow
 * release credits seller_payable with the full subtotal
 * (releaseCommerceOrderEscrowToSeller, backend/api/src/index.ts). The
 * Buyer Protection fee is buyer-side: 5% + £0.70, floor 2%
 * (COMMERCE_PLATFORM_CHARGE_*, index.ts:995-1105) — mirrored client-side by
 * protectionFeeGbp, which computes the example below. No separate
 * payment-processing fee exists anywhere in the checkout path.
 */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-section-title font-semibold text-text-primary">{title}</h2>
      <div className="mt-3 space-y-4 text-body leading-relaxed text-text-secondary">
        {children}
      </div>
    </section>
  );
}

const RELATED = [
  { href: '/help/promotion', label: 'Promoted listings' },
  { href: '/buyer-protection', label: 'Buyer Protection' },
  { href: '/help/ranking', label: 'How ranking works' },
];

const EXAMPLE_ITEM = 20;

export default function FeesHelpPage() {
  const exampleFee = protectionFeeGbp(EXAMPLE_ITEM);
  const exampleTotal = EXAMPLE_ITEM + exampleFee;

  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-20 pt-10 sm:px-6 md:pt-14">
      <h1 className="text-display font-bold tracking-tight text-text-primary">Fees</h1>
      <p className="mt-4 text-body-large leading-relaxed text-text-secondary">
        Selling is free — no commission comes out of your price. Buyers fund
        protection at checkout. That’s the whole model.
      </p>

      <Section title="For sellers — you keep the item price">
        <p>
          List an item for £50 and £50 is what lands in your wallet when the
          order completes. Nothing is deducted from the sale — no commission,
          no listing fee. The tracked postage label is prepaid; shipping is
          paid by the buyer at checkout.
        </p>
      </Section>

      <Section title="For buyers — Buyer Protection">
        <p>
          At checkout you pay a Buyer Protection fee of 5% of the item price
          plus £0.70 — never less than 2% of the item price. It’s part of the
          total shown before you pay, every time. On auction wins, the same fee
          applies to the winning bid.
        </p>
        {/* Example computed by protectionFeeGbp — the same formula the
            checkout charges, not a typed-out number. */}
        <dl className="divide-y divide-border-subtle border-y border-border-subtle">
          <div className="flex items-baseline justify-between gap-4 py-3.5">
            <dt className="text-body text-text-secondary">Item price</dt>
            <dd className="tnum text-body-emphasis font-medium text-text-primary">
              £{EXAMPLE_ITEM.toFixed(2)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-3.5">
            <dt className="text-body text-text-secondary">Buyer Protection fee</dt>
            <dd className="tnum text-body-emphasis font-medium text-text-primary">
              £{exampleFee.toFixed(2)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 py-3.5">
            <dt className="text-body-emphasis font-medium text-text-primary">You pay</dt>
            <dd className="tnum text-item-title font-bold text-text-primary">
              £{exampleTotal.toFixed(2)}
            </dd>
          </div>
        </dl>
        <p>
          It funds the escrow hold, dispute handling and a full refund when an
          item never arrives or isn’t as described. There is no separate
          payment-processing charge — this is the only fee added to a checkout.
        </p>
      </Section>

      <Section title="Optional seller spend">
        <p>
          The only thing a seller can choose to pay is a promoted listing — a
          flat daily fee for labelled Sponsored slots, set and stopped by you.
          It never comes out of a sale.{' '}
          <Link
            href="/help/promotion"
            className="font-medium text-text-primary underline decoration-border underline-offset-4 hover:decoration-text-muted"
          >
            How promotion works
          </Link>
          .
        </p>
      </Section>

      <Section title="Getting paid">
        <p>
          The item price releases to your wallet when the buyer confirms
          receipt — or automatically {BUYER_PROTECTION_HOLD_LABEL} after
          delivery, because an open dispute pauses the release. Withdrawals to
          your bank carry no fee.
        </p>
        <p>
          One hold, not a fee: newer sellers and accounts under extra review
          can see part of early payouts held in reserve for a short period.
          It’s your money — released automatically.
        </p>
      </Section>

      <nav aria-label="Related guides" className="mt-12 border-t border-border-subtle pt-5">
        <h2 className="text-label text-text-muted">Related</h2>
        <div className="mt-1">
          {RELATED.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="pressable flex min-h-11 items-center justify-between gap-4 py-2.5"
            >
              <span className="text-body-emphasis font-medium text-text-primary">{l.label}</span>
              <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
