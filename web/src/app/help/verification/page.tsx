import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { RETURN_WINDOW_LABEL } from '@/lib/commerce/marketplaceWindows';

export const metadata: Metadata = {
  title: 'Item verification',
  description:
    'How authentication works on ThryftVerse — the tiered pipeline, what each badge means, and what happens when an item fails.',
};

/**
 * /help/verification — the authentication rulebook. Tiers and thresholds
 * mirror backend/api/src/lib/authenticationPipeline.ts (TIER_THRESHOLDS /
 * determineTier); badge copy mirrors the canonical presentation mapper in
 * src/components/orders/orderAuthenticationPresentation.ts.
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

const TIERS: { range: string; title: string; body: string }[] = [
  {
    range: 'Under £100',
    title: 'AI photo triage',
    body: 'Listing photos are checked for logo consistency, stitching, hardware colour, materials, lettering and serial-number format. A preliminary screen — fast, useful, never a guarantee.',
  },
  {
    range: '£100–£500',
    title: 'Remote expert review',
    body: 'A human expert reviews the evidence on top of the AI pass.',
  },
  {
    range: '£500–£2,000',
    title: 'Physical inspection',
    body: 'The item is physically examined by an expert.',
  },
  {
    range: 'Over £2,000',
    title: 'Laboratory certification',
    body: 'Microscopy, spectroscopy, XRF or material analysis — with a certificate issued for an authentic result.',
  },
];

const RELATED = [
  { href: '/buyer-protection', label: 'Buyer Protection' },
  { href: '/help/fees', label: 'Fees' },
  { href: '/help/ranking', label: 'How ranking works' },
];

export default function VerificationHelpPage() {
  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-20 pt-10 sm:px-6 md:pt-14">
      <h1 className="text-display font-bold tracking-tight text-text-primary">
        Item verification
      </h1>
      <p className="mt-4 text-body-large leading-relaxed text-text-secondary">
        Authentication scales with what’s at stake. Here’s what each level
        involves — and what it doesn’t claim.
      </p>

      {/* Tier ladder — determineTier/TIER_THRESHOLDS in
          backend/api/src/lib/authenticationPipeline.ts:146-187. */}
      <div className="mt-10 divide-y divide-border-subtle border-y border-border-subtle">
        {TIERS.map((tier) => (
          <div key={tier.range} className="flex gap-4 py-5">
            <div className="min-w-0 flex-1">
              <p className="text-body-emphasis font-semibold text-text-primary">{tier.title}</p>
              <p className="mt-1.5 text-body leading-relaxed text-text-secondary">{tier.body}</p>
            </div>
            <p className="tnum shrink-0 text-caption-elevated font-medium text-text-muted">
              {tier.range}
            </p>
          </div>
        ))}
      </div>

      <Section title="The honest caveat">
        <p>
          Not every item is physically examined — most checks are photographic,
          matched to the item’s value. An item without a badge hasn’t
          necessarily failed; it may not have been through verification at all.
          And “AI photo triage passed” means exactly that — a preliminary
          check, labelled as one.
        </p>
      </Section>

      <Section title="What the badge says">
        <p>
          A “Verified authentic” result names the method behind it —{' '}
          <span className="text-text-primary">AI photo triage passed — preliminary check</span>,{' '}
          <span className="text-text-primary">Expert inspection passed</span> or{' '}
          <span className="text-text-primary">Laboratory analysis certified</span> — and
          carries a certificate ID. Verification can be requested at checkout on
          supported orders, by the seller on a listing, or flagged automatically
          on higher-value items.
        </p>
      </Section>

      <Section title="When it fails">
        <p>
          A failed check reads “Authenticity not confirmed” — we don’t soften a
          negative into a maybe. If you paid for an item that fails
          authentication, or that turns out to be counterfeit later, Buyer
          Protection refunds you in full — item, protection fee and delivery.
          Report it from the order within {RETURN_WINDOW_LABEL} of delivery.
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
