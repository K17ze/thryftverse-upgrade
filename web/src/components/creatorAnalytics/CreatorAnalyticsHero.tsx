'use client';

import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { formatCount } from '@/lib/utils/format';
import type { AnalyticsSummary } from '@/lib/api/services/creatorAnalytics';
import { CreatorAnalyticsAudience } from './CreatorAnalyticsAudience';
import {
  completenessLabel,
  completenessTone,
  formatDateRange,
  HeroDelta,
  SUPPRESSED_DIMENSION_LABELS,
  SUPPRESSED_REASON_LABELS,
} from './CreatorAnalyticsPrimitives';

interface CreatorAnalyticsHeroProps {
  summary: AnalyticsSummary;
  stalePeriod: boolean;
  heroThumbnail: string | null;
}

export function CreatorAnalyticsHero({
  summary,
  stalePeriod,
  heroThumbnail,
}: CreatorAnalyticsHeroProps) {
  return (
    <>
      {/* 1. Data freshness — completeness dot + watermark, always visible */}
      <div className="mt-6 flex items-center gap-2">
        <span
          aria-hidden
          className={`h-1.5 w-1.5 rounded-full bg-current ${completenessTone(summary.completeness)}`}
        />
        <span className="text-meta text-text-muted">
          {completenessLabel(summary.completeness)}
          {' · updated '}
          {new Date(summary.watermark).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
          })}
        </span>
      </div>

      {/* Period switch in flight — a quiet line, not a banner box */}
      {stalePeriod ? (
        <p className="mt-4 text-meta text-text-muted">
          Showing previous period · updating…
        </p>
      ) : null}

      {/* 2. Views hero — the stat is typography; a top-content thumb
          rides beside it as bare media, never a scrim behind the number. */}
      <section className="mt-5 flex items-center gap-4 sm:gap-5" aria-label="Views this period">
        {heroThumbnail ? (
          <span className="relative h-20 w-15 shrink-0 overflow-hidden rounded-md bg-surface-alt sm:h-24 sm:w-18">
            <AppImage
              src={heroThumbnail}
              alt="Top content this period"
              fill
              sizes="96px"
              fallbackIcon="image"
            />
          </span>
        ) : null}
        <div>
          <p className="text-meta text-text-secondary">Views</p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <span className="tnum text-screen-title font-bold text-text-primary">
              {formatCount(summary.summary.views.value)}
            </span>
            <HeroDelta changeRatio={summary.summary.views.changeRatio} />
          </div>
        </div>
      </section>

      {/* 3. Comparison context — one line, not per-metric badges */}
      <p className="mt-2 text-meta text-text-muted">
        {formatDateRange(summary.range)} vs {formatDateRange(summary.comparisonRange)}
      </p>

      {/* 4. Audience — the real split, or the suppressed callout.
          Mutually exclusive (the native's contract, commit 4d47a3bd):
          the split renders only when the backend served real data; the
          callout covers the suppressed case and disappears ONLY when the
          split renders — never both, never neither silently. */}
      {summary.audience ? (
        <CreatorAnalyticsAudience audience={summary.audience} />
      ) : summary.suppressedDimensions.length > 0 ? (
        <div className="mt-3 flex items-center gap-1.5">
          <Icon name="info" size={14} className="shrink-0 text-text-muted" />
          <p className="text-meta text-text-muted">
            {summary.suppressedDimensions
              .map(
                (d) =>
                  `${SUPPRESSED_DIMENSION_LABELS[d.dimension] ?? d.dimension} ${
                    SUPPRESSED_REASON_LABELS[d.reason] ?? 'unavailable'
                  }`,
              )
              .join(' · ')}
          </p>
        </div>
      ) : null}
    </>
  );
}
