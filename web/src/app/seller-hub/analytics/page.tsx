'use client';

/**
 * /seller-hub/analytics — the seller analytics read (mobile
 * SellerAnalyticsScreen parity). Real aggregates only: revenue over the
 * selected range (LineChart), the demand funnel (views → likes → offers →
 * orders), category mix over real inventory (BarChart), and the
 * repeat-buyer cohort stat. Preset ranges resolve to exact ISO windows; a
 * custom range is a real slice of the same data — clamped windows disclose
 * rather than imply deeper history.
 */

import { useRouter } from 'next/navigation';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { Chip } from '@/components/ui/Chip';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateGate } from '@/components/flagship/StateGate';
import { EmptyState } from '@/components/ui/EmptyState';
import { useSession } from '@/lib/session/SessionProvider';
import {
  shortDate,
} from '@/components/seller/analytics/SellerAnalyticsPrimitives';
import { useSellerAnalyticsWorkflow } from '@/components/seller/analytics/useSellerAnalyticsWorkflow';
import { SellerAnalyticsRevenueSection } from '@/components/seller/analytics/SellerAnalyticsRevenueSection';
import { SellerAnalyticsFunnelSection } from '@/components/seller/analytics/SellerAnalyticsFunnelSection';
import { SellerAnalyticsBreakdownSection } from '@/components/seller/analytics/SellerAnalyticsBreakdownSection';
import { SellerAnalyticsAttentionSection } from '@/components/seller/analytics/SellerAnalyticsAttentionSection';
import { SellerAnalyticsCustomRangeSheet } from '@/components/seller/analytics/SellerAnalyticsCustomRangeSheet';

export default function SellerAnalyticsPage() {
  const router = useRouter();
  const { user, isGuest, sessionLoading } = useSession();
  const {
    counts,
    preset,
    setPreset,
    analytics,
    attention,
    data: a,
    funnelBase,
    customSheet,
    customDraft,
    setCustomDraft,
    customError,
    openCustomSheet,
    closeCustomSheet,
    applyCustom,
  } = useSellerAnalyticsWorkflow();

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <h1 className="text-screen-title text-text-primary">Analytics</h1>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      {/* Range selector — presets are exact windows; custom opens a
          bounded picker so nothing implies history that doesn't exist. */}
      <div
        className="mt-6 flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Date range"
      >
        {(['7d', '30d', '90d'] as const).map((p) => (
          <Chip key={p} selected={preset === p} onClick={() => setPreset(p)}>
            {p === '7d' ? '7 days' : p === '30d' ? '30 days' : '90 days'}
          </Chip>
        ))}
        <Chip selected={preset === 'custom'} onClick={openCustomSheet}>
          Custom
        </Chip>
        <span className="tnum ml-1 text-meta text-text-muted">
          {a ? `${shortDate(a.range.from)} – ${shortDate(a.range.to)}` : ''}
          {a?.clamped ? ' · clamped to available history' : ''}
        </span>
      </div>

      <StateGate
        domain="analytics"
        isLoading={sessionLoading || analytics.isLoading}
        isError={!isGuest && analytics.isError}
        isEmpty={Boolean(user) && !a}
        skeleton={
          <div role="status" className="mt-8 space-y-8" aria-busy aria-label="Loading analytics">
            <Skeleton className="h-48 w-full rounded-md" />
            <Skeleton className="h-40 w-full rounded-md" />
            <Skeleton className="h-32 w-full rounded-md" />
          </div>
        }
        onRetry={() => void analytics.refetch()}
        copy={{
          error: "Couldn't load analytics",
          errorRecovery: "The aggregates didn't come through — try again.",
        }}
      >
        {/* Auth wall — the aggregates are member-scoped; a guest failure
            used to read as a connection error. */}
        {!user ? (
          <EmptyState
            icon="profile"
            title="Sign in to see your analytics"
            subtitle="Revenue, demand and listing performance live on your seller account."
            actionLabel="Sign in"
            onAction={() => router.push('/auth')}
          />
        ) : a ? (
        <>
          {/* Revenue + demand funnel — the two demand reads sit
              side-by-side at lg (chart dominant, funnel the ledger). */}
          <div className="mt-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-10 xl:gap-16">
            <SellerAnalyticsRevenueSection data={a} />
            <SellerAnalyticsFunnelSection data={a} funnelBase={funnelBase} />
          </div>

          {/* Category mix + repeat buyers — the secondary reads pair up
              at lg rather than stacking full-width. */}
          <SellerAnalyticsBreakdownSection data={a} />

          {/* Needs attention — listings under the view floor in the
              selected range */}
          <SellerAnalyticsAttentionSection
            rows={attention.data}
            isLoading={attention.isLoading}
          />

          {a.demo ? (
            <p className="mt-8 text-meta text-text-muted">
              Demo data — aggregates are computed from this device&rsquo;s fixture closet and
              order book, not a live feed.
            </p>
          ) : null}
        </>
        ) : null}
      </StateGate>

      {/* Custom range — real ISO dates, validated */}
      <SellerAnalyticsCustomRangeSheet
        open={customSheet}
        onClose={closeCustomSheet}
        customDraft={customDraft}
        onChangeDraft={setCustomDraft}
        error={customError}
        onApply={applyCustom}
      />
    </div>
  );
}
