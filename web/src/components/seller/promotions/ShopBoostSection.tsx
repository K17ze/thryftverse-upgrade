'use client';

/**
 * Boost shop — the whole-shop Sponsored toggle (Depop parity, W28-D).
 *
 * One control boosts every live listing under one per-listing daily
 * budget and auto-boosts listings published while it's on (enforced by
 * the backend enrolment sweep, not a client flag). The billing model is
 * unchanged — each boosted listing bills its own flat daily fee from the
 * payable balance — so the copy states the cost honestly: per-listing
 * fee × boosted count, "up to £X/day". No fee-on-sale implication, ever.
 */

import { useState } from 'react';
import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  PROMOTION_MAX_DAILY_BUDGET_MINOR,
  PROMOTION_MIN_DAILY_BUDGET_MINOR,
  type ShopBoostEnrolment,
} from '@/lib/api/services/sellerHub';
import type { ShopBoostRow } from '@/lib/hooks/seller-queries';
import { formatPrice } from '@/lib/utils/format';
import { INPUT_CLASS } from './SellerPromotionsPrimitives';

/** The rollup is a glance, not the manage list — top enrolments by spend;
 *  the full per-promotion list sits below this section. */
const ROLLUP_ROW_CAP = 5;

/** Spend line for one enrolment row — every figure is real posted state;
 *  a non-active enrolment says so in the same quiet grammar. */
function enrolmentSpendCopy(e: ShopBoostEnrolment): string {
  const parts = [`Spent ${formatPrice(e.totalSpendMinor / 100)}`];
  if (e.spendTodayMinor > 0) {
    parts.push(`${formatPrice(e.spendTodayMinor / 100)} today`);
  }
  if (e.status === 'paused') parts.push('Paused');
  else if (e.status === 'exhausted') parts.push('Stopped — balance ran out');
  else if (e.status === 'ended') parts.push('Ended');
  return parts.join(' · ');
}

interface ShopBoostSectionProps {
  /** undefined while the status query is still loading. */
  shopBoost: ShopBoostRow | null | undefined;
  /** Seller's live listings — used for the honest "up to £X/day" quote. */
  liveListingsCount: number;
  pending: boolean;
  onEnable: (perListingDailyBudgetGbp: number) => void;
  onEnd: () => void;
}

export function ShopBoostSection({
  shopBoost,
  liveListingsCount,
  pending,
  onEnable,
  onEnd,
}: ShopBoostSectionProps) {
  const [enableOpen, setEnableOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [budget, setBudget] = useState('');
  const [listingsOpen, setListingsOpen] = useState(false);

  const boost = shopBoost?.boost ?? null;
  const isOn = boost != null;
  const isDemo = shopBoost?.kind === 'demo';
  // undefined on a pre-breakdown payload — the rollup renders nothing then,
  // not a fabricated empty state.
  const enrolments = boost?.enrolments;

  const budgetGbp = Number.parseFloat(budget);
  const budgetValid =
    Number.isFinite(budgetGbp) &&
    budgetGbp >= PROMOTION_MIN_DAILY_BUDGET_MINOR / 100 &&
    budgetGbp <= PROMOTION_MAX_DAILY_BUDGET_MINOR / 100;
  const estimatedDailyTotal =
    budgetValid && liveListingsCount > 0 ? liveListingsCount * budgetGbp : null;

  // Loading — slim row skeleton; the page's StateGate owns the big states.
  if (shopBoost === undefined) {
    return (
      <div
        role="status"
        aria-label="Loading Boost shop"
        className="mt-6 flex items-center gap-3.5 border-y border-border-subtle py-4"
        aria-busy
      >
        <Skeleton className="h-5 w-5 rounded-full" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="ml-auto h-9 w-24 rounded-md" />
      </div>
    );
  }

  return (
    <section
      aria-label="Boost shop"
      className="mt-6 border-y border-border-subtle py-4"
    >
      <div className="flex items-start gap-3.5">
        <Icon
          name="trending"
          size={20}
          className="mt-0.5 shrink-0 text-text-secondary"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="text-body-emphasis font-medium text-text-primary">
              Boost shop
            </h2>
            {isOn ? <Badge variant="success">On</Badge> : null}
            {isDemo && isOn ? <Badge variant="neutral">Demo</Badge> : null}
          </div>
          {isOn ? (
            <>
              <p className="tnum mt-1 text-body text-text-secondary">
                {boost.boostedListings}{' '}
                {boost.boostedListings === 1 ? 'listing' : 'listings'} boosted ·{' '}
                {formatPrice(boost.perListingDailyBudgetGbp)}/day each · up to{' '}
                {formatPrice(boost.dailyTotalGbp)}/day
              </p>
              {shopBoost?.kind === 'live' ? (
                <p className="tnum mt-1 text-meta text-text-muted">
                  {formatPrice(shopBoost.boost.chargedTodayMinor / 100)} charged
                  today · {formatPrice(shopBoost.boost.totalSpendGbp)} all time ·{' '}
                  {shopBoost.boost.impressions.toLocaleString()} impressions ·{' '}
                  {shopBoost.boost.clicks.toLocaleString()} taps
                  {shopBoost.boost.exhaustedListings > 0
                    ? ` · ${shopBoost.boost.exhaustedListings} stopped — balance ran out`
                    : ''}
                </p>
              ) : null}
              <p className="mt-1 text-meta text-text-muted">
                New listings you publish are boosted automatically while this is
                on.
              </p>
              {enrolments !== undefined ? (
                enrolments.length === 0 ? (
                  <p className="mt-2 text-meta text-text-muted">
                    No live listings enrolled
                  </p>
                ) : (
                  <div className="mt-2">
                    <button
                      type="button"
                      aria-expanded={listingsOpen}
                      aria-controls="boost-enrolments"
                      onClick={() => setListingsOpen((v) => !v)}
                      className="pressable -ml-1 inline-flex items-center gap-1.5 rounded px-1 py-1 text-body-emphasis font-medium text-text-primary"
                    >
                      Listings
                      <span className="tnum text-meta font-normal text-text-muted">
                        {enrolments.length}
                      </span>
                      <Icon
                        name={listingsOpen ? 'chevronUp' : 'chevronDown'}
                        size={14}
                        className="text-text-muted"
                      />
                    </button>
                    {listingsOpen ? (
                      <ul
                        id="boost-enrolments"
                        className="mt-1 divide-y divide-border-subtle"
                      >
                        {enrolments.slice(0, ROLLUP_ROW_CAP).map((e) => {
                          const title = e.title ?? 'Listing';
                          return (
                            <li
                              key={e.listingId}
                              className="flex items-center gap-3 py-2.5"
                            >
                              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                                {e.thumb ? (
                                  <AppImage
                                    src={e.thumb}
                                    alt={title}
                                    fill
                                    sizes="40px"
                                  />
                                ) : null}
                              </span>
                              <div className="min-w-0 flex-1">
                                <Link
                                  href={`/item/${e.listingId}`}
                                  className="pressable clamp-1 text-body-emphasis font-medium text-text-primary"
                                >
                                  {title}
                                </Link>
                                <p className="tnum mt-0.5 text-meta text-text-muted">
                                  {enrolmentSpendCopy(e)}
                                </p>
                              </div>
                            </li>
                          );
                        })}
                        {enrolments.length > ROLLUP_ROW_CAP ? (
                          <li className="py-2.5 text-meta text-text-muted">
                            +{enrolments.length - ROLLUP_ROW_CAP} more
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                )
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-body text-text-secondary">
              Put every live listing into Sponsored placements at one daily
              budget per listing — new listings are boosted automatically while
              it&apos;s on.
            </p>
          )}
        </div>
        {isOn ? (
          <Button
            variant="quiet"
            size="sm"
            disabled={pending}
            onClick={() => setConfirmEnd(true)}
          >
            Turn off
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setEnableOpen(true)}
          >
            Turn on
          </Button>
        )}
      </div>

      {/* Enable — set the per-listing daily budget with the honest total. */}
      <Sheet
        open={enableOpen}
        onClose={() => setEnableOpen(false)}
        title="Boost shop"
        maxWidth={440}
      >
        <div className="px-5 py-5">
          <p className="text-body text-text-secondary">
            Every live listing enters a Sponsored placement at the same flat
            daily fee, debited from your payable balance once a day. Listings
            you publish later are boosted automatically while it&apos;s on.
          </p>
          <div className="mt-5">
            <label
              htmlFor="boost-budget"
              className="block text-caption font-medium text-text-secondary"
            >
              Daily budget per listing
            </label>
            <div className="relative mt-1.5 max-w-45">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
                £
              </span>
              <input
                id="boost-budget"
                type="text"
                inputMode="decimal"
                value={budget}
                onChange={(e) => setBudget(e.target.value.replace(/[^0-9.]/g, ''))}
                placeholder="1.00"
                className={`${INPUT_CLASS} tnum pl-7`}
                aria-describedby="boost-budget-hint"
              />
            </div>
            <p id="boost-budget-hint" className="tnum mt-1.5 text-meta text-text-muted">
              {formatPrice(PROMOTION_MIN_DAILY_BUDGET_MINOR / 100)}–
              {formatPrice(PROMOTION_MAX_DAILY_BUDGET_MINOR / 100)} per listing,
              per day
            </p>
          </div>
          {estimatedDailyTotal != null ? (
            <p className="tnum mt-4 border-t border-border-subtle pt-4 text-body text-text-primary">
              {liveListingsCount} live{' '}
              {liveListingsCount === 1 ? 'listing' : 'listings'} — up to{' '}
              {formatPrice(estimatedDailyTotal)}/day total
            </p>
          ) : null}
          <p className="mt-2 text-meta text-text-muted">
            A listing your balance can&apos;t cover stops itself rather than
            serving free — you can top up and resume it anytime.
          </p>
          <div className="mt-7 flex justify-end gap-2">
            <Button variant="quiet" size="md" onClick={() => setEnableOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={!budgetValid || pending}
              onClick={() => {
                if (!budgetValid || pending) return;
                onEnable(budgetGbp);
                setEnableOpen(false);
              }}
            >
              {pending ? 'Turning on…' : 'Turn on Boost shop'}
            </Button>
          </div>
        </div>
      </Sheet>

      {/* End — every enrolment ends, nothing further is billed. */}
      <Sheet
        open={confirmEnd}
        onClose={() => setConfirmEnd(false)}
        title="Turn off Boost shop?"
        maxWidth={400}
      >
        <div className="px-5 py-5">
          <p className="text-body text-text-secondary">
            {boost?.boostedListings ?? 0} boosted{' '}
            {(boost?.boostedListings ?? 0) === 1 ? 'listing leaves' : 'listings leave'}{' '}
            Sponsored placements and no further daily fees post. Spend already
            charged stays on your ledger.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="quiet" size="md" onClick={() => setConfirmEnd(false)}>
              Keep it on
            </Button>
            <Button
              variant="danger"
              size="md"
              disabled={pending}
              onClick={() => {
                onEnd();
                setConfirmEnd(false);
              }}
            >
              Turn off
            </Button>
          </div>
        </div>
      </Sheet>
    </section>
  );
}
