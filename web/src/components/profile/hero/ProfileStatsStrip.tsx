'use client';

import Link from 'next/link';
import type { User } from '@/lib/contracts/domain';
import { formatCount } from '@/lib/utils/format';
import { RatingStars } from '../RatingStars';

export type ProfileStatKey = 'items' | 'sold' | 'reviews';

/** A stat seam. `value: null` is a WITHHELD count (the aggregate zeroes
 *  gated stats) — it renders the muted dash, never a factual zero. */
export function Stat({ value, label }: { value: number | null; label: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span
        className={`tnum text-body font-bold ${
          value == null ? 'text-text-muted' : 'text-text-primary'
        }`}
      >
        {value == null ? '—' : formatCount(value)}
      </span>
      <span className="text-body text-text-muted">{label}</span>
    </span>
  );
}

/** Quiet pressable wrapper for stats that route somewhere — same hover
 *  grammar as the followers/following links.
 *
 *  Name from content: the button prints the number it is about ("4.8 (123)"),
 *  so the accessible name has to contain that text. The `aria-label` this
 *  wrapper used to carry replaced the printed figures with "View reviews" and
 *  failed WCAG 2.4.4 / 2.5.6 (axe `label-content-name-mismatch`) — the same
 *  failure the ledger rows and collection cards already removed. The context
 *  the label was trying to add stays, as a screen-reader suffix after the
 *  visible text instead of a replacement for it.
 *
 *  The press area is horizontal only. It used to carry `-my-2.5` too, and the
 *  strip does wrap at 1440 with a full set of stats, so that negative margin
 *  pulled the following row's press box up over the followers/following links.
 *  Measured on the built page: those links are 96×24 and 83×24 and axe 4.14
 *  reported 96.5×20 and 83.4×20 as "partially obscured", because the box below
 *  covers their bottom 4px. A target another target sits on top of is one a
 *  thumb cannot aim at, so vertical padding no longer borrows height from the
 *  row above — the wrapped gap comes from the container's row gap. */
export function StatPress({
  onPress,
  hint,
  children,
}: {
  onPress: () => void;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="pressable -mx-1.5 rounded-sm px-1.5 py-2.5 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      {children}
      <span className="sr-only">{` — ${hint}`}</span>
    </button>
  );
}

interface ProfileStatsStripProps {
  user: User;
  listingCount?: number;
  forSaleCount?: number;
  soldCount?: number;
  onStatPress?: (stat: ProfileStatKey) => void;
  /** True when the aggregate withholds the social counts from this viewer
   *  (a private profile, non-follower). A withheld count is unknown, not
   *  zero: the followers/following stats render the muted dash, carry no
   *  count in their accessible name, and stay inert — the roster endpoints
   *  are gated under the same rule, so a link could only ever open a
   *  fabricated empty list. */
  socialCountsWithheld?: boolean;
}

export function ProfileStatsStrip({
  user,
  listingCount,
  forSaleCount,
  soldCount,
  onStatPress,
  socialCountsWithheld = false,
}: ProfileStatsStripProps) {
  const itemsCount = forSaleCount ?? listingCount ?? user.listingCount;
  const itemsText = `${formatCount(itemsCount)} ${forSaleCount != null ? 'for sale' : 'items'}`;

  const ratingStat = (
    <span className="flex items-center gap-1.5">
      <RatingStars rating={user.rating} size={14} />
      <span className="tnum text-body font-semibold text-text-primary">
        {user.rating.toFixed(1)}
      </span>
      <span className="tnum text-meta text-text-muted">
        ({formatCount(user.reviewCount)})
      </span>
    </span>
  );

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 lg:gap-x-7">
      {/* Primary: the social signal — followers/following lead (IG/Vinted
          grammar), then the rating while reviews exist. Commerce counts
          demote to quiet trailing meta — the tab rail already carries
          the same numbers, so the strip doesn't run five metrics at one
          weight. Seams still land on the closet tabs (FRESH-06).
          A withheld count renders the muted dash, inert — the aggregate
          zeroes gated stats, and a zero here would read as a factual
          "0 followers" (native ProfileHero's dash grammar). */}
      {socialCountsWithheld ? (
        <>
          <span className="inline-flex min-h-6 items-center" aria-label="Followers">
            <Stat value={null} label="followers" />
          </span>
          <span className="inline-flex min-h-6 items-center" aria-label="Following">
            <Stat value={null} label="following" />
          </span>
        </>
      ) : (
        <>
          <Link
            href={`/u/${user.username}/followers`}
            className="inline-flex min-h-6 items-center rounded-sm hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Stat value={user.followers} label="followers" />
          </Link>
          <Link
            href={`/u/${user.username}/following`}
            className="inline-flex min-h-6 items-center rounded-sm hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Stat value={user.following} label="following" />
          </Link>
        </>
      )}
      {/* Rating only earns a stat once reviews exist — five empty stars
          and "0.0" on an unreviewed member read as a placeholder, not a
          reputation. */}
      {user.reviewCount > 0 ? (
        onStatPress ? (
          <StatPress onPress={() => onStatPress('reviews')} hint="open the reviews section">
            {ratingStat}
          </StatPress>
        ) : (
          ratingStat
        )
      ) : null}
      {/* Sold record sits beside the rating at lead-stat weight — Depop's
          trust pairing: reputation (★) next to throughput (N sold).
          "0 sold" stays hidden — noise, not reputation. */}
      {typeof soldCount === 'number' && soldCount > 0 ? (
        onStatPress ? (
          <StatPress onPress={() => onStatPress('sold')} hint="open the sold items section">
            <Stat value={soldCount} label="sold" />
          </StatPress>
        ) : (
          <Stat value={soldCount} label="sold" />
        )
      ) : null}
      <span className="flex items-baseline gap-1.5 text-body text-text-muted">
        {onStatPress ? (
          <StatPress onPress={() => onStatPress('items')} hint="open the listings section">
            <span className="tnum">{itemsText}</span>
          </StatPress>
        ) : (
          <span className="tnum">{itemsText}</span>
        )}
      </span>
    </div>
  );
}
