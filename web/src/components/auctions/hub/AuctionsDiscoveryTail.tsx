'use client';

/**
 * AuctionsDiscoveryTail — the server-authored discovery sections under
 * the board (native DiscoverySections parity): a Categories world rail
 * and a compact Results ledger. Both suppress while a filter is active —
 * the native `isBrowsing` gate — and a world taps through to the same
 * category filter the facet chips drive, so the rail never claims a
 * destination the board can't show.
 */

import { AppImage } from '@/components/ui/AppImage';
import { ModuleSection } from '@/components/home/modules/ModuleSection';
import { Rail } from '@/components/ui/Rail';
import { AuctionResultRow } from '@/components/auctions';
import type { AuctionCategoryWorld } from '@/lib/api/services/auctions';
import type { AuctionViewModel, MyBidStatus } from '@/lib/contracts/auction';

export function AuctionsDiscoveryTail({
  worlds,
  onSelectCategory,
  results,
  viewerStatus,
  onShowAllResults,
}: {
  worlds: AuctionCategoryWorld[];
  /** Applies the category filter — the world never navigates away from
   *  the board it describes. */
  onSelectCategory: (categoryKey: string) => void;
  /** Compact ledger of the last closed runs — live mode reads the
   *  server's authored list, fixture derives ended rows off the board. */
  results: AuctionViewModel[];
  viewerStatus: Map<string, MyBidStatus>;
  /** Jumps the scope tabs to the full results board. */
  onShowAllResults: () => void;
}) {
  return (
    <>
      {worlds.length > 0 ? (
        <ModuleSection title="Categories">
          <Rail label="Auction categories">
            {worlds.map((world) => (
              /* listitem wraps the button — the role on the control
                 itself would strip its implicit role (see EntryBand). */
              <div key={world.categoryKey} role="listitem" className="w-40 shrink-0 snap-start sm:w-48">
                <button
                  type="button"
                  onClick={() => onSelectCategory(world.categoryKey)}
                  // The tile prints the category name and its live count; that
                  // text is the button's name. The composed
                  // "{name} — {n} auctions" label said the same thing in a
                  // different order, which axe reads as a WCAG 2.4.4 mismatch.
                  className="pressable group block w-full"
                >
                  {/* Bare media + canvas meta — the board's own tile
                      grammar; no scrim label over the cover. */}
                  <span className="relative block h-24 w-full overflow-hidden rounded-lg bg-surface-alt sm:h-28">
                    {world.representativeImageUrl ? (
                      <AppImage
                        src={world.representativeImageUrl}
                        alt=""
                        fill
                        sizes="(max-width: 640px) 160px, 192px"
                        className="h-full w-full media-zoom"
                      />
                    ) : null}
                  </span>
                  <span className="mt-1.5 block px-0.5">
                    <span className="clamp-1 block text-caption font-semibold text-text-primary">
                      {world.displayName}
                    </span>
                    {world.availableCount ? (
                      <span className="tnum mt-0.5 block text-meta text-text-muted">
                        {world.availableCount} auction{world.availableCount === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </span>
                </button>
              </div>
            ))}
          </Rail>
        </ModuleSection>
      ) : null}

      {results.length > 0 ? (
        <ModuleSection
          title="Results"
          action={{ label: 'See all', onClick: onShowAllResults }}
        >
          <ul className="divide-y divide-border-subtle border-y border-border-subtle">
            {results.map((auction) => (
              <AuctionResultRow
                key={auction.id}
                auction={auction}
                viewerStatus={viewerStatus.get(auction.id)}
              />
            ))}
          </ul>
        </ModuleSection>
      ) : null}
    </>
  );
}
