'use client';

/**
 * ReplayItems — "From this show", the shoppable half of a replay. The
 * show's lots are the commerce residue a VOD leaves behind: unsold
 * pieces still resolve to their listing and keep the bag action,
 * hammered ones keep the Sold state and the price they went for — and
 * each lot states its OWN clip egress (migration 353): a confirmed clip
 * plays on the stage above (chapter mode), a pending egress says
 * "Clip processing" inert, a failed one says "Clip unavailable" inert —
 * never a dead player.
 *
 * Live mode reads the real lot queue through the page's workflow (the
 * same read the chapter selection derives from); fixture mode resolves
 * the session's pinned listings — the same catalogue ids the overlay
 * rail uses, with no clip facts (fail-closed: no egress data, no clip
 * line). Nothing renders when the show had no shoppable lots or the
 * read failed — the replay itself stays primary.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { DATA_MODE } from '@/lib/api/client';
import type * as liveService from '@/lib/api/services/live';
import { listingById } from '@/lib/data/fixtures';
import { useSessionPins } from '@/components/live/livePins';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

interface ReplayItem {
  listingId: string;
  /** The live_lots aggregate id — the clip action's identity (null on
   *  fixture rows, which carry no lot engine). */
  lotId: string | null;
  title: string;
  price: number;
  image: string;
  sold: boolean;
  /** The lot's clip state, as the read stated it. Null = no clip line
   *  ('none', an unadmitted status, or no egress data at all). */
  clip: { playable: boolean; label: string } | null;
}

/** The honest egress grammar — only a webhook-confirmed URL is playable;
 *  'recording' states the pending, 'failed' the terminal failure; the
 *  terminal states are written only by the verified egress_ended webhook,
 *  so nothing here infers one from the lot's status. */
function clipStateOf(lot: liveService.LiveLot): { playable: boolean; label: string } | null {
  if (lot.clipEgressStatus === 'ended' && lot.clipUrl) {
    return { playable: true, label: 'Play clip' };
  }
  if (lot.clipEgressStatus === 'recording') {
    return { playable: false, label: 'Clip processing' };
  }
  if (lot.clipEgressStatus === 'failed') {
    return { playable: false, label: 'Clip unavailable' };
  }
  return null;
}

export function ReplayItems({
  session,
  lots,
  playingLotId,
  onPlayClip,
}: {
  session: LiveSession;
  /** The show's lot queue (live mode) — undefined while the read is in
   *  flight or failed; the section omits itself either way it lands. */
  lots: liveService.LiveLot[] | undefined;
  /** The lot whose clip is on the stage — its row reads "Playing clip". */
  playingLotId: string | null;
  onPlayClip: (lotId: string) => void;
}) {
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const hydrated = useHydrated();
  const bag = useStore((s) => s.bag);
  const addToBag = useStore((s) => s.addToBag);
  const pinIds = useSessionPins(session.id);

  let items: ReplayItem[] = [];
  if (DATA_MODE === 'live') {
    const settled = lots ?? [];
    items = [
      // Still-purchasable first, hammered lots trailing.
      ...settled.filter((lot) => lot.status !== 'sold'),
      ...settled.filter((lot) => lot.status === 'sold'),
    ].map((lot) => ({
      listingId: lot.listingId,
      lotId: lot.id,
      title: lot.title || `Lot ${lot.lotNumber}`,
      price: lot.highBid > 0 ? lot.highBid : lot.startPrice,
      image: lot.imageUrl,
      sold: lot.status === 'sold',
      clip: clipStateOf(lot),
    }));
  } else {
    items = pinIds
      .map((id) => listingById(id))
      .filter((l): l is NonNullable<typeof l> => l != null)
      .map((l) => ({
        listingId: l.id,
        lotId: null,
        title: l.title,
        price: l.price,
        image: getListingCoverUri(l.images),
        sold: l.isSold === true || l.status === 'sold',
        clip: null,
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
          const inBag = hydrated && bag.some((b) => b.listingId === item.listingId);
          const playing = item.lotId != null && item.lotId === playingLotId;
          return (
            <li key={item.listingId} className="flex items-center gap-3 py-2.5">
              <Link
                href={`/item/${item.listingId}`}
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
                  <span className="clamp-1 block text-body text-text-primary">
                    {item.title}
                  </span>
                  <span className="tnum mt-0.5 block text-meta text-text-muted">
                    {item.sold ? `Sold for ${formatPrice(item.price)}` : formatPrice(item.price)}
                  </span>
                </span>
              </Link>
              {/* The lot's clip state — confirmed clips play on the stage;
                  pending and failed states are honest inert lines, never
                  a player that doesn't exist. No clip facts (fixture
                  rows, 'none', an unadmitted status) render nothing. */}
              {item.clip != null && item.lotId != null ? (
                item.clip.playable ? (
                  <button
                    type="button"
                    onClick={() => onPlayClip(item.lotId as string)}
                    aria-pressed={playing}
                    aria-label={
                      playing
                        ? `${item.title} clip is playing on the stage`
                        : `Play ${item.title}'s clip on the stage`
                    }
                    className={`pressable inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-caption font-semibold ${
                      playing
                        ? 'text-brand'
                        : 'border border-border text-text-primary hover:border-text-muted'
                    }`}
                  >
                    <Icon name="play" size={14} />
                    {playing ? 'Playing clip' : 'Play clip'}
                  </button>
                ) : (
                  <span className="shrink-0 text-meta text-text-muted">
                    {item.clip.label}
                  </span>
                )
              ) : null}
              {item.sold ? (
                <span className="shrink-0 text-meta font-semibold text-text-muted">
                  Sold
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onBag(item.listingId, inBag)}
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