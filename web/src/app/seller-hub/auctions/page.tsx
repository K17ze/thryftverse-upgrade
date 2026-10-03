'use client';

/**
 * /seller-hub/auctions — the seller's auction management surface. Port of
 * mobile SellerAuctionCentreScreen: the summary header (live count leads,
 * scheduled/sold/unsold beside it, bid context below), a counted tab rail,
 * and operational rows that deep-link into /auctions/[id]. Flat canvas,
 * hairlines, tnum — the hub grammar.
 */

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { Tabs, tabId, tabPanelId } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import {
  SellerAuctionRow,
  SellerAuctionSkeleton,
  SellerAuctionSummary,
  SELLER_EMPTY,
  buildSellerTabs,
  computeSellerStats,
  sellerAuctionBucket,
  type SellerAuctionBucket,
} from '@/components/auctions/seller';
import { useSellerAuctionBoard } from '@/lib/hooks/auction-queries';
import { useFulfilmentCounts } from '@/lib/hooks/seller-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { sortAuctions } from '@/lib/data/fixtures-auctions';

export default function SellerAuctionsPage() {
  const router = useRouter();
  const { isGuest } = useSession();
  const counts = useFulfilmentCounts();
  const { auctions, isLoading, isError, refetch } = useSellerAuctionBoard();
  const [tab, setTab] = useState<SellerAuctionBucket>('scheduled');
  const tabsId = useId();

  const stats = useMemo(() => computeSellerStats(auctions), [auctions]);
  const tabs = useMemo(() => buildSellerTabs(stats), [stats]);
  const visible = useMemo(
    () => sortAuctions(auctions.filter((a) => sellerAuctionBucket(a) === tab)),
    [auctions, tab],
  );
  const empty = SELLER_EMPTY[tab];

  // Guests have no seller board — the same sign-in gate my-bids runs,
  // never a zeroed surface that reads like an empty account.
  if (isGuest) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-[1440px]">
        <h1 className="text-screen-title text-text-primary">Auctions</h1>
        <div className="mt-8">
          <EmptyState
            icon="auction"
            title="Sign in to see your auctions"
            subtitle="Your scheduled, live and ended auctions settle here once you have an account."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-[1440px]">
      <header className="flex items-end justify-between gap-3">
        <h1 className="text-screen-title text-text-primary">Auctions</h1>
        <Link
          href="/auctions/create"
          className="pressable inline-flex h-10 items-center gap-1.5 rounded-md bg-brand px-4 text-body-emphasis font-semibold text-text-inverse hover:bg-brand-pressed"
        >
          <Icon name="plus" size={16} />
          Create
        </Link>
      </header>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      <StateGate
        domain="sellerHub"
        isLoading={isLoading}
        isError={isError}
        skeleton={
          <div className="mt-8">
            <SellerAuctionSkeleton />
          </div>
        }
        onRetry={() => void refetch()}
        copy={{
          error: "Couldn't load your auctions",
          errorRecovery: "We couldn't reach the auction board. Try again in a moment.",
        }}
      >
        <>
          {stats.total > 0 ? <SellerAuctionSummary stats={stats} /> : null}

          <Tabs
            className="-mx-4 mt-7 sm:-mx-6"
            railClassName="px-1 sm:px-3"
            tabs={tabs.map((t) => ({
              key: t.value,
              label: t.label,
              count: t.count,
            }))}
            active={tab}
            onChange={setTab}
            ariaLabel="Auction sections"
            idBase={tabsId}
          />

          <section
            className="mt-4"
            role="tabpanel"
            id={tabPanelId(tabsId, tab)}
            aria-labelledby={tabId(tabsId, tab)}
          >
            {visible.length === 0 ? (
              <EmptyState
                compact
                icon="auction"
                title={empty.title}
                subtitle={empty.message}
                actionLabel={empty.cta}
                onAction={empty.cta ? () => router.push('/auctions/create') : undefined}
              />
            ) : (
              <>
              {/* Column header — desktop table grammar; mirrors the row's
                  lg grid (96px media, auction, bids, current, ends,
                  status, action). Visual signpost only. */}
              <div
                aria-hidden="true"
                className="hidden lg:grid lg:grid-cols-[6rem_minmax(0,1.4fr)_4.5rem_minmax(0,7.5rem)_minmax(0,8.5rem)_5.5rem_minmax(0,7rem)] lg:gap-x-5 lg:border-b lg:border-border-subtle lg:pb-2"
              >
                <span />
                <span className="text-label text-text-muted">Auction</span>
                <span className="text-label text-text-muted">Bids</span>
                <span className="text-label text-text-muted">Current</span>
                <span className="text-label text-text-muted">Ends</span>
                <span className="text-label text-text-muted">Status</span>
                <span />
              </div>
              <ul className="divide-y divide-border-subtle border-y border-border-subtle lg:border-t-0">
                {visible.map((auction) => (
                  <SellerAuctionRow key={auction.id} auction={auction} />
                ))}
              </ul>
              </>
            )}
          </section>
        </>
      </StateGate>
    </div>
  );
}
