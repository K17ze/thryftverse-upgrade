'use client';

/**
 * PulseContextPanel — the desktop (xl+) rail beside the snap feed.
 * TikTok-web/IG-web grammar: the card stays the dominant object on the
 * dark stage while the canvas rail carries what the model honestly
 * resolves — creator identity + follow, caption, the live-auction status
 * line (ticking off the same endsAt as the card), the shoppable
 * attachments, and the real feed queue as "Up next" entries that jump
 * the feed to their slot. There are no comments in the Pulse model, so
 * none are fabricated — the queue is the honest use of the space.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PulseCardModel } from './pulseModel';
import { PULSE_KIND_LABEL, resolvePulseStatus } from './pulseModel';
import { KIND_META } from './PulseCard';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { LiveBadge } from '@/components/live/LiveBadge';
import { formatPrice, timeAgo } from '@/lib/utils/format';

/** Canvas tones for the shared status resolver — the rail sits on the
 *  page canvas, not on media, so default microtype is text-secondary
 *  and the warm tones use the canvas-rated variants. */
const CANVAS_STATUS_TONE = {
  default: 'text-text-secondary',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
} as const;

/** CTA label by destination — card.href is canonical (auction room,
 *  listing, member profile), so the button says where it lands. */
const CTA_LABEL: Record<PulseCardModel['kind'], string> = {
  auction_live: 'Open the auction',
  fresh_drop: 'View listing',
  price_drop: 'View listing',
  creator: 'View profile',
};

/** Secondary line under an up-next row — creator rows name the author;
 *  live lots report the standing bid (no countdown — a queue preview
 *  that can't tick shouldn't print a number that lies); the commerce
 *  kinds carry their kind label and build-time meta. */
function queueMeta(q: PulseCardModel): string {
  if (q.kind === 'creator') {
    return q.creator?.username ? `@${q.creator.username}` : PULSE_KIND_LABEL.creator;
  }
  if (q.kind === 'auction_live') {
    const bid = q.currentBid != null ? ` · ${formatPrice(q.currentBid)}` : '';
    const count = q.bidCount ? ` · ${q.bidCount} ${q.bidCount === 1 ? 'bid' : 'bids'}` : '';
    return `Auction${bid}${count}`;
  }
  return `${PULSE_KIND_LABEL[q.kind]}${q.meta ? ` · ${q.meta}` : ''}`;
}

interface PulseContextPanelProps {
  /** The card under the viewport — undefined only on the end-of-feed
   *  ("all caught up") slide, which owns no context. */
  card: PulseCardModel | undefined;
  /** 1-based post position — rendered as "n / total" in the queue head. */
  position: number;
  total: number;
  /** The real feed slots after the active card (index into the feed). */
  queue: { card: PulseCardModel; index: number }[];
  followed: boolean;
  onToggleFollow: (creatorId: string) => void;
  /** Jump the snap feed to a queue slot. */
  onSelect: (index: number) => void;
  canFollow?: boolean;
}

export function PulseContextPanel({
  card,
  position,
  total,
  queue,
  followed,
  onToggleFollow,
  onSelect,
  canFollow = true,
}: PulseContextPanelProps) {
  const router = useRouter();

  // The rail mirrors the card's countdown — it ticks only while the
  // active card is a live auction (same gate the card applies), off the
  // same endsAt so the two surfaces can never disagree.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (card?.kind !== 'auction_live' || card.endsAt == null) {
      setNow(null);
      return;
    }
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [card]);

  if (!card) {
    // The end-of-feed slide carries the copy; the rail stays quiet.
    return (
      <div className="flex h-full items-center justify-center px-6">
        <p className="text-center text-meta text-text-muted">
          End of this feed
        </p>
      </div>
    );
  }

  const creator = card.creator;
  const status = resolvePulseStatus(card, now);
  const kicker =
    card.kind !== 'creator' && card.kind !== 'auction_live' ? KIND_META[card.kind] : null;

  // The identity row is one link: a real target and the whole identity, the
  // same grammar the rest of the app uses for card links. Its accessible name
  // is built from the strings the row actually shows and then names the
  // destination — a name that *replaces* its visible text ("View @you's
  // profile" over a row reading "@you · 5h ago") is a label/name mismatch and
  // leaves the timestamp unspoken to the very reader it is there for.
  const identityText = creator?.username
    ? `@${creator.username}`
    : card.kind === 'creator'
      ? 'Creator'
      : 'Seller';
  const identityStamp = card.createdAt ? timeAgo(card.createdAt) : PULSE_KIND_LABEL[card.kind];

  const creatorIdentity = (
    <>
      {/* Beside the handle the picture is decoration: `decorative` keeps it out
          of the link's accessible name. */}
      <Avatar src={creator?.avatar} name={creator?.username} size={40} decorative />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-body font-semibold text-text-primary">
          <span className="clamp-1">{identityText}</span>
          {creator?.isVerified ? (
            <Icon name="verified" size={14} filled className="shrink-0 text-text-primary" />
          ) : null}
        </span>
        {/* An accessible name is a flat string: adjacent text runs concatenate
            with nothing between them. Measured on the rendered row the link name
            read "@you5h agoview profile" — a handle fused with a timestamp and
            an action. These separators are real text, so the name reads in the
            order the row looks: handle, then age, then purpose. */}
        {' '}
        <span className="block text-meta text-text-muted">{identityStamp}</span>
      </span>
    </>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {/* Creator + caption */}
      <div className="px-5 pb-5 pt-5">
        <div className="flex items-center gap-3">
          {creator?.username ? (
            /* The link names itself from its own content plus a purpose only
               screen readers hear. An `aria-label` override was measured here
               and axe rejects every shape of it — including one identical to the
               row's text — because the rule compares the name against the text
               actually on screen; naming through the content cannot drift from
               it, and the destination is still announced. */
            <Link
              href={`/u/${creator.username}`}
              className="pressable flex min-w-0 flex-1 items-center gap-3"
            >
              {creatorIdentity}
              {' '}
              <span className="sr-only">view profile</span>
            </Link>
          ) : (
            <span className="flex min-w-0 flex-1 items-center gap-3">
              {creatorIdentity}
            </span>
          )}
          {/* Absence, not a disabled control. Your own post has no follow to
              offer; a greyed pill would claim the action exists and is only
              momentarily unavailable, which is a different fact. The measured
              frame showed that pill. */}
          {canFollow ? (
            <Button
              variant={followed ? 'outline' : 'primary'}
              size="sm"
              aria-pressed={followed}
              onClick={() => onToggleFollow(card.creatorId)}
            >
              {followed ? 'Following' : 'Follow'}
            </Button>
          ) : null}
        </div>

        <div className="mt-4">
          {card.kind === 'creator' ? (
            <p className="text-body font-medium text-text-primary">{card.caption}</p>
          ) : (
            <h2 className="text-section-title font-semibold text-text-primary">
              <Link href={card.href} className="pressable block">{card.caption}</Link>
            </h2>
          )}
          {card.context ? (
            <p className="clamp-1 mt-1 text-meta text-text-secondary">{card.context}</p>
          ) : null}
        </div>

        {/* Status — the live lot's ticking countdown/bid, or the quiet
            kind line (the drop's own meta is only repeated where it adds
            a fact the item rows don't already carry). */}
        {card.kind === 'auction_live' ? (
          <div className="mt-3 flex items-center gap-2">
            {status.running ? <LiveBadge /> : null}
            {status.meta ? (
              <span
                suppressHydrationWarning
                className={`tnum text-caption font-semibold ${CANVAS_STATUS_TONE[status.tone]}`}
              >
                {status.meta}
              </span>
            ) : null}
          </div>
        ) : kicker ? (
          <div className="mt-3 flex items-center gap-1.5">
            <Icon name={kicker.icon} size={14} className="text-text-muted" />
            <span className="text-caption text-text-secondary">
              {kicker.label}
              <span suppressHydrationWarning>
                {card.kind === 'price_drop' && status.meta ? ` · ${status.meta}` : ''}
              </span>
            </span>
          </div>
        ) : null}

        {/* The card's canonical action — it earns the brand fill. */}
        <Button
          variant="primary"
          size="md"
          fullWidth
          className="mt-4"
          onClick={() => router.push(card.href)}
        >
          {CTA_LABEL[card.kind]}
        </Button>
      </div>

      {/* Shoppable attachments — the card's chips as full rows; the same
          resolved items, the same /item destination. */}
      {card.items.length > 0 ? (
        <section className="border-t border-border-subtle px-5 py-4">
          <h2 className="text-label tracking-label text-text-muted">In this post</h2>
          <ul className="-mx-2 mt-2">
            {card.items.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/item/${item.id}`}
                  className="pressable flex items-center gap-3 rounded-md px-2 py-2 hover:bg-row active:bg-row-pressed"
                  aria-label={`View ${item.title} — ${formatPrice(item.price)}`}
                >
                  <AppImage
                    src={item.image}
                    alt=""
                    sizes="40px"
                    className="h-10 w-10 shrink-0 rounded-md"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="clamp-1 text-caption font-medium text-text-primary">
                      {item.title}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-caption font-semibold text-text-primary">
                    {formatPrice(item.price)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Up next — the real slots after the active card. Pressing a row
          scrolls the snap feed to that card; nothing here navigates away
          from Pulse. */}
      {queue.length > 0 ? (
        <section className="border-t border-border-subtle px-5 py-4">
          <div className="flex items-baseline justify-between">
            <h2 className="text-label tracking-label text-text-muted">Up next</h2>
            <span className="tnum text-meta text-text-muted">
              {position} / {total}
            </span>
          </div>
          <ul className="-mx-2 mt-2">
            {queue.map(({ card: q, index }) => (
              <li key={q.id}>
                <button
                  type="button"
                  onClick={() => onSelect(index)}
                  className="pressable flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-row active:bg-row-pressed"
                >
                  <AppImage
                    src={q.mediaUri}
                    alt=""
                    sizes="40px"
                    className="h-14 w-10 shrink-0 rounded-md"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="clamp-1 text-caption font-medium text-text-primary">
                      {q.caption}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-meta text-text-muted">
                      <span className="clamp-1">{queueMeta(q)}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
