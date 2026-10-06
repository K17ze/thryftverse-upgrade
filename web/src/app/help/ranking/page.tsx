import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';

export const metadata: Metadata = {
  title: 'How ranking works',
  description:
    'The signals and composition rules that order your ThryftVerse feed and search results — including how Sponsored slots fit in.',
};

/**
 * /help/ranking — the published ranking rulebook. Every constraint stated
 * here is enforced server-side: composition limits come from
 * backend/api/src/routes/feed.ts:1239-1346 (MAX_CONSECUTIVE_SAME_TYPE,
 * MAX_SELLER_RATIO, FRESHNESS_*), Sponsored blending from
 * backend/api/src/lib/promotionServing.ts (slot-every-6, disclosure),
 * and personalised component scores from routes/recommendations.ts.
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
  { href: '/help/verification', label: 'Item verification' },
  { href: '/help/fees', label: 'Fees' },
];

export default function RankingHelpPage() {
  return (
    <div className="mx-auto w-full max-w-narrow px-4 pb-20 pt-10 sm:px-6 md:pt-14">
      <h1 className="text-display font-bold tracking-tight text-text-primary">
        How ranking works
      </h1>
      <p className="mt-4 text-body-large leading-relaxed text-text-secondary">
        Your feed and search results are ordered by rules, not mystery. This is
        the rulebook — every number on it is one the backend actually enforces.
      </p>

      <Section title="The signals">
        <p>
          What you do. Views, saves, likes, shares, offers and purchases all
          count for an item; sellers you follow surface their new listings. The
          opposite counts too — rapid skips, “Not interested” and reports push
          things down, and controls you set on an item (“See more like this”,
          removed topics) are durable instructions, not one-off hints.
        </p>
        <p>
          What the listing is. Real photos, a stated brand, category, size,
          condition and an actual description all read as quality.
        </p>
        <p>
          How fresh it is. Recency decays on roughly a weekly scale for
          listings; time-sensitive formats like posters decay faster.
        </p>
      </Section>

      <Section title="The composition rules">
        <p>
          Every feed page is assembled under hard limits — they exist so one
          seller or one content type can’t take over:
        </p>
        {/* Mirrors MAX_CONSECUTIVE_SAME_TYPE, MAX_SELLER_RATIO and the
            FRESHNESS_* floor — backend/api/src/routes/feed.ts:1239-1346. */}
        <ul className="divide-y divide-border-subtle border-y border-border-subtle">
          <li className="py-4">
            <span className="text-body-emphasis font-medium text-text-primary">
              No more than 3 of a kind in a row
            </span>
            <span className="mt-0.5 block text-body text-text-secondary">
              Listings, looks, posters and moodboards interleave — a page never
              turns into a wall of one format.
            </span>
          </li>
          <li className="py-4">
            <span className="text-body-emphasis font-medium text-text-primary">
              A 30% ceiling per seller
            </span>
            <span className="mt-0.5 block text-body text-text-secondary">
              However good a shop is, it can’t fill more than a third of a page.
            </span>
          </li>
          <li className="py-4">
            <span className="text-body-emphasis font-medium text-text-primary">
              A freshness floor
            </span>
            <span className="mt-0.5 block text-body text-text-secondary">
              At least one item listed in the last 24 hours lands in the first
              10 of any page.
            </span>
          </li>
        </ul>
      </Section>

      <Section title="Sponsored slots">
        {/* Slot cadence + disclosure — backend/api/src/lib/promotionServing.ts
            (DEFAULT_PROMOTED_SLOT_EVERY = 6, PROMOTED_DISCLOSURE 'Sponsored'). */}
        <p>
          Paid placement exists and is labelled. After every 6 organic results,
          one slot can go to a promoted listing — stamped “Sponsored” by the
          server, never inferred. Paid items never reorder organic results;
          they occupy fixed slots, they must satisfy your search and any
          filters you’ve set, and sellers are never served their own ads. A
          promotion only runs on days its daily fee has actually been paid —
          nothing serves unbilled.
        </p>
        <p>
          <Link
            href="/help/promotion"
            className="font-medium text-text-primary underline decoration-border underline-offset-4 hover:decoration-text-muted"
          >
            The seller side of the model
          </Link>
          .
        </p>
      </Section>

      <Section title="Status is not rank">
        <p>
          Verified-seller marks and authentication badges are facts shown on
          the item — they are not ranking inputs, and no badge buys position.
          The only standing adjustment runs the other way: accounts under
          restriction get reduced distribution, and suspended accounts get
          none. Seller ratings carry no ranking weight today — reputation
          scoring is held deliberately neutral until it’s recalibrated.
        </p>
      </Section>

      <Section title="Ask a specific item why">
        <p>
          Open the menu on any feed item and choose “Why am I seeing this?”.
          You get the signals that actually served it — the component scores
          the ranker returned, or the plain-English reason when there are none.
          When personalisation isn’t running, the sheet says so instead of
          dressing up a default order.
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
