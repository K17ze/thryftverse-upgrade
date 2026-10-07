'use client';

/**
 * LiveNowCard — the dominant object on the live surface. Bare media
 * carries only the status chrome it earns (LIVE badge + viewer count);
 * the copy lockup sits in flow under the media below sm and floats as a
 * flat bordered panel on the media's leading edge from sm up — the
 * auctions lead grammar, so one hero idiom fronts both surfaces.
 * Two grammars: hero (first live) and rail card.
 */

import type { LiveSession } from '@/lib/data/fixtures-media';
import { hostTierLabel, liveSellerOf } from './useLiveSessions';
import { useSessionPins } from './livePins';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { LiveBadge } from './LiveBadge';
import { DATA_MODE } from '@/lib/api/client';
import { listingById } from '@/lib/data/fixtures';
import { getListingCoverUri } from '@/lib/utils/media';
import { formatCount, formatPrice } from '@/lib/utils/format';

interface LiveNowCardProps {
  session: LiveSession;
  onWatch: (session: LiveSession) => void;
  /** hero = full-width dominant media; card = rail/grid companion. */
  variant?: 'hero' | 'card';
}

export function LiveNowCard({ session, onWatch, variant = 'card' }: LiveNowCardProps) {
  const seller = liveSellerOf(session);
  const hero = variant === 'hero';

  // The lot on the table — fixture sessions resolve the first pinned
  // listing (the shared pins store; live mode has no pins endpoint and
  // carries currentItemTitle/currentBid on the session instead).
  const pinIds = useSessionPins(session.id);
  const onTable =
    hero && DATA_MODE !== 'live' && pinIds.length > 0
      ? listingById(pinIds[0]) ?? null
      : null;

  const lockup = (
    <div
      className={`mt-3 ${
        hero
          ? 'sm:absolute sm:left-4 sm:top-1/2 sm:mt-0 sm:w-80 sm:max-w-[calc(100%-2rem)] sm:-translate-y-1/2 sm:rounded-lg sm:border sm:border-border-subtle sm:bg-surface-elevated sm:p-5'
          : ''
      }`}
    >
      <div className="flex items-center gap-2">
        <Avatar src={seller?.avatar} name={seller?.username} size={26} />
        <span className="text-body font-semibold text-text-primary">
          @{seller?.username ?? 'seller'}
        </span>
        {seller?.isVerified ? (
          <Icon name="verified" size={14} className="text-text-primary" filled />
        ) : null}
        {/* Seller trust — fixture rows carry the User's rating; live
            rooms project hostRating/hostReviewCount (wave-38-B) — same
            render path either way, absent fields simply don't render. */}
        {seller?.rating != null ? (
          <span className="tnum flex shrink-0 items-center gap-0.5 text-meta text-text-muted">
            <Icon name="star" size={12} className="text-rating-star" filled />
            {seller.rating.toFixed(1)}
            {seller.reviewCount != null ? ` (${formatCount(seller.reviewCount)})` : ''}
          </span>
        ) : null}
        {/* Programme tier — real only when the room projects hostTier
            (an active seller_trust_evidence claim). Never fabricated. */}
        {seller?.tier ? (
          <span className="clamp-1 min-w-0 shrink text-meta text-text-muted">
            · {hostTierLabel(seller.tier)}
          </span>
        ) : null}
        {/* Category context — real session field; live-mode rooms
            carry none, so it simply doesn't render there. */}
        {session.category ? (
          <span className="clamp-1 min-w-0 text-meta text-text-muted">
            · {session.category}
          </span>
        ) : null}
      </div>
      <h3
        className={`clamp-2 mt-2 font-semibold text-text-primary ${
          hero ? 'text-item-title sm:text-section-title' : 'text-body-emphasis'
        }`}
      >
        {session.title}
      </h3>
      {/* What's selling — the first pin is the lot on the table
          (fixture shows); a plain media row inside the lockup, not a
          boxed card on the media. */}
      {onTable ? (
        <span className="mt-3 flex w-fit max-w-full items-center gap-2.5 border-t border-border-subtle pt-3">
          <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-sm bg-surface-alt">
            <AppImage
              src={getListingCoverUri(onTable.images)}
              alt=""
              fill
              sizes="36px"
              className="h-full w-full"
            />
          </span>
          <span className="min-w-0">
            <span className="block text-label tracking-label text-text-muted">
              On the table
            </span>
            <span className="clamp-1 block text-caption font-medium text-text-primary">
              {onTable.title}
              {' · '}
              <span className="tnum font-semibold">{formatPrice(onTable.price)}</span>
            </span>
          </span>
        </span>
      ) : null}
      {/* Live-mode contract fields — render only when the backend
          reports a lot under the hammer (mobile bidRow parity). */}
      {session.currentBid != null ? (
        <span className="mt-2 flex items-baseline justify-between gap-3">
          <span className="clamp-1 text-meta text-text-muted">
            {session.currentItemTitle ?? 'Current bid'}
          </span>
          <span className="tnum shrink-0 text-body-emphasis font-semibold text-text-primary">
            {formatPrice(session.currentBid)}
          </span>
        </span>
      ) : null}
      <span
        className={`pressable mt-3.5 inline-flex items-center gap-1.5 rounded-md bg-brand font-semibold text-text-inverse group-hover:bg-brand-pressed ${
          hero ? 'h-11 px-6 text-body-emphasis sm:mt-4' : 'h-9 px-4 text-caption'
        }`}
      >
        <Icon name="play" filled size={hero ? 16 : 14} />
        Watch
      </span>
    </div>
  );

  return (
    <article className={hero ? '' : 'w-70 shrink-0 sm:w-80'}>
      <button
        type="button"
        onClick={() => onWatch(session)}
        aria-label={`Watch ${seller?.username ?? 'seller'} live — ${session.title}`}
        className="pressable group block w-full text-left"
      >
        <div
          className={`relative w-full ${
            // Hero sits in a ~8/13 column at lg (dock beside it), full
            // width below — broadcast aspect in the split, capped so a
            // dockless hero never eats the viewport.
            hero ? 'sm:relative' : ''
          }`}
        >
          <div
            className={`relative w-full overflow-hidden rounded-xl bg-surface-alt ${
              hero ? 'aspect-landscape sm:aspect-video lg:max-h-140' : 'aspect-landscape'
            }`}
          >
            <AppImage
              src={session.coverUri}
              alt={session.title}
              fill
              priority={hero}
              className="h-full w-full"
              sizes={hero ? '(max-width: 1024px) 100vw, 62vw' : '320px'}
            />

            {/* Top chrome — badge + viewers, the only overlay the media
                earns: both are live status. */}
            <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3 sm:p-4">
              <LiveBadge />
              {session.viewers != null ? (
                <MediaBadge icon="eye" className="tnum">
                  {formatCount(session.viewers)}
                </MediaBadge>
              ) : null}
            </div>
          </div>
          {/* The lockup — in flow under the media; on the hero it floats
              as a flat panel on the leading edge from sm up. */}
          {lockup}
        </div>
      </button>
    </article>
  );
}
