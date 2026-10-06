'use client';

/**
 * AuctionBidDock — the mobile bid dock, the auction counterpart of
 * PdpBuyDock: the standing bid and a compact countdown on the flat
 * canvas (a hairline top, no shadow — one surface, not a card), a
 * primary "Place bid" that scrolls to the composer (the aside anchors
 * `bid` and its scroll-mt clears the header — the dock is a route into
 * it, not a second bid path). Upcoming lots can't take a bid — the
 * composer's disabled there — so the dock's one verb becomes "Watch
 * lot", bound to the same persisted watchlist the card's eye toggle
 * writes. Desktop keeps the sticky rail, so the dock renders below lg;
 * it sits over MobileTabBar's 68px strip on <md and drops to the screen
 * edge in the md–lg gap, where the safe-area inset is added back as
 * padding. z-sticky keeps it under the Sheet scrim (z-modal) while the
 * confirm sheet is open. Ended runs and sellers get no dock — the panel
 * owns those states.
 */

import type { AuctionViewModel } from '@/lib/contracts/auction';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { auctionChipLabel, auctionChipUrgency } from '@/components/auctions/AuctionCard';
import { useAuctionWatchlist } from '@/components/auctions/auctionWatchlist';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useHydrated } from '@/lib/store/useStore';
import { useDockScrollPad } from '@/lib/chrome/useDockScrollPad';
import { formatPrice } from '@/lib/utils/format';

export function AuctionBidDock({ auction }: { auction: AuctionViewModel }) {
  const { user } = useSession();
  const { requireAuth } = useSignupWall();
  const { show } = useToast();
  const hydrated = useHydrated();
  const { watched, toggle } = useAuctionWatchlist();
  const isSeller = user != null && auction.sellerId === user.id;
  const upcoming = auction.lifecycle === 'upcoming';
  const isWatched = hydrated && watched.has(auction.id);
  // 75px dock floats over the 68px tab bar at base — while it renders,
  // the 143px union needs the scroll pad raised past the shared 68px.
  useDockScrollPad(75, auction.lifecycle !== 'ended' && !isSeller);
  if (auction.lifecycle === 'ended' || isSeller) return null;

  const urgency = auctionChipUrgency(auction);

  /** Upcoming — the watch verb is the only honest action until the
   *  window opens (the composer's controls stay disabled till then).
   *  Guests hit the same save wall the card's eye toggle raises. */
  const watch = () => {
    if (!requireAuth('save_item')) return;
    const on = toggle(auction.id, () =>
      show("Couldn't update your watchlist — try again", 'error'),
    );
    show(
      on ? 'Watching — you can find it in your watchlist' : 'Removed from watchlist',
      'info',
    );
  };

  return (
    <div
      className="fixed inset-x-0 bottom-[calc(68px+env(safe-area-inset-bottom,0px))] z-sticky border-t border-border-subtle bg-background px-4 pb-3 pt-2.5 md:bottom-0 md:pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:hidden"
      role="region"
      aria-label="Bid"
    >
      <div className="mx-auto flex max-w-narrow items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="tnum text-price-list font-bold text-text-primary">
            {formatPrice(auction.currentBid)}
          </p>
          <p
            className={`tnum text-meta ${
              urgency === 'final'
                ? 'text-danger-text'
                : urgency === 'soon'
                  ? 'text-warning-text'
                  : 'text-text-muted'
            }`}
          >
            <span suppressHydrationWarning>{auctionChipLabel(auction)}</span>
            {' · '}
            {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
          </p>
        </div>
        {upcoming ? (
          <Button
            variant={isWatched ? 'secondary' : 'primary'}
            size="lg"
            className="min-w-32.5"
            aria-pressed={isWatched}
            onClick={watch}
          >
            {isWatched ? 'Watching' : 'Watch lot'}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            className="min-w-32.5"
            onClick={() =>
              document.getElementById('bid')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          >
            Place bid
          </Button>
        )}
      </div>
    </div>
  );
}
