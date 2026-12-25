'use client';

/**
 * PdpSellerCard — seller credibility card in the PDP decision column:
 * avatar, username link, verified badge, rating + review count, response
 * speed, completed sales volume, member tenure, and the Depop action
 * pair — Follow + Message — with Visit shop standing in for owners and
 * blocked sellers.
 */

import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import type { SellerTrustSummary } from '@/lib/hooks/pdp-queries';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { Button } from '@/components/ui/Button';
import { FollowButton } from '@/components/profile/FollowButton';
import { formatCount, formatDate, timeAgo } from '@/lib/utils/format';

interface PdpSellerCardProps {
  seller: Listing['seller'];
  sellerTrust?: SellerTrustSummary | null;
  isOwner: boolean;
  sellerBlocked: boolean;
  /** Messaging capability — the Message action renders only when the
   *  conversation can actually open (capability false or no handler →
   *  honest omission, not a dead button). */
  canMessage?: boolean;
  onMessage?: () => void;
}

export function PdpSellerCard({
  seller,
  sellerTrust,
  isOwner,
  sellerBlocked,
  canMessage,
  onMessage,
}: PdpSellerCardProps) {
  const sellerUsername = seller?.username ?? null;
  if (!sellerUsername) return null;

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle py-4">
      <Link
        href={`/u/${sellerUsername}`}
        aria-label={`Open @${sellerUsername}'s shop`}
        className="shrink-0 rounded-full"
      >
        <Avatar
          src={seller?.avatar ?? sellerTrust?.avatar}
          name={sellerTrust?.displayName ?? sellerUsername}
          size={44}
        />
      </Link>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 text-body text-text-primary">
          <Link
            href={`/u/${sellerUsername}`}
            className="clamp-1 hover:text-text-primary"
          >
            @{sellerUsername}
          </Link>
          {seller?.verified === true || sellerTrust?.verified === true ? (
            <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" />
          ) : null}
        </p>
        {typeof seller?.rating === 'number' || typeof sellerTrust?.rating === 'number' ? (
          <p className="mt-0.5 flex items-center gap-1 text-caption text-text-secondary">
            <Icon name="star" filled size={12} className="text-rating-star" />
            <span className="tnum">
              {(seller?.rating ?? sellerTrust?.rating ?? 0).toFixed(1)}
            </span>
            {/* eBay's "N% positive" claim, fail-closed: the server derives it
                from the same scored review set as the average beside it, and
                an unrated seller emits null — no claim is painted. */}
            {typeof (seller?.positiveFeedbackPct ?? sellerTrust?.positiveFeedbackPct) === 'number' ? (
              <span className="tnum">
                · {seller?.positiveFeedbackPct ?? sellerTrust?.positiveFeedbackPct}% positive
              </span>
            ) : null}
            {(seller?.reviewCount ?? sellerTrust?.reviewCount) ? (
              <span>
                · {formatCount(seller?.reviewCount ?? sellerTrust?.reviewCount ?? 0)}{' '}
                reviews
              </span>
            ) : null}
          </p>
        ) : null}
        {/* Three-way review decomposition — Vinted's seller vocabulary.
            Renders only when the seller actually has neutral or negative
            reviews: a clean record keeps the single positive line above
            (no zero-counts painted), while a mixed record tells the buyer
            the honest shape before they open the full list. */}
        {(() => {
          const neutral = seller?.neutralReviews ?? sellerTrust?.neutralReviews ?? 0;
          const negative = seller?.negativeReviews ?? sellerTrust?.negativeReviews ?? 0;
          const positive = seller?.positiveReviews ?? sellerTrust?.positiveReviews ?? 0;
          if (neutral <= 0 && negative <= 0) return null;
          const parts: string[] = [];
          if (positive > 0) parts.push(`${formatCount(positive)} positive`);
          if (neutral > 0) parts.push(`${formatCount(neutral)} neutral`);
          if (negative > 0) parts.push(`${formatCount(negative)} negative`);
          return (
            <p className="mt-0.5 text-caption text-text-muted">{parts.join(' · ')}</p>
          );
        })()}
        {/* Live presence (Vinted seller card "Last seen an hour ago") —
            TTL-honest server projection: online states "Active now", a
            statable heartbeat states the moment, and neither states
            anything when the server has nothing true to say. */}
        {sellerTrust && (sellerTrust.isOnline || sellerTrust.lastSeenAt) ? (
          <p className="mt-0.5 text-caption text-text-muted">
            {sellerTrust.isOnline
              ? 'Active now'
              : `Last seen ${timeAgo(sellerTrust.lastSeenAt ?? undefined)}`}
          </p>
        ) : null}
        {sellerTrust &&
        (sellerTrust.responseTimeLabel ||
          sellerTrust.completedSales ||
          sellerTrust.memberSince) ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-caption text-text-muted">
            {sellerTrust.responseTimeLabel ? (
              <span>Usually responds in {sellerTrust.responseTimeLabel}</span>
            ) : null}
            {sellerTrust.completedSales ? (
              <span>
                {sellerTrust.responseTimeLabel ? '· ' : ''}
                <span className="tnum">{formatCount(sellerTrust.completedSales)}</span> sold
              </span>
            ) : null}
            {sellerTrust.memberSince ? (
              <span>
                {sellerTrust.responseTimeLabel || sellerTrust.completedSales ? '· ' : ''}
                Member since {formatDate(sellerTrust.memberSince)}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      {isOwner || !seller?.id || sellerBlocked ? (
        <Link
          href={`/u/${sellerUsername}`}
          className="pressable shrink-0 rounded-md px-2 py-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          Visit shop
        </Link>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          {canMessage && onMessage ? (
            <Button variant="quiet" size="sm" icon="chat" onClick={onMessage}>
              Message
            </Button>
          ) : null}
          <FollowButton
            userId={seller.id}
            size="sm"
            idleVariant="outline"
          />
        </div>
      )}
    </div>
  );
}
