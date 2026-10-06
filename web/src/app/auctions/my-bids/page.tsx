'use client';

/**
 * /auctions/my-bids — auction activity for the viewer, eBay/mobile
 * grammar: Active (outbid first — those rows carry the alert), Won, Lost,
 * and Watching (the persisted watchlist set). An ending-soonest sort chip
 * sits on the Active scope; every row lands on its auction.
 */

import { useId, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Tabs, tabId, tabPanelId } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { StateGate } from '@/components/flagship/StateGate';
import { Chip } from '@/components/ui/Chip';
import type { AppIconName } from '@/components/ui/Icon';
import { MyBidRow, AuctionRowSkeleton, AuctionBoardSkeleton, AuctionCard } from '@/components/auctions';
import { useMyBids, useNowTick, useWatchedAuctionBoard } from '@/lib/hooks/auction-queries';
import { useAuctionWatchlist } from '@/components/auctions/auctionWatchlist';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import type { MyBidRow as MyBidRowModel } from '@/lib/data/fixtures-auctions';
import type { MyBidStatus } from '@/lib/contracts/auction';

type Tab = 'active' | 'won' | 'lost' | 'watching';

const TABS: { value: Tab; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'watching', label: 'Watching' },
];

const EMPTY_COPY: Record<
  Tab,
  { icon: AppIconName; title: string; subtitle: string; cta: string }
> = {
  active: {
    icon: 'auction',
    title: 'No active bids',
    subtitle: 'Auctions where your bid is leading — or has been passed — land here.',
    cta: 'Browse auctions',
  },
  won: {
    icon: 'receipt',
    title: 'No wins yet',
    subtitle: 'Auctions you win settle here with the final price and the pay step.',
    cta: 'Discover live',
  },
  lost: {
    icon: 'auction',
    title: 'Nothing lost',
    subtitle: 'Auctions that closed above your bids appear here.',
    cta: 'Browse auctions',
  },
  watching: {
    icon: 'eye',
    title: 'Not watching anything',
    subtitle: 'Watch an auction from its page and it stays pinned here.',
    cta: 'Discover live',
  },
};

export default function MyBidsPage() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const hydrated = useHydrated();
  // Guests have no bid ledger — the fixture 'me' rows belong to the
  // signed-in demo identity, never to an anonymous viewer.
  const viewerId = user?.id;
  const {
    board,
    isLoading,
    isError,
    refetch,
    hasMoreBids,
    fetchingMoreBids,
    fetchMoreBids,
  } = useMyBids(viewerId ?? '');
  const { watched } = useAuctionWatchlist();
  const [tab, setTab] = useState<Tab>('active');
  const tabsId = useId();
  const [endingSoonest, setEndingSoonest] = useState(false);
  // One shared clock for the rows — every countdown ticks in lockstep.
  const now = useNowTick(1000);
  // Watching is a server-side scope (watchedOnly) in live mode — the old
  // localStorage ∩ board-page-1 intersection silently dropped watched
  // lots beyond the first page. Fixture mode keeps the local set.
  const {
    auctions: watchedAuctions,
    isLoading: watchedLoading,
    isError: boardError,
    refetch: refetchBoard,
  } = useWatchedAuctionBoard(watched, { enabled: tab === 'watching' });

  // Default order prioritizes outbid alerts, newest bids first within
  // each status. An explicit ending-soonest choice orders the full set
  // by deadline, regardless of the viewer's current position.
  const activeRows = useMemo<MyBidRowModel[]>(() => {
    const byEnd = (a: MyBidRowModel, b: MyBidRowModel) => a.auction.msToEnd - b.auction.msToEnd;
    const placed = (a: MyBidRowModel, b: MyBidRowModel) =>
      Date.parse(b.placedAt) - Date.parse(a.placedAt);
    if (endingSoonest) {
      return [...board.outbid, ...board.winning, ...board.active].sort(byEnd);
    }
    return [
      ...[...board.outbid].sort(placed),
      ...[...board.winning].sort(placed),
      ...[...board.active].sort(placed),
    ];
  }, [board, endingSoonest]);

  const rows = tab === 'active' ? activeRows : tab === 'won' ? board.won : board.lost;
  const watchingRows = useMemo(
    () => (hydrated ? watchedAuctions : []),
    [watchedAuctions, hydrated],
  );

  // Per-auction viewer position — the same map the hub derives from the
  // board, so a watched lot the viewer is losing marks itself Outbid.
  const viewerStatus = useMemo(() => {
    const map = new Map<string, MyBidStatus>();
    for (const rows of Object.values(board)) {
      for (const row of rows) map.set(row.auction.id, row.status);
    }
    return map;
  }, [board]);

  if (isGuest) {
    return (
      <div className="mx-auto w-full max-w-205 px-4 pb-16 pt-6 sm:px-6 lg:max-w-wide">
        <h1 className="text-screen-title text-text-primary">My bids</h1>
        <div className="mt-8">
          <EmptyState
            icon="auction"
            title="Sign in to see your bids"
            subtitle="Your outbids, leads and wins settle here once you have an account."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-205 px-4 pb-16 pt-6 sm:px-6 lg:max-w-wide">
      <h1 className="text-screen-title text-text-primary">My bids</h1>
      <Tabs<Tab>
        className="-mx-4 mt-4 sm:-mx-6"
        railClassName="px-1 sm:px-3"
        tabs={TABS.map((t) => ({
          key: t.value,
          label: t.label,
          count:
            t.value === 'active'
              ? activeRows.length
              : t.value === 'won'
                ? board.won.length
                : t.value === 'lost'
                  ? board.lost.length
                  : watchingRows.length,
        }))}
        active={tab}
        onChange={setTab}
        ariaLabel="Bid sections"
        idBase={tabsId}
      />

      {/* Ending-soonest sort — the active-scope utility toggle (mobile
          parity), honest ordering against the real window. */}
      {tab === 'active' && activeRows.length > 1 ? (
        <div className="mt-4">
          <Chip
            selected={endingSoonest}
            icon="clock"
            onClick={() => setEndingSoonest((v) => !v)}
          >
            Ending soonest
          </Chip>
        </div>
      ) : null}

      <div
        className="mt-5"
        role="tabpanel"
        id={tabPanelId(tabsId, tab)}
        aria-labelledby={tabId(tabsId, tab)}
      >
        {/* The watching tab reads a second query — each scope gets its
            own gate; the per-tab empty copy still resolves from
            EMPTY_COPY via the copy override. */}
        {tab === 'watching' ? (
          <StateGate
            domain="listings"
            isLoading={!hydrated || watchedLoading}
            isError={boardError}
            isEmpty={watchingRows.length === 0}
            skeleton={<AuctionBoardSkeleton count={4} />}
            onRetry={() => void refetchBoard()}
            copy={{
              error: "Couldn't load auctions",
              errorRecovery: 'Check your connection and try again.',
              empty: `${EMPTY_COPY.watching.title} — ${EMPTY_COPY.watching.subtitle}`,
            }}
            emptyAction={{
              label: EMPTY_COPY.watching.cta,
              onClick: () => router.push('/auctions'),
            }}
          >
            {/* BOARD_GRID's ladder, and the same one AuctionBoardSkeleton
                renders — a watching board and its skeleton must not
                disagree on column count or the swap shifts the grid. */}
            <div className="grid grid-cols-2 gap-x-3 gap-y-8 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
              {watchingRows.map((auction) => (
                <AuctionCard
                  key={auction.id}
                  auction={auction}
                  viewerStatus={viewerStatus.get(auction.id) ?? null}
                />
              ))}
            </div>
          </StateGate>
        ) : (
          <StateGate
            domain="orders"
            isLoading={isLoading}
            isError={isError}
            isEmpty={rows.length === 0}
            skeleton={
              <div className="flex flex-col">
                {Array.from({ length: 3 }).map((_, index) => (
                  <AuctionRowSkeleton key={index} />
                ))}
              </div>
            }
            onRetry={() => void refetch()}
            copy={{
              error: "Couldn't load your bids",
              errorRecovery: 'Check your connection and try again.',
              empty: `${EMPTY_COPY[tab].title} — ${EMPTY_COPY[tab].subtitle}`,
            }}
            emptyAction={{
              label: EMPTY_COPY[tab].cta,
              onClick: () => router.push('/auctions'),
            }}
          >
            <>
            {/* Column header at lg — mirrors MyBidRow's cell geometry. */}
            <div
              aria-hidden
              className="hidden items-center gap-3 border-b border-border-subtle pb-2 lg:flex"
            >
              <span className="w-16 shrink-0" />
              <span className="min-w-0 flex-1 text-label text-text-muted">
                Item
              </span>
              <span className="w-32 shrink-0 text-label text-text-muted">
                Status
              </span>
              <span className="w-48 shrink-0 text-label text-text-muted">
                Your bid
              </span>
              <span className="w-44 shrink-0 text-right text-label text-text-muted">
                Time left
              </span>
            </div>
            <ul className="divide-y divide-border-subtle border-y border-border-subtle lg:border-t-0">
              {rows.map((row) => (
                <MyBidRow key={row.auction.id} row={row} now={now} />
              ))}
            </ul>
          </>
          </StateGate>
        )}
        {/* Bid history is keyset-paginated — older wins/losses must stay
            reachable. The affordance sits outside the state gate so an
            empty tab can still page deeper (a win older than the loaded
            pages is not "No wins yet"). */}
        {tab !== 'watching' && hasMoreBids ? (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={fetchMoreBids}
              disabled={fetchingMoreBids}
              className="rounded-md border border-border px-5 py-2 text-label font-medium text-text-secondary transition-colors hover:border-text-muted hover:text-text-primary disabled:opacity-50"
            >
              {fetchingMoreBids ? 'Loading…' : 'Load older bids'}
            </button>
          </div>
        ) : tab === 'watching' ? (
          hydrated && !watchedLoading && !boardError && watchingRows.length > 0 ? (
            <ListEnd action={{ href: '/auctions', label: 'Browse live auctions' }} />
          ) : null
        ) : !isLoading && !isError && rows.length > 0 ? (
          /* Exhausted short board — the marker signs the list off and
             carries the surface's one real forward step: the live board. */
          <ListEnd action={{ href: '/auctions', label: 'Browse live auctions' }} />
        ) : null}
      </div>
    </div>
  );
}
