'use client';

/**
 * Listing-management row cells — one renderer per DataTable column.
 * The semantic `<td>`/`<th>` elements live in ui/DataTable; these
 * components provide only the cell contents, preserving the row's
 * responsive grammar: below each column's fold breakpoint its values
 * stay reachable inside the item cell's meta line (status word, price,
 * stats), exactly as the old flex row folded them.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { formatCount, formatPrice, timeAgo } from '@/lib/utils/format';
import { formatScheduleInstant } from '@/lib/utils/listingSchedule';
import { getListingCoverUri } from '@/lib/utils/media';
import { useLocale } from '@/lib/i18n';
import { canRelistListing, resolveListingOwnerActions } from '../../../../../packages/domain/listingStatus';
import {
  bumpCooldownLabel,
  bumpCooldownRemaining,
  draftMissingFields,
  listingMissingDetails,
  type ManagedListingRow,
} from '../listingManagementModel';
import { RowCheckbox } from './RowCheckbox';
import {
  statusBadge,
  statusExplanation,
  statusWord,
  statusWordTextClass,
} from './ListingStatusBadge';

interface RowCellProps {
  row: ManagedListingRow;
}

export function ListingSelectCell({
  row,
  selected,
  onToggleSelected,
}: RowCellProps & {
  selected: boolean;
  onToggleSelected: (row: ManagedListingRow) => void;
}) {
  const { listing } = row;
  return (
    <RowCheckbox
      checked={selected}
      label={`Select ${listing.title || 'untitled draft'}`}
      onToggle={() => onToggleSelected(row)}
    />
  );
}

/** Item — the row-identity column (scope="row"): thumb, title, the meta
 *  line that absorbs the folded columns on small screens, plus the
 *  draft-completeness and discovery-gap warnings. */
export function ListingItemCell({ row }: RowCellProps) {
  const { listing } = row;
  const { t } = useLocale();
  const draft = row.status === 'draft';
  const meta: string[] = [];
  if (listing.brand) meta.push(listing.brand);
  if (listing.size) meta.push(`Size ${listing.size}`);
  const needs = draft ? draftMissingFields(listing) : [];
  const gaps = row.status === 'active' ? listingMissingDetails(listing) : [];

  const thumb = (
    <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-surface-alt">
      <AppImage
        src={getListingCoverUri(listing.images)}
        alt={listing.title}
        fill
        sizes="56px"
      />
      {row.status === 'sold' || row.status === 'paused' ? (
        <span className="absolute inset-0 bg-overlay/40" />
      ) : null}
    </span>
  );

  return (
    <div className="flex min-w-0 items-center gap-3.5">
      {draft ? (
        thumb
      ) : (
        <Link href={`/seller-hub/listings/${listing.id}`} className="pressable shrink-0" aria-label={`Manage ${listing.title}`}>
          {thumb}
        </Link>
      )}

      <div className="min-w-0 flex-1">
        {draft ? (
          <p className="clamp-1 text-body font-medium text-text-primary">
            {listing.title || 'Untitled draft'}
          </p>
        ) : (
          <Link
            href={`/seller-hub/listings/${listing.id}`}
            className="pressable clamp-1 block text-body font-medium text-text-primary"
          >
            {listing.title}
          </Link>
        )}
        <p className="tnum mt-0.5 text-meta text-text-muted">
          <span className={`sm:hidden ${statusWordTextClass(row.status)}`}>
            {statusWord(t, row.status)} ·{' '}
          </span>
          {row.imported ? <span className="sm:hidden">Imported · </span> : null}
          {/* Price leaves the meta line at lg — it has its own column. */}
          <span className="lg:hidden">
            {listing.price > 0 ? formatPrice(listing.price) : 'No price yet'}
            {meta.length ? ' · ' : ''}
          </span>
          {meta.join(' · ')}
          {!draft ? (
            <span className="md:hidden">
              {' '}
              · {formatCount(row.views)} views · {formatCount(row.likes)} likes
              {row.watchers > 0 ? ` · ${formatCount(row.watchers)} watching` : ''}
            </span>
          ) : null}
        </p>
        {/* Draft completeness — what publish still needs (composer gate). */}
        {needs.length ? (
          <p className="mt-0.5 clamp-1 text-meta text-warning-text">
            Needs: {needs.join(', ')}
          </p>
        ) : null}
        {/* Live-listing discovery gaps — buyers filter on these. */}
        {gaps.length ? (
          <p className="mt-0.5 clamp-1 text-meta text-warning-text">
            Missing: {gaps.join(', ')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Stats — the stacked engagement cluster; itself the entry to the
 *  per-listing stats sheet (the numbers are the affordance). Drafts
 *  aren't public yet, so there's no engagement to report. */
export function ListingStatsCell({
  row,
  onViewStats,
}: RowCellProps & { onViewStats: (row: ManagedListingRow) => void }) {
  const { listing } = row;
  if (row.status === 'draft') {
    return <span className="tnum text-meta text-text-muted">—</span>;
  }
  return (
    <button
      type="button"
      onClick={() => onViewStats(row)}
      aria-label={`Stats for ${listing.title}`}
      className="pressable tnum w-full rounded-md px-1 py-1 text-left text-meta text-text-secondary transition-colors hover:bg-surface-alt hover:text-text-primary"
    >
      <p>{formatCount(row.views)} views</p>
      <p className="mt-0.5">{formatCount(row.likes)} likes</p>
      <p className="mt-0.5">{formatCount(row.watchers)} watching</p>
    </button>
  );
}

/** Status — badge(s), the reason a row isn't live, and the listing age line. */
export function ListingStatusCell({ row }: RowCellProps) {
  const { t } = useLocale();
  // Only a hold for review and a queue carry a reason in the shared vocabulary —
  // precisely the two states this column used to hide behind one "On hold" word.
  // A queued row's own instant now rides the contract (scheduledAt), so the
  // go-live is stated from the row's promise rather than omitted; a scheduled
  // row without a parseable slot states the reason only — never an invented
  // date (§11).
  const why = statusExplanation(t, row.status);
  const goesLive =
    row.status === 'scheduled' && row.listing.scheduledAt
      ? formatScheduleInstant(row.listing.scheduledAt)
      : '';
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="flex items-center gap-1.5">
        {statusBadge(t, row.status)}
        {row.imported ? <Badge variant="neutral">Imported</Badge> : null}
        {/* Active bump (migration 423) — the seller's own shelf states which
            of their listings is bumped right now. Server-stamped from the
            wire (bumped/bumpedUntil); no active row, no chip. The expiry
            rides the aria-label — the column is narrow and the sheet states
            the full window. */}
        {row.listing.isBumped ? (
          <span
            aria-label={
              row.listing.bumpedUntil
                ? `Bumped until ${formatScheduleInstant(row.listing.bumpedUntil)}`
                : 'Bumped'
            }
          >
            <Badge variant="neutral">Bumped</Badge>
          </span>
        ) : null}
      </span>
      {why ? (
        <span className="clamp-2 text-meta text-text-secondary">{why}</span>
      ) : null}
      {goesLive ? (
        <span className="tnum text-meta text-text-secondary">
          {t('listing.manage.goesLive', { date: goesLive })}
        </span>
      ) : null}
      <span className="tnum text-meta text-text-muted">
        {row.status === 'draft' ? 'Saved' : 'Listed'} {timeAgo(row.effectiveCreatedAt)}
      </span>
    </div>
  );
}

/** Price — numeric column (right-aligned, tnum via the td). */
export function ListingPriceCell({ row }: RowCellProps) {
  const { listing } = row;
  return (
    <span className="tnum text-body font-semibold text-text-primary">
      {listing.price > 0 ? formatPrice(listing.price) : '—'}
    </span>
  );
}

/** Actions — Bump (24h cooldown, honest countdown), Edit, Pause/Resume,
 *  Mark sold / Relist, plus the compact View/Stats affordances. */
export function ListingActionsCell({
  row,
  bumpedAt,
  now,
  onBump,
  onOfferSettings,
  onRequestMarkSold,
  onRequestDelete,
  onRelist,
  onResume,
  onUnschedule,
  onReschedule,
  onViewStats,
}: RowCellProps & {
  bumpedAt: string | undefined;
  now: number;
  /** Absent when the backend has no bump mechanic — no dead affordance. */
  onBump?: (row: ManagedListingRow) => void;
  /** Per-listing offer rules (offers opt-out + minimum floor, the eBay
   *  "View offer settings" action). Absent outside live mode — the fixture
   *  overlay has no offer-rule persistence, so the verb is not offered. */
  onOfferSettings?: (row: ManagedListingRow) => void;
  onRequestMarkSold: (row: ManagedListingRow) => void;
  onRequestDelete: (row: ManagedListingRow) => void;
  /** Absent in live mode — 'sold' is a terminal status; relist can't run. */
  onRelist?: (row: ManagedListingRow) => void;
  onResume: (row: ManagedListingRow) => void;
  onUnschedule: (row: ManagedListingRow) => void;
  /** Opens the go-live picker — absent in fixture mode (no queue exists). */
  onReschedule?: (row: ManagedListingRow) => void;
  onViewStats: (row: ManagedListingRow) => void;
}) {
  const { listing } = row;
  const { t } = useLocale();
  const draft = row.status === 'draft';
  const cooldown = bumpCooldownRemaining(bumpedAt, now);
  // Which lifecycle verbs the row's own status accepts. These come from
  // `resolveListingOwnerActions`, the shared table that `listingStatus.test.cjs`
  // pins to the API's own transition rules — so the shelf cannot offer a verb the
  // server would refuse, and cannot withhold one it grants. Relist is the one
  // command that sits outside that table — it clones the listing instead of moving
  // this row — so it comes from `canRelistListing`, pinned by the same test to the
  // API's `RELISTABLE_STATUSES`. Edit, Bump and Sell similar stay explicit here:
  // they are affordances of this page, not lifecycle commands.
  const lifecycle = resolveListingOwnerActions(row.status);
  const canRelist = canRelistListing(row.status);

  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {row.status === 'active' && onBump ? (
        // Same quiet text-button grammar as the sibling row actions —
        // the cooldown label itself says why it's disabled (aria-label
        // carries the detail; no native title tooltip).
        <button
          type="button"
          onClick={() => onBump(row)}
          disabled={cooldown > 0}
          aria-label={
            cooldown > 0
              ? `${bumpCooldownLabel(cooldown)} — one bump per item every 24 hours — for ${listing.title}`
              : `Bump ${listing.title} — resurface it in feeds`
          }
          className="pressable inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt disabled:opacity-50"
        >
          <Icon name="trending" size={16} className="text-text-muted" />
          {cooldown > 0 ? bumpCooldownLabel(cooldown) : 'Bump'}
        </button>
      ) : null}

      {row.status === 'active' || row.status === 'paused' ? (
        <Link
          href={`/sell?edit=${listing.id}`}
          className="pressable inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`Edit ${listing.title}`}
        >
          Edit
        </Link>
      ) : null}

      {/* Offer settings — the per-listing offer rules (offers opt-out +
          minimum floor), the eBay seller_hub_lists_action_view_offer_settings
          action. Live or about-to-go-live rows only, and only where the real
          backend is present (the page gates this to live mode) — a terminal
          row has no incoming offers to govern, and a draft sets its rules in
          the composer. */}
      {onOfferSettings &&
      (row.status === 'active' ||
        row.status === 'paused' ||
        row.status === 'scheduled') ? (
        <button
          type="button"
          onClick={() => onOfferSettings(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`Offer settings for ${listing.title} — accepts-offers and minimum floor`}
        >
          Offers
        </button>
      ) : null}

      {lifecycle.canMarkSold ? (
        <button
          type="button"
          onClick={() => onRequestMarkSold(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`Mark ${listing.title} as sold`}
        >
          Mark sold
        </button>
      ) : null}

      {lifecycle.canResume ? (
        <button
          type="button"
          onClick={() => onResume(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`Resume ${listing.title} — back on sale`}
        >
          Resume
        </button>
      ) : null}

      {lifecycle.canUnschedule ? (
        // A queued listing has no other owner verb. Without this control the only
        // way out of a schedule was to wait for it, because the shelf used to
        // resolve every non-live status to one invented word and offer nothing.
        <button
          type="button"
          onClick={() => onUnschedule(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`${t('listing.status.scheduled.actionLabel')} — ${listing.title}`}
        >
          {t('listing.status.scheduled.actionLabel')}
        </button>
      ) : null}

      {row.status === 'scheduled' && onReschedule ? (
        // Reschedule — a queued row's go-live is movable (POST /schedule is an
        // upsert), so the seller is not forced through unschedule-then-recreate
        // to change the slot. Scheduled rows only; the picker opens on the
        // row's own slot.
        <button
          type="button"
          onClick={() => onReschedule(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`${t('listing.manage.reschedule')} — ${listing.title}`}
        >
          {t('listing.manage.reschedule')}
        </button>
      ) : null}

      {canRelist && onRelist ? (
        <button
          type="button"
          onClick={() => onRelist(row)}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`${t('listing.manage.relist.action')} ${listing.title}`}
        >
          {t('listing.manage.relist.action')}
        </button>
      ) : null}

      {/* Sell similar — the native inventory overflow's one creation
          verb (eBay seller_hub grammar): seeds a fresh draft from this
          listing at /sell?similar=<id>. Drafts keep the composer's
          Resume path; held rows are view-only, no owner verbs. */}
      {row.status === 'active' || row.status === 'paused' || row.status === 'sold' ? (
        <Link
          href={`/sell?similar=${listing.id}`}
          className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
          aria-label={`Sell similar — a new listing like ${listing.title}`}
        >
          Sell similar
        </Link>
      ) : null}

      {draft ? (
        <>
          <Link
            href={`/sell?draft=${listing.id}`}
            className="pressable inline-flex h-9 items-center rounded-md px-2 text-caption font-medium text-text-primary hover:bg-surface-alt"
            aria-label={`Resume draft ${listing.title || 'untitled'}`}
          >
            Resume
          </Link>
          <IconButton
            name="trash"
            size={16}
            aria-label={`Delete draft ${listing.title || 'untitled'}`}
            onClick={() => onRequestDelete(row)}
            className="text-danger-text hover:bg-danger-subtle"
          />
        </>
      ) : (
        <>
          {/* Below md the stats column folds away — keep the sheet one
              tap deep on small screens too. */}
          <Link
            href={`/item/${listing.id}`}
            className="pressable inline-flex h-9 w-9 items-center justify-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text-primary"
            aria-label={`View ${listing.title}`}
          >
            <Icon name="forward" size={16} />
          </Link>
          <button
            type="button"
            onClick={() => onViewStats(row)}
            aria-label={`Stats for ${listing.title}`}
            className="pressable inline-flex h-9 w-9 items-center justify-center rounded-md text-text-muted hover:bg-surface-alt hover:text-text-primary md:hidden"
          >
            <Icon name="analytics" size={16} />
          </button>
        </>
      )}
    </div>
  );
}
