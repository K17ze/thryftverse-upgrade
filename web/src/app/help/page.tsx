'use client';

/**
 * Help centre — search-first FAQ surface. Flat rows, chevron disclosure,
 * hairline rhythm. Answers are real copy, not filler.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/EmptyState';
import { DsaReportSheet } from '@/components/report';
import { DISPATCH_SLA_DAYS } from '@/lib/commerce/dispatch';
import { RETURN_WINDOW_LABEL } from '@/lib/commerce/marketplaceWindows';

interface Faq {
  q: string;
  a: string;
}

interface Guide {
  href: string;
  icon: AppIconName;
  title: string;
  caption: string;
}

/** The published rulebook — every policy the backend actually enforces,
 *  stated plainly. */
const GUIDES: Guide[] = [
  {
    href: '/help/ranking',
    icon: 'feed',
    title: 'How ranking works',
    caption: 'The signals and rules behind feed and search order',
  },
  {
    href: '/help/promotion',
    icon: 'trending',
    title: 'Promoted listings',
    caption: 'The flat-fee Sponsored model — for sellers and buyers',
  },
  {
    href: '/help/verification',
    icon: 'shieldCheck',
    title: 'Item verification',
    caption: 'How authentication works and what each badge means',
  },
  {
    href: '/help/fees',
    icon: 'pricetag',
    title: 'Fees',
    caption: 'What buyers pay and what sellers keep',
  },
];

const FAQS: Faq[] = [
  {
    q: 'How does Buyer Protection work?',
    a: `Every purchase made through ThryftVerse checkout is covered automatically. Your payment is held until the item arrives as described. If it never shows up, arrives damaged, or is significantly different from the listing, report it within ${RETURN_WINDOW_LABEL} of delivery and we'll refund you in full — including shipping.`,
  },
  {
    q: 'When do I get paid for a sale?',
    a: 'Funds become available in your wallet once the order is marked delivered. If the buyer doesn\'t confirm, delivery is confirmed automatically from the carrier\'s tracking event. You can then withdraw to your bank — payouts land in 1–2 working days.',
  },
  {
    q: 'How do I withdraw my balance?',
    a: 'Open Wallet, tap Withdraw, and confirm your payout method. There\'s no fee — your available balance goes to your bank account. Scheduled payouts run once your balance clears the payout minimum on your account (£10 by default).',
  },
  {
    q: 'What can I sell on ThryftVerse?',
    a: 'Pre-loved clothing, shoes, bags and accessories in honest, sellable condition. Counterfeits, replicas and items that violate our authenticity policy are removed and can lead to account restrictions. When in doubt, list it — our review catches problems before buyers do.',
  },
  {
    q: 'How do returns work?',
    a: `All sales are final unless the item is not as described — wrong item, undisclosed damage, or a counterfeit. If that happens, open a case from the order within ${RETURN_WINDOW_LABEL} of delivery and keep the item in the condition it arrived. We'll arrange the return label and refund.`,
  },
  {
    q: 'How is shipping handled?',
    a: `The buyer pays shipping at checkout. When you sell, we email a prepaid tracked label — print it, drop the parcel within ${DISPATCH_SLA_DAYS} days, and tracking updates the order automatically for both sides.`,
  },
  {
    q: 'What does the sustainability grade mean?',
    a: 'Grades A–D estimate the footprint avoided by buying the piece second-hand instead of new, based on material, weight and category. Grade A items — wool coats, denim, leather — avoid the most. It\'s guidance, not a guarantee, and it\'s free on every listing.',
  },
  {
    q: 'How do I contact a seller?',
    a: 'Every listing has a Message button — chats land in your Inbox. For order issues use the Help button on the order itself so our team can see the full context.',
  },
];

function FaqRow({ faq, open, onToggle }: { faq: Faq; open: boolean; onToggle: () => void }) {
  return (
    <div className="border-b border-border-subtle">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="pressable flex min-h-14 w-full items-center gap-3 py-3.5 text-left"
      >
        <span className="flex-1 text-body-emphasis font-medium text-text-primary">{faq.q}</span>
        <Icon
          name="chevronDown"
          size={18}
          className={`shrink-0 text-text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? (
        <p className="pb-5 pr-8 text-body leading-relaxed text-text-secondary">{faq.a}</p>
      ) : null}
    </div>
  );
}

export default function HelpPage() {
  const [query, setQuery] = useState('');
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const [dsaOpen, setDsaOpen] = useState(false);

  const faqs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FAQS;
    return FAQS.filter(
      (f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <div className="mx-auto w-full max-w-column px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <h1 className="text-screen-title text-text-primary">Help centre</h1>
      <p className="mt-2 text-body-large text-text-secondary">
        Answers to the things people ask most.
      </p>

      {/* Desktop split — the FAQ list is the reading column; Trust &
          Safety and contact ride a sticky rail beside it. Mobile keeps
          the authored vertical order. */}
      <div className="lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-x-12 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-x-16">
      <div className="min-w-0">
      {/* Search */}
      <label className="relative mt-6 block lg:mt-0" role="search">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted">
          <Icon name="search" size={18} />
        </span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search help"
          aria-label="Search help articles"
          className="h-11 w-full rounded-md border border-transparent bg-surface-alt pl-10 pr-4 text-body text-input-text placeholder:text-text-muted focus:border-border focus:bg-surface-raised"
        />
      </label>

      {/* FAQ */}
      <div className="mt-6">
        {faqs.length > 0 ? (
          <div className="border-t border-border-subtle">
            {faqs.map((f, i) => (
              <FaqRow
                key={f.q}
                faq={f}
                open={openIndex === i}
                onToggle={() => setOpenIndex(openIndex === i ? null : i)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            compact
            icon="search"
            title="No matching articles"
            subtitle="Try different keywords, or reach out below."
          />
        )}
      </div>

      {/* Guides — the published rulebook: ranking, promotion, verification
          and fees, stated as the backend enforces them. */}
      <section aria-label="How ThryftVerse works" className="mt-10">
        <h2 className="text-label text-text-muted">How ThryftVerse works</h2>
        <div className="mt-1 border-y border-border-subtle">
          {GUIDES.map((g) => (
            <Link
              key={g.href}
              href={g.href}
              className="pressable flex min-h-14 w-full items-center gap-3.5 border-b border-border-subtle py-3 last:border-b-0"
            >
              <Icon name={g.icon} size={20} className="shrink-0 text-text-secondary" />
              <span className="min-w-0 flex-1">
                <span className="block text-body-emphasis font-medium text-text-primary">
                  {g.title}
                </span>
                <span className="block text-caption text-text-muted">{g.caption}</span>
              </span>
              <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
            </Link>
          ))}
        </div>
      </section>
      </div>

      {/* Trust & Safety — the DSA notice entry point, same as mobile's
          "Report illegal content" row in Help & Support. */}
      <aside aria-label="Trust, safety and contact" className="lg:sticky lg:top-20 lg:self-start">
      <section aria-label="Trust and safety" className="mt-10 lg:mt-0">
        <h2 className="text-label text-text-muted">Trust &amp; Safety</h2>
        <div className="mt-1 border-y border-border-subtle">
          <button
            type="button"
            onClick={() => setDsaOpen(true)}
            className="pressable flex min-h-14 w-full items-center gap-3.5 py-3 text-left"
          >
            <Icon name="flag" size={20} className="shrink-0 text-text-secondary" />
            <span className="min-w-0 flex-1">
              <span className="block text-body-emphasis font-medium text-text-primary">
                Report illegal content
              </span>
              <span className="block text-caption text-text-muted">
                DSA notice — tell us about content you believe is illegal
              </span>
            </span>
            <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
          </button>
        </div>
      </section>

      {/* Contact */}
      <div className="mt-10 flex items-center justify-between gap-4 border-t border-border-subtle pt-6">
        <div>
          <p className="text-body-emphasis font-medium text-text-primary">Still need help?</p>
          <p className="mt-0.5 text-body text-text-secondary">
            Open a case — we answer within one working day.
          </p>
        </div>
        <Link
          href="/support"
          className="pressable inline-flex h-11 shrink-0 select-none items-center justify-center gap-2 rounded-md bg-surface-alt px-5 text-body-emphasis font-semibold text-text-primary hover:bg-surface-raised"
        >
          <Icon name="chat" size={18} />
          Contact support
        </Link>
      </div>
      </aside>
      </div>

      <DsaReportSheet open={dsaOpen} onClose={() => setDsaOpen(false)} />
    </div>
  );
}
