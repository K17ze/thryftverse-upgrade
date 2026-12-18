'use client';

/**
 * Audience — the follower vs discovery split (web port of native
 * CreatorAnalyticsAudience, commit 4d47a3bd).
 *
 * Renders only when the backend served a real split; a null audience
 * renders nothing. The suppressed callout (the hero's) covers the absent
 * case — this component never invents a split, and the two are mutually
 * exclusive: audience-or-callout, never both, never neither.
 *
 * Denominator honesty: the "of N" figure is the split's own classified
 * total (follower + non-follower), never the summary's headline views —
 * the two agree today because every ingested event carries a viewer, and
 * if that ever changes the split states its own population instead of
 * silently misquoting the headline. Aggregates only: no viewer identity
 * exists in the payload.
 */

import type { AudienceSplit } from '@/lib/api/services/creatorAnalytics';
import { formatCount } from '@/lib/utils/format';
import { MetricLine } from './CreatorAnalyticsPrimitives';

export function CreatorAnalyticsAudience({
  audience,
}: {
  audience: AudienceSplit | null | undefined;
}) {
  if (!audience) return null;

  const classifiedViews = audience.followerViews + audience.nonFollowerViews;
  const classifiedEngagement =
    audience.followerEngagement + audience.nonFollowerEngagement;

  const showEngagement = classifiedEngagement > 0;

  return (
    <section className="mt-3" aria-label="Audience">
      <MetricLine
        label="Followers"
        value={`${formatCount(audience.followerViews)} of ${formatCount(classifiedViews)} views`}
        last={!showEngagement}
      />
      {showEngagement ? (
        <MetricLine
          label="Engagement"
          value={`${formatCount(audience.followerEngagement)} of ${formatCount(classifiedEngagement)}`}
          last
        />
      ) : null}
    </section>
  );
}