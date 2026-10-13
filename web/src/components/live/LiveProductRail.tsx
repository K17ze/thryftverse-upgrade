'use client';

/**
 * LiveProductRail — the pinned product strip at the bottom of the viewer.
 * Each card resolves a real listing (thumb → /item/[id]) and carries the
 * "Bag" quick-add writing to the persisted bag store. The first card is
 * the lot currently on the table (pin mark on the thumb); sold pieces say
 * so instead of faking a CTA. One contained panel per card — the only
 * surface chrome on the stage.
 */

import Link from 'next/link';
import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { DATA_MODE } from '@/lib/api/client';
import { listingById } from '@/lib/data/fixtures';
import { useSessionPins } from './livePins';
import { useLiveLots } from './useLiveLots';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

interface LiveProductRailProps {
  session: LiveSession;
}

interface RailItem {
  id: string;
  title: string;
  price: number;
  image: string;
  sold: boolean;
}

export function LiveProductRail({ session }: LiveProductRailProps) {
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const hydrated = useHydrated();
  const bag = useStore((s) => s.bag);
  const addToBag = useStore((s) => s.addToBag);

  // Live: the lot engine is the pinned-product source — the lot on the
  // table first (pin mark), then the run-of-show queue, then sold lots
  // keeping their "Sold" state. Replays stay shoppable: the settled
  // queue loads once (unsold first, sold last) so an item that never
  // hammered still carries its bag action into the replay.
  // Fixture: the shared pins store, whose ids resolve against the
  // bundled catalogue.
  const lots = useLiveLots(
    session.id,
    session.status === 'live' ? 'live' : session.status === 'ended' ? 'ended' : false,
  );
  const pinIds = useSessionPins(session.id);

  const items: RailItem[] = useMemo(() => {
    if (DATA_MODE === 'live') {
      const ordered =
        session.status === 'ended'
          ? [
              // Replay order: still-purchasable lots first, the hammered
              // ones trailing with their Sold state.
              ...[...lots.queue, ...lots.settled].filter(
                (lot) => lot.status !== 'sold',
              ),
              ...lots.settled.filter((lot) => lot.status === 'sold'),
            ]
          : [
              ...(lots.currentLot ? [lots.currentLot] : []),
              ...lots.queue,
              ...lots.settled.filter((lot) => lot.status === 'sold'),
            ];
      return ordered.map((lot) => ({
        id: lot.listingId,
        title: lot.title,
        price: lot.highBid > 0 ? lot.highBid : lot.startPrice,
        image: lot.imageUrl,
        sold: lot.status === 'sold',
      }));
    }
    return pinIds
      .map((id) => listingById(id))
      .filter((l): l is NonNullable<typeof l> => l != null)
      .map((l) => ({
        id: l.id,
        title: l.title,
        price: l.price,
        image: getListingCoverUri(l.images),
        sold: l.isSold === true || l.status === 'sold',
      }));
  }, [lots.currentLot, lots.queue, lots.settled, pinIds, session.status]);

  if (items.length === 0) return null;

  const onBag = (id: string, inBag: boolean) => {
    if (inBag) {
      router.push('/bag');
      return;
    }
    if (!requireAuth('purchase')) return;
    addToBag(id);
    show('Added to bag', 'success');
  };

  return (
    <Rail
      label="Featured in this show"
      count={items.length}
      scrollerClassName="gap-2 pb-0.5"
    >
      {items.map((l, i) => {
        const sold = l.sold;
        const inBag = hydrated && bag.some((b) => b.listingId === l.id);
        return (
          <div
            key={l.id}
            role="listitem"
            className="flex w-60 shrink-0 items-center gap-2.5 rounded-lg bg-overlay/90 p-2 sm:w-63"
          >
            {/* Name from content — title + price are the visible text;
                an em-dash-joined label fails label-content-name-mismatch. */}
            <Link
              href={`/item/${l.id}`}
              className="pressable flex min-w-0 flex-1 items-center gap-2.5"
            >
              <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-scrim-text-primary/10">
                <AppImage
                  src={l.image}
                  alt=""
                  fill
                  sizes="48px"
                  className="h-full w-full"
                />
                {i === 0 && session.status === 'live' ? (
                  <span
                    className="absolute left-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-sm bg-overlay text-scrim-text-primary"
                    title="Pinned now"
                  >
                    <Icon name="pin" filled size={12} />
                  </span>
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="clamp-1 block text-caption font-medium text-scrim-text-primary">
                  {l.title}
                </span>
                <span className="tnum mt-0.5 block text-caption font-semibold text-scrim-text-primary">
                  {formatPrice(l.price)}
                </span>
              </span>
            </Link>
            {sold ? (
              <span className="shrink-0 rounded-md bg-scrim-text-primary/10 px-2 py-1.5 text-meta font-semibold text-scrim-text-tertiary">
                Sold
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onBag(l.id, inBag)}
                aria-label={
                  inBag ? `${l.title} is in your bag — view bag` : `Add ${l.title} to bag`
                }
                className={`pressable h-8 shrink-0 rounded-md px-2.5 text-caption font-semibold ${
                  inBag
                    ? 'bg-scrim-text-primary/15 text-scrim-text-primary'
                    : 'bg-scrim-text-primary text-scrim-ink'
                }`}
              >
                {inBag ? 'In bag' : 'Bag'}
              </button>
            )}
          </div>
        );
      })}
      {wall}
    </Rail>
  );
}
