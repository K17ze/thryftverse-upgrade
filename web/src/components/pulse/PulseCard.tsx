'use client';

/**
 * PulseCard — one full-bleed slide in the Pulse snap feed.
 * Media fills the card; creator row rides the top scrim, caption and
 * shoppable chips the bottom, and the like/save/share rail sits on the
 * right edge — the short-form grammar, kept chrome-free (glyph scrims,
 * no persistent icon chrome). Commerce kinds are a listing, so like →
 * wishlist and save → saved on the subject item — the same favourites
 * contract as ProductTile; guests hit the SignupWall. Creator posts are
 * not listings and have no post-like store, so their like count renders
 * as a read-only stat rather than corrupting another store.
 * Commerce kinds deep-link to their canonical surface (auction room,
 * listing) through the kind chip and caption — same destinations the
 * mobile event rows route to.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LiveBadge } from '@/components/live/LiveBadge';
import type { PulseCardModel, PulseKind } from './pulseModel';
import { PULSE_KIND_LABEL, resolvePulseStatus } from './pulseModel';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { useToast } from '@/components/ui/Toast';
import type { SignupAction } from '@/components/auth/SignupWall';
import { formatCount, formatPrice, timeAgo } from '@/lib/utils/format';

/** Kind chips — mirrors the mobile icon/accent map (flame, bag, trending).
 *  auction_live doesn't appear here: it carries the real LIVE badge —
 *  the same red presence chip the live hub stamps on streaming rooms.
 *  Exported for the desktop context rail, which reuses the icon/label
 *  (the `tone` is scrim-specific — the rail maps its own canvas tones). */
export const KIND_META: Record<
  Exclude<PulseKind, 'creator' | 'auction_live'>,
  { label: string; icon: AppIconName; tone: string }
> = {
  fresh_drop: { label: PULSE_KIND_LABEL.fresh_drop, icon: 'bag', tone: 'text-scrim-text-primary' },
  price_drop: { label: PULSE_KIND_LABEL.price_drop, icon: 'offer', tone: 'text-warning' },
};

/** Scrim tones for the shared status resolver — on-media microtype only
 *  has the two scrim text steps plus the semantic accents. */
const SCRIM_STATUS_TONE = {
  default: 'text-scrim-text-secondary',
  warning: 'text-warning',
  danger: 'text-danger-text',
} as const;

interface PulseCardProps {
  card: PulseCardModel;
  priority?: boolean;
  /** Position in the feed — aria-posinset/aria-setsize on the article so
   *  the role="feed" container reports real list semantics. */
  position?: number;
  total?: number;
  /** Only the on-screen card ticks its countdown — parked cards would
   *  run a 1s interval for nobody. */
  active?: boolean;
  /** Creator ids the session is following — lifted to the feed so the
   *  same seller stays in sync across cards. */
  followed: boolean;
  onToggleFollow: (creatorId: string) => void;
  requireAuth: (action: SignupAction) => boolean;
  desktopDetails?: boolean;
  canFollow?: boolean;
}

export function PulseCard({ card, priority, position, total, active = true, followed, onToggleFollow, requireAuth, desktopDetails = false, canFollow = true }: PulseCardProps) {
  const { show } = useToast();
  const creator = card.creator;

  const hydrated = useHydrated();
  // Commerce cards are about one listing — the heart favourites that
  // listing (wishlist is the like semantic everywhere else). Creator
  // posts have no likeable listing subject and no post-likes store.
  const likeItemId = card.kind === 'creator' ? null : (card.itemIds[0] ?? null);
  const wishlisted = useStore((s) =>
    likeItemId !== null ? s.wishlist.includes(likeItemId) : false,
  );
  const toggleWishlist = useStore((s) => s.toggleWishlist);
  // Save writes the card's lead item — `saved` resolves as listings on
  // /saved, so a card-level id would be a dead write there. Posts with
  // no shoppable attachment simply don't offer the control.
  const saveId = card.itemIds[0] ?? null;
  const savedStore = useStore((s) => (saveId !== null ? s.saved.includes(saveId) : false));
  const toggleSaved = useStore((s) => s.toggleSaved);
  const liked = hydrated && wishlisted;
  const saved = hydrated && savedStore;
  // Absent count stays absent — a card whose source carries no like
  // metric (live auction rows) shows the heart without a number rather
  // than a fabricated "0".
  const likeCount = card.likeCount ?? null;

  const items = card.items ?? [];

  const kicker =
    card.kind !== 'creator' && card.kind !== 'auction_live' ? KIND_META[card.kind] : null;

  // Live auction countdown — ticks against the card's real endsAt so the
  // "Ends in" line stays true while the card is on screen (the built
  // `meta` string is only the pre-tick first paint).
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (card.kind !== 'auction_live' || card.endsAt == null || !active) return;
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [card.kind, card.endsAt, active]);

  // Shared status resolution (model owns the string + semantic tone) —
  // the desktop context rail ticks the same line off the same endsAt, so
  // the two surfaces can never disagree about whether a lot is running.
  // The LIVE signal rides the chip only while the auction is actually
  // running — an ended lot reports "Auction ended" instead of wearing a
  // red presence chip that lies.
  const status = resolvePulseStatus(card, now);
  const meta = status.meta;
  const metaTone = SCRIM_STATUS_TONE[status.tone];
  const auctionRunning = status.running;

  const handleLike = () => {
    if (likeItemId === null) return;
    if (!requireAuth('save_item')) return;
    const adding = !liked;
    void toggleWishlist(likeItemId).then((ok) => {
      if (ok) {
        if (adding) show('Added to wishlist', 'success');
      } else {
        show('Couldn’t sync — your wishlist was restored', 'error');
      }
    });
  };
  const handleSave = () => {
    if (saveId === null) return;
    if (!requireAuth('save_item')) return;
    const removing = saved;
    void toggleSaved(saveId).then((ok) => {
      show(
        ok ? (removing ? 'Removed from saved' : 'Saved') : 'Couldn’t sync — saved items restored',
        ok ? 'info' : 'error',
      );
    });
  };
  // Creator identity — shared between the profile link (creator resolved)
  // and the inert row below; the fields stay optional-chained either way.
  // The link's accessible name carries the row's own visible text before it
  // names the destination: a name that replaces what is on screen ("View
  // @you's profile" over a row reading "@you · 5h ago") is a label/name
  // mismatch, and it drops the timestamp for the reader who cannot see it.
  const identityText = creator?.username
    ? `@${creator.username}`
    : card.kind === 'creator'
      ? 'Creator'
      : 'Seller';
  const identityStamp = card.createdAt ? timeAgo(card.createdAt) : null;
  const creatorIdentity = (
    <>
      {/* Beside the handle the picture is decoration: `decorative` keeps it out
          of the link's accessible name. */}
      <Avatar src={creator?.avatar} name={creator?.username} size={36} ring decorative />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-body font-semibold text-scrim-text-primary">
          <span className="clamp-1">{identityText}</span>
          {creator?.isVerified ? (
            <Icon name="verified" size={14} className="shrink-0 text-scrim-text-primary" filled />
          ) : null}
        </span>
        {/* Real separators in the name: the flat string would otherwise read
            "@you5h ago", fusing a handle with a timestamp. */}
        {' '}
        {identityStamp ? (
          <span className="block text-meta text-scrim-text-secondary">{identityStamp}</span>
        ) : null}
      </span>
    </>
  );

  const handleShare = async () => {
    const url = `${window.location.origin}${card.href}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: card.caption, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        // Unsupported sharing can still offer a real clipboard fallback.
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show('Link copied', 'success');
    } catch {
      show('Could not copy link', 'error');
    }
  };

  return (
    <article
      className="relative h-full w-full overflow-hidden bg-surface-alt md:rounded-xl lg:bg-transparent lg:overflow-visible"
      aria-label={card.caption}
      tabIndex={-1}
      aria-posinset={position}
      aria-setsize={total}
    >
      {/* The source hint describes the frame the media actually occupies: the
          stage sizes the subject between 420 and 624 CSS px at `lg` because it
          follows the canvas, so a 480px hint asks the CDN for a source that is
          soft at 1440 and above. */}
      <AppImage
        src={card.mediaUri}
        alt={card.caption}
        fill
        priority={priority}
        focalPoint={{ x: 0.5, y: 0.35 }}
        fit={desktopDetails ? 'contain' : 'cover'}
        className="h-full w-full lg:rounded-xl"
        sizes="(min-width: 1536px) 640px, (min-width: 1024px) 580px, (max-width: 768px) 100vw, 430px"
      />

      {/* Top scrim — creator row + kind chip */}
      <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-media-overlay-scrim to-transparent px-4 pb-14 pt-4 lg:hidden">
        <div className="pointer-events-auto flex items-center gap-2.5">
          {creator?.username ? (
            /* Named by its own content plus a screen-reader-only purpose — the
               same resolution as the details rail; an `aria-label` override
               over a row that carries its own text is what the accessibility
               gate reports as a name/label mismatch. */
            <Link href={`/u/${creator.username}`} className="pressable flex min-w-0 flex-1 items-center gap-2.5">
              {creatorIdentity}
              {' '}
              <span className="sr-only">view profile</span>
            </Link>
          ) : (
            // Source rows can resolve without a creator record — the row
            // goes inert rather than wearing a dead '#' anchor.
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              {creatorIdentity}
            </span>
          )}
          {/* Follow — a text-weight cue riding the creator row, not a
              white pill stamped on media (the short-form grammar is a
              quiet follow, like TikTok's +follow beside the handle).
              Transparent 44px target; legibility via drop-scrim.
              Omitted when the action does not exist for this card. */}
          {canFollow ? (
            <button
              type="button"
              onClick={() => onToggleFollow(card.creatorId)}
              aria-pressed={followed}
              className={`pressable -mr-1 flex h-11 shrink-0 items-center px-1 text-caption font-semibold drop-scrim ${
                followed ? 'text-scrim-text-secondary' : 'text-scrim-text-primary'
              }`}
            >
              {followed ? 'Following' : 'Follow'}
            </button>
          ) : null}
        </div>

        {/* Live-auction status rides ONE compact chip beside the product
            chip below — not a triple-duty pill up here repeating state,
            countdown and bid against the caption. */}
        {kicker ? (
          <Link
            href={card.href}
            className="pressable pointer-events-auto mt-3 inline-flex items-center gap-1.5 rounded-md bg-overlay px-3 py-1.5"
          >
            <Icon name={kicker.icon} size={14} className={kicker.tone} />
            <span className="text-label text-scrim-text-primary">
              {kicker.label}
            </span>
            {meta ? (
              <span suppressHydrationWarning className={`tnum text-meta ${metaTone}`}>
                · {meta}
              </span>
            ) : null}
          </Link>
        ) : null}
      </div>

      {/* Right rail — like, save, share. 44px targets, glyph scrims. */}
      <div className="absolute bottom-6 right-1.5 flex flex-col items-center gap-0.5 lg:bottom-auto lg:right-[var(--pulse-action-inset)] lg:top-1/2 lg:-translate-y-1/2">
        {likeItemId !== null ? (
          <span className="flex flex-col items-center">
            <button
              type="button"
              onClick={handleLike}
              aria-pressed={liked}
              aria-label={liked ? 'Remove this item from your wishlist' : 'Add this item to your wishlist'}
              className="pressable flex h-11 w-11 items-center justify-center"
            >
              {/* The rail's colour is decided by the surface it sits on, so the
                  two tones are written as two decisions rather than one blended
                  class list: below `lg` the rail is on media and takes the scrim
                  family with its drop-scrim; at `lg` it sits on the page canvas,
                  drops the scrim shadow and takes the canvas tokens. */}
              <Icon
                name="heart"
                filled={liked}
                size={24}
                className={desktopDetails
                  ? liked ? 'text-danger-text' : 'text-text-primary'
                  : `drop-scrim ${liked ? 'text-scrim-danger' : 'text-scrim-text-primary'}`}
              />
            </button>
            {likeCount != null ? (
              <span className={`tnum -mt-1 text-meta ${desktopDetails ? 'text-text-secondary' : 'text-scrim-text-primary drop-scrim'}`}>
                {formatCount(likeCount)}
              </span>
            ) : null}
          </span>
        ) : card.likeCount != null ? (
          // Creator posts carry a real like count but no post-like store —
          // a read-only stat, not a dead button.
          <span
            className="flex items-center gap-1 px-1.5 pb-1.5"
            aria-label={`${formatCount(card.likeCount)} likes`}
          >
            <Icon name="heart" filled size={14} className={desktopDetails ? 'text-text-secondary' : 'text-scrim-text-primary drop-scrim'} />
            <span className={`tnum text-meta ${desktopDetails ? 'text-text-secondary' : 'text-scrim-text-primary drop-scrim'}`}>
              {formatCount(card.likeCount)}
            </span>
          </span>
        ) : null}
        {saveId !== null ? (
          <button
            type="button"
            onClick={handleSave}
            aria-pressed={saved}
            aria-label={
              items[0]?.title
                ? `${saved ? 'Remove' : 'Save'} ${items[0].title} ${saved ? 'from' : 'to'} saved items`
                : saved
                  ? 'Remove this item from saved items'
                  : 'Save this item to saved items'
            }
            className="pressable flex h-11 w-11 items-center justify-center"
          >
            <Icon
              name="bookmark"
              filled={saved}
              size={24}
              className={desktopDetails
                ? saved ? 'text-warning-text' : 'text-text-primary'
                : `drop-scrim ${saved ? 'text-scrim-warning' : 'text-scrim-text-primary'}`}
            />
          </button>
        ) : null}
        <button
          type="button"
          onClick={handleShare}
          aria-label="Share this post"
          className="pressable flex h-11 w-11 items-center justify-center"
        >
          <Icon name="share" size={24} className={desktopDetails ? 'text-text-primary' : 'text-scrim-text-primary drop-scrim'} />
        </button>
      </div>

      {/* Bottom scrim — caption + shoppable chips. Commerce captions are
          the event title, so they deep-link to the canonical surface;
          creator captions stay text (the row above links the profile). */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim to-transparent pb-5 pl-4 pr-16 pt-16 lg:hidden">
        {card.kind === 'creator' ? (
          <p className="pointer-events-auto clamp-2 text-body font-medium text-scrim-text-primary">
            {card.caption}
          </p>
        ) : (
          <Link
            href={card.href}
            className="pressable pointer-events-auto block clamp-2 text-body font-medium text-scrim-text-primary"
          >
            {card.caption}
          </Link>
        )}
        {/* Real listing context — brand · size · condition, the PDP facts
            a buyer needs before tapping through. Only rendered when the
            subject resolved. */}
        {card.context ? (
          <p className="clamp-1 mt-1 text-meta text-scrim-text-secondary">
            {card.context}
          </p>
        ) : null}
        {/* One strip, not a pill stack: a single quiet scrim surface
            whose segments are hairline-divided — the live-auction segment
            (● LIVE · countdown · bid) leads, product segments follow.
            The caption above stays the single rendering of the item name. */}
        {card.kind === 'auction_live' || items.length > 0 ? (
          <div className="pointer-events-auto no-scrollbar mt-3 flex max-w-full items-stretch divide-x divide-scrim-text-primary/15 overflow-x-auto rounded-md bg-overlay">
            {card.kind === 'auction_live' ? (
              <Link
                href={card.href}
                className="pressable flex min-w-0 shrink-0 items-center gap-1.5 px-3 py-1.5"
                aria-label={
                  auctionRunning
                    ? `Live auction${meta ? ` — ${meta}` : ''} — open the auction`
                    : (meta ?? 'Auction ended — view the lot')
                }
              >
                {auctionRunning ? <LiveBadge /> : null}
                {meta ? (
                  <span
                    suppressHydrationWarning
                    className={`tnum clamp-1 text-meta font-semibold ${metaTone}`}
                  >
                    {meta}
                  </span>
                ) : null}
              </Link>
            ) : null}
            {items.map((item) => (
              <Link
                key={item.id}
                href={`/item/${item.id}`}
                className="pressable flex min-w-0 max-w-55 shrink-0 items-center gap-2 py-1 pl-1.5 pr-3"
                aria-label={`View ${item.title} — ${formatPrice(item.price)}`}
              >
                {item.image ? (
                  <AppImage
                    src={item.image}
                    alt=""
                    fill
                    sizes="28px"
                    className="h-7 w-7 shrink-0 rounded-sm"
                  />
                ) : null}
                <span className="clamp-1 min-w-0 text-caption font-medium text-scrim-text-primary">
                  {item.title}
                </span>
                <span className="tnum shrink-0 text-caption font-semibold text-scrim-text-primary">
                  {formatPrice(item.price)}
                </span>
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}
