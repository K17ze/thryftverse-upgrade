'use client';

/**
 * ReplayItems — "From this show", the shoppable half of a replay. The
 * show's lots are the commerce residue a VOD leaves behind: unsold
 * pieces still resolve to their listing and keep the bag action,
 * hammered ones keep the Sold state and the price they went for.
 *
 * Live mode reads the real lot queue once (ended shows don't move, so
 * nothing polls). Fixture mode resolves the session's pinned listings —
 * the same catalogue ids the overlay rail uses. Nothing renders when
 * the show had no shoppable lots.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { DATA_MODE } from '@/lib/api/client';
import * as liveService from '@/lib/api/services/live';
import { listingById } from '@/lib/data/fixtures';
import { useSessionPins } from '@/components/live/livePins';
import { AppImage } from '@/components/ui/AppImage';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

interface ReplayItem {
  id: string;
  title: string;
  price: number;
  image: string;
  sold: boolean;
}

export function ReplayItems({ session }: { session: LiveSession }) {
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const hydrated = useHydrated();
  const bag = useStore((s) => s.bag);
  const addToBag = useStore((s) => s.addToBag);

  const { data: lots } = useQuery({
    queryKey: ['live-lots', session.id],
    enabled: DATA_MODE === 'live' && session.status === 'ended',
    queryFn: ({ signal }) => liveService.fetchSessionLots(session.id, signal),
  });
  const pinIds = useSessionPins(session.id);

  let items: ReplayItem[] = [];
  if (DATA_MODE === 'live') {
    const settled = lots ?? [];
    items = [
      // Still-purchasable first, hammered lots trailing.
      ...settled.filter((lot) => lot.status !== 'sold'),
      ...settled.filter((lot) => lot.status === 'sold'),
    ].map((lot) => ({
      id: lot.listingId,
      title: lot.title || `Lot ${lot.lotNumber}`,
      price: lot.highBid > 0 ? lot.highBid : lot.startPrice,
      image: lot.imageUrl,
      sold: lot.status === 'sold',
    }));
  } else {
    items = pinIds
      .map((id) => listingById(id))
      .filter((l): l is NonNullable<typeof l> => l != null)
      .map((l) => ({
        id: l.id,
        title: l.title,
        price: l.price,
        image: getListingCoverUri(l.images),
        sold: l.isSold === true || l.status === 'sold',
      }));
  }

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
    <section aria-label="From this show" className="mt-8">
      <h2 className="text-section-title font-semibold text-text-primary">
        From this show
      </h2>
      <ul className="mt-2 divide-y divide-border-subtle border-y border-border-subtle">
        {items.map((item) => {
          const inBag = hydrated && bag.some((b) => b.listingId === item.id);
          return (
            <li key={item.id} className="flex items-center gap-3 py-2.5">
              <Link
                href={`/item/${item.id}`}
                aria-label={`${item.title} — ${formatPrice(item.price)}${item.sold ? ' — sold' : ''}`}
                className="pressable -mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1 hover:bg-row"
              >
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                  <AppImage
                    src={item.image}
                    alt=""
                    fill
                    sizes="56px"
                    className="h-full w-full"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="clamp-1 block text-body-emphasis text-text-primary">
                    {item.title}
                  </span>
                  <span className="tnum mt-0.5 block text-meta text-text-muted">
                    {item.sold ? `Sold for ${formatPrice(item.price)}` : formatPrice(item.price)}
                  </span>
                </span>
              </Link>
              {item.sold ? (
                <span className="shrink-0 text-meta font-semibold text-text-muted">
                  Sold
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onBag(item.id, inBag)}
                  aria-label={
                    inBag
                      ? `${item.title} is in your bag — view bag`
                      : `Add ${item.title} to bag`
                  }
                  className={`pressable h-9 shrink-0 rounded-md px-3.5 text-caption font-semibold ${
                    inBag
                      ? 'border border-border bg-transparent text-text-primary'
                      : 'bg-brand text-text-inverse hover:bg-brand-pressed'
                  }`}
                >
                  {inBag ? 'In bag' : 'Bag'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {wall}
    </section>
  );
}
