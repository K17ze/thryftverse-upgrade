import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export const metadata: Metadata = {
  title: 'Promoted listings',
  description:
    'How promoted listings work on ThryftVerse — a flat daily fee for labelled Sponsored slots, with fail-closed billing.',
};

/**
 * /help/promotion — the published promotion model. Budget bounds and
 * durations are the zod-enforced values in backend/api/src/routes/
 * promotions.ts:44-47 (£1–£500/day, 7/14/30 days); serving, disclosure and
 * fail-closed billing come from backend/api/src/lib/promotionServing.ts.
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
  { href: '/help/ranking', label: 'How ranking works' },
  { href: '/help/fees', label: 'Fees' },
  { href: '/help/verification', label: 'Item verification' },
];

export default function PromotionHelpPage() {
  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-20 pt-10 sm:px-6 md:pt-14">
      <h1 className="text-display font-bold tracking-tight text-text-primary">
        Promoted listings
      </h1>
      <p className="mt-4 text-body-large leading-relaxed text-text-secondary">
        A flat daily fee puts your item into labelled Sponsored slots. That’s
        the entire model — no bidding, no per-click pricing, no cut of the sale.
      </p>

      <Section title="What you set">
        {/* Enforced bounds — createPromotionSchema in
            backend/api/src/routes/promotions.ts:44-65. */}
        <p>
          A daily budget between £1 and £500, and a run of 7, 14 or 30 days.
          Each active day the flat fee is charged once, from the ThryftVerse
          balance your sales already pay into — the charge is a real ledger
          entry, so your reported spend is posted spend, never an estimate.
        </p>
      </Section>

      <Section title="What it buys">
        <p>
          One Sponsored slot after every 6 organic results in feed and search.
          The label is stamped on the item by the server and can’t be switched
          off or disguised. Your listing still has to match the buyer’s search
          and filters — a Sponsored slot never bypasses an explicit filter —
          and your own ads are never served to you.
        </p>
        <p>
          Organic ranking is untouched. Promotion buys a slot, not a score.
        </p>
      </Section>

      <Section title="What counts as a view">
        <p>
          A view is a served impression — the listing was actually included in
          someone’s feed or search response. Taps are counted separately. The
          impressions, taps, charged days and total spend shown in Seller Hub
          read from the same records that billed you.
        </p>
      </Section>

      <Section title="Control, and what happens when it can’t run">
        <p>
          Pause or end a promotion any time from Seller Hub → Promoted
          listings, or from the listing’s own menu. Pausing stops serving and
          billing straight away; resuming charges that day and starts serving
          again. Ending retires it for good.
        </p>
        <p>
          It fails closed. If your balance can’t cover a day’s fee, the
          promotion stops rather than serving unbilled impressions. If the
          listing sells, is held, or your distribution is restricted, it pauses
          automatically with the reason recorded — you are never charged for
          inventory that can’t be served.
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
