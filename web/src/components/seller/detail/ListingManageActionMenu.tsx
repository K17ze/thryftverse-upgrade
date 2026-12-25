'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLocale } from '@/lib/i18n';
import { timeAgo } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';
import type { ManagedListingRow } from '@/components/seller/listingManagementModel';
import { canRelistListing, resolveListingOwnerActions } from '../../../../../packages/domain/listingStatus';

/** The verbs this page asks the seller to confirm first — each one takes a live
 *  listing off the shelf or removes it. */
export type ListingPendingAction =
  | { kind: 'pause' }
  | { kind: 'resume' }
  | { kind: 'mark-sold' }
  | { kind: 'delete' };

/** The verbs the API runs as its own commands, with no status transition to
 *  confirm: `relist` creates a new listing, `unschedule` takes a queue out of the
 *  schedule, `reschedule` moves a queued row's slot (POST /schedule is an upsert —
 *  a scheduled row moves its go-live instead of round-tripping through
 *  unschedule-then-recreate). The native inventory runs these directly
 *  (ManageListingScreen), and so does this page. */
export type ListingLifecycleCommand =
  | { kind: 'relist' }
  | { kind: 'unschedule' }
  | { kind: 'reschedule' };

/**
 * Statuses the relist command accepts, from the shared capability that is pinned
 * against `RELISTABLE_STATUSES` in backend/api/src/routes/listingLifecycle.ts.
 * Not derived from the status transition table, because relist is not a
 * transition: it clones.
 */

interface ListingManageActionMenuProps {
  listing: Listing;
  status: ManagedListingRow['status'] | null;
  likerCount: number;
  lastOfferCreatedAt?: string | null;
  onShare: () => void;
  onOpenStats: () => void;
  onOpenOffer: () => void;
  /** Optional capability — the host wires it when the coupon surface exists
   *  (live mode). Absent means no row: a menu never offers a dead verb. */
  onOpenCouponBlast?: () => void;
  onOpenPromote: () => void;
  onOpenBump: () => void;
  onOpenPrice: () => void;
  onSelectAction: (action: ListingPendingAction) => void;
  onRunCommand: (command: ListingLifecycleCommand) => void;
}

export function ListingManageActionMenu({
  listing,
  status,
  likerCount,
  lastOfferCreatedAt,
  onShare,
  onOpenStats,
  onOpenOffer,
  onOpenCouponBlast,
  onOpenPromote,
  onOpenBump,
  onOpenPrice,
  onSelectAction,
  onRunCommand,
}: ListingManageActionMenuProps) {
  const { t } = useLocale();
  // Which verbs this listing's own state accepts, from the shared table the
  // backend's transition rules are pinned against. A listing held for review is
  // blocked in every direction by the API — `risk_pending: []` — including delete,
  // so the shelf must not offer one and then report a failure.
  const lifecycle = status ? resolveListingOwnerActions(status) : null;
  const canRelist = status !== null && canRelistListing(status);
  return (
    <div>
      {/* Primary cluster — share / preview / edit as quiet icon row. */}
      <div className="mt-4 flex items-center gap-1 lg:mt-0 lg:border-b lg:border-border-subtle lg:pb-4">
        <Button variant="outline" size="sm" icon="share" onClick={onShare}>
          Share
        </Button>
        <Link
          href={`/item/${listing.id}`}
          className="pressable inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-caption font-medium text-text-primary hover:bg-surface-alt"
        >
          <Icon name="eye" size={16} />
          Preview
        </Link>
        <Link
          href={`/sell?edit=${listing.id}`}
          className="pressable inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-caption font-medium text-text-primary hover:bg-surface-alt"
        >
          <Icon name="edit" size={16} />
          Edit
        </Link>
      </div>

      {/* Action rows — hairline list, verbs are the affordance. */}
      <ul className="mt-5 divide-y divide-border-subtle border-y border-border-subtle">
        <li>
          <button
            type="button"
            onClick={onOpenStats}
            className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left"
          >
            <span className="flex items-center gap-3">
              <Icon name="analytics" size={18} className="text-text-secondary" />
              <span className="text-body text-text-primary">Listing analytics</span>
            </span>
            <Icon name="forward" size={16} className="text-text-muted" />
          </button>
        </li>
        {status === 'active' ? (
          <li>
            <button
              type="button"
              onClick={onOpenOffer}
              disabled={likerCount === 0}
              className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left disabled:opacity-50"
            >
              <span className="flex items-center gap-3">
                <Icon name="offer" size={18} className="text-text-secondary" />
                <span className="text-body text-text-primary">
                  Send an offer to likers
                  <span className="tnum block text-meta text-text-muted">
                    {likerCount > 0
                      ? `${likerCount} ${likerCount === 1 ? 'person has' : 'people have'} liked this`
                      : 'No likers yet'}
                    {lastOfferCreatedAt
                      ? ` · last sent ${timeAgo(lastOfferCreatedAt)}`
                      : ''}
                  </span>
                </span>
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
        ) : null}
        {/* Share a coupon with likers (eBay SendCouponActivity grammar,
            migrations 428/429) — the same audience gate as the offer row:
            no likers, no verb. The host wires it only when the coupon
            surface exists. */}
        {status === 'active' && onOpenCouponBlast ? (
          <li>
            <button
              type="button"
              onClick={onOpenCouponBlast}
              disabled={likerCount === 0}
              className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left disabled:opacity-50"
            >
              <span className="flex items-center gap-3">
                <Icon name="pricetag" size={18} className="text-text-secondary" />
                <span className="text-body text-text-primary">
                  Share a coupon with likers
                  <span className="block text-meta text-text-muted">
                    Send one of your discount codes to everyone who liked this
                  </span>
                </span>
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
        ) : null}
        {status === 'active' ? (
          <li>
            <button
              type="button"
              onClick={onOpenPromote}
              className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left"
            >
              <span className="flex items-center gap-3">
                <Icon name="zap" size={18} className="text-text-secondary" />
                <span className="text-body text-text-primary">Promote this listing</span>
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
        ) : null}
        {/* Bump to the top (migration 423) — the one-off paid re-surfacing,
            the counterpart of the daily-fee promote. Same active-only gate:
            a paused/sold listing has nothing to re-surface. */}
        {status === 'active' ? (
          <li>
            <button
              type="button"
              onClick={onOpenBump}
              className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left"
            >
              <span className="flex items-center gap-3">
                <Icon name="trending" size={18} className="text-text-secondary" />
                <span className="text-body text-text-primary">Bump to the top</span>
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
        ) : null}
        {status === 'active' || status === 'paused' ? (
          <li>
            <button
              type="button"
              onClick={onOpenPrice}
              className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left"
            >
              <span className="flex items-center gap-3">
                <Icon name="payout" size={18} className="text-text-secondary" />
                <span className="text-body text-text-primary">Change price</span>
              </span>
              <Icon name="forward" size={16} className="text-text-muted" />
            </button>
          </li>
        ) : null}
        {/* Sell similar — seeds a fresh draft from this listing
            (/sell?similar=<id>). Always offered: it's the canonical
            next verb on sold and paused rows too. */}
        <li>
          <Link
            href={`/sell?similar=${listing.id}`}
            className="pressable flex w-full items-center justify-between gap-3 py-3.5 text-left"
          >
            <span className="flex items-center gap-3">
              <Icon name="repeat" size={18} className="text-text-secondary" />
              <span className="text-body text-text-primary">Sell similar</span>
            </span>
            <Icon name="forward" size={16} className="text-text-muted" />
          </Link>
        </li>
      </ul>

      {/* Lifecycle — destructive verbs separated, each confirmed; the two commands
          the API runs directly run directly. */}
      <ul className="mt-5 divide-y divide-border-subtle border-y border-border-subtle">
        {lifecycle?.canPause ? (
          <li>
            <button
              type="button"
              onClick={() => onSelectAction({ kind: 'pause' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="pause" size={18} className="text-text-secondary" />
              Pause listing
            </button>
          </li>
        ) : null}
        {lifecycle?.canMarkSold ? (
          <li>
            <button
              type="button"
              onClick={() => onSelectAction({ kind: 'mark-sold' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="check" size={18} className="text-text-secondary" />
              Mark as sold
            </button>
          </li>
        ) : null}
        {lifecycle?.canResume ? (
          <li>
            <button
              type="button"
              onClick={() => onSelectAction({ kind: 'resume' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="play" size={18} className="text-text-secondary" />
              Resume — back on sale
            </button>
          </li>
        ) : null}
        {lifecycle?.canUnschedule ? (
          // The only owner action a queued listing accepts. Named and explained by
          // the same vocabulary that states the state, in the reader's language.
          <li>
            <button
              type="button"
              onClick={() => onRunCommand({ kind: 'unschedule' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="clock" size={18} className="text-text-secondary" />
              {t('listing.status.scheduled.actionLabel')}
            </button>
          </li>
        ) : null}
        {status === 'scheduled' ? (
          // Reschedule — a queued row's go-live is movable (POST /schedule is an
          // upsert), so the seller is not forced through unschedule-then-recreate
          // to change the slot. Scheduled rows only: the verb's destination is the
          // same schedule grammar the queue was set with.
          <li>
            <button
              type="button"
              onClick={() => onRunCommand({ kind: 'reschedule' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="calendar" size={18} className="text-text-secondary" />
              {t('listing.manage.reschedule')}
            </button>
          </li>
        ) : null}
        {canRelist ? (
          <li>
            <button
              type="button"
              onClick={() => onRunCommand({ kind: 'relist' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-text-primary"
            >
              <Icon name="refresh" size={18} className="text-text-secondary" />
              {t('listing.manage.relist.action')}
            </button>
          </li>
        ) : null}
        {lifecycle?.canDelete ? (
          <li>
            <button
              type="button"
              onClick={() => onSelectAction({ kind: 'delete' })}
              className="pressable flex w-full items-center gap-3 py-3.5 text-left text-body text-danger-text"
            >
              <Icon name="trash" size={18} />
              Delete listing
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
}
