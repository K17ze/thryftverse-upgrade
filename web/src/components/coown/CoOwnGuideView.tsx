'use client';

/**
 * /co-own/guide — the department's explainer, as a page you can come back to
 * rather than a gate you have to sit through once. Five things, numbered,
 * ending on the three real entry points: markets, the leaderboard, and the
 * market tape.
 *
 * The list is numbered, not illustrated. A pictogram next to "Sell when you
 * are ready" says nothing the sentence does not already say, and five generic
 * glyphs in a row is the surest tell of a generated page.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';

const SECTIONS: { title: string; body: string }[] = [
  {
    title: 'Own a piece of something desirable',
    body: 'Co-Own lets you buy units of fashion, luxury, and collectable items. You own a real fraction of the item, not the item itself.',
  },
  {
    title: 'Buy units at your own pace',
    body: 'Browse available items, see the unit price, and buy as many units as you want. Settlement is in 1ZE — a 1% fee applies.',
  },
  {
    title: 'Sell when you are ready',
    body: 'List your units for sale at market price or set a limit. Buyers must match your offer for the trade to fill. Liquidity is not guaranteed.',
  },
  {
    title: 'Trust and protection',
    body: 'Issuers are verified sellers. Authenticity, buyer protection, and storage information are shown on each item. Risks are clearly disclosed.',
  },
  {
    title: 'Holders vote on the big decisions',
    body: 'Sale offers, insurance renewals and exits go to a ballot. Your voting power is your units — you can change your vote until the deadline.',
  },
];

export function CoOwnGuideView() {
  const router = useRouter();
  return (
    <div className="mx-auto w-full max-w-column px-4 pb-20 pt-6 sm:px-6 lg:max-w-measure">
      <div className="flex items-center gap-1">
        <IconButton
          name="back"
          aria-label="Back to Co-Own"
          onClick={() => router.push('/co-own')}
          className="-ml-2"
        />
      </div>

      <header className="mt-6 lg:mt-10 lg:max-w-column">
        <h1 className="text-editorial-display text-text-primary">How Co-Own works</h1>
        <p className="mt-3 text-body leading-relaxed text-text-secondary">
          Fractional ownership of real collectables — bought, sold and governed
          like a market. Five things to know before your first unit.
        </p>
      </header>

      <ol className="mt-10 lg:mt-14 lg:grid lg:grid-cols-2 lg:gap-x-14">
        {SECTIONS.map((s, i) => (
          <li key={s.title} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 py-5 lg:py-7">
            <span aria-hidden="true" className="text-meta font-semibold text-text-muted tnum">
              {String(i + 1).padStart(2, '0')}
            </span>
            <div>
              <h2 className="text-body font-semibold text-text-primary">{s.title}</h2>
              <p className="mt-1.5 text-body leading-relaxed text-text-secondary">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <nav
        aria-label="Start exploring"
        className="mt-12 lg:mt-16 lg:grid lg:grid-cols-3"
      >
        <Link
          href="/co-own"
          className="group flex items-center justify-between gap-4 py-4 transition-colors hover:bg-row lg:px-5 lg:py-6 lg:first:pl-0 lg:last:pr-0"
        >
          <span>
            <span className="block text-body font-semibold text-text-primary">Browse markets</span>
            <span className="mt-0.5 block text-meta text-text-secondary">Every open offering and the secondary book</span>
          </span>
          <Icon name="forward" size={18} className="shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          href="/co-own/leaderboard"
          className="group flex items-center justify-between gap-4 py-4 transition-colors hover:bg-row lg:px-5 lg:py-6 lg:first:pl-0 lg:last:pr-0"
        >
          <span>
            <span className="block text-body font-semibold text-text-primary">Leaderboard</span>
            <span className="mt-0.5 block text-meta text-text-secondary">Markets ranked by volume, holders and move</span>
          </span>
          <Icon name="forward" size={18} className="shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link
          href="/co-own/ledger"
          className="group flex items-center justify-between gap-4 py-4 transition-colors hover:bg-row lg:px-5 lg:py-6 lg:first:pl-0 lg:last:pr-0"
        >
          <span>
            <span className="block text-body font-semibold text-text-primary">Market tape</span>
            <span className="mt-0.5 block text-meta text-text-secondary">Every execution across Co-Own, newest first</span>
          </span>
          <Icon name="forward" size={18} className="shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5" />
        </Link>
      </nav>
    </div>
  );
}
