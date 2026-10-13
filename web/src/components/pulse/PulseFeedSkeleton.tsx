/**
 * PulseFeedSkeleton — the loading twin of the Pulse stage.
 *
 * A loading surface has exactly one job: occupy the geometry the real surface
 * will occupy, so nothing moves when data lands. That is why this file imports
 * the stage itself — `PulseStageLayout`, `PULSE_SLOT` and `PULSE_MEDIA_FRAME`
 * are the same constants `PulseFeed` renders. Two hand-written silhouettes
 * drift by construction: measured on 11 Oct, the old 430px dark card centred
 * in the viewport sat 190px left of the stage the feed actually builds
 * (x505→x315 at 1440, x745→x555 at 1920), so the media block jumped sideways
 * the instant the feed resolved. Sharing the frame makes that class of defect
 * unrepresentable rather than unlikely.
 *
 * Two truths follow from the shared frame and are deliberate:
 * • the media placeholder is dark-shimmered below `lg` (the stage canvas is
 *   `bg-scrim-ink` there) and uses the ordinary surface shimmer at `lg`,
 *   where the stage sits on the page canvas — a skeleton whose tone assumes
 *   one canvas reads as a foreign panel on the other;
 * • the details rail is mirrored block-for-block at the paddings
 *   `PulseContextPanel` uses, and stays `aria-hidden` (the stage sets that
 *   while loading): placeholder rows are geometry, not content, and assistive
 *   tech gets one honest status name instead of a paragraph of empty rows.
 *
 * Nothing here invents a creator, a price, a countdown or a count.
 */

import { type CSSProperties } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  PULSE_MEDIA_FRAME,
  PULSE_SLOT,
  PulseStageLayout,
  pulseSubjectVars,
} from './PulseStageLayout';

/** The media stage below `lg` is `bg-scrim-ink`; the light `.skeleton`
 *  gradient would read as a pale slab on it. Same shimmer rhythm, drawn at
 *  on-media alphas. */
const ON_MEDIA_SHIMMER = {
  background:
    'linear-gradient(100deg, rgba(255,255,255,0.08) 40%, rgba(255,255,255,0.16) 50%, rgba(255,255,255,0.08) 60%)',
  backgroundSize: '200% 100%',
};

/** One row of the panel's list grammar (`-mx-2` + `px-2 py-2`, 40px thumb,
 *  title line, trailing value) — the shape both "In this post" and
 *  "Up next" render. */
function PanelRow() {
  return (
    <div className="flex items-center gap-3 px-2 py-2">
      <Skeleton className="h-10 w-10 shrink-0 rounded-md" />
      <span className="min-w-0 flex-1">
        <Skeleton className="h-3.5 w-[62%]" />
      </span>
      <Skeleton className="h-3.5 w-12 shrink-0" />
    </div>
  );
}

export function PulseFeedSkeleton() {
  return (
    <PulseStageLayout
      loading
      stage={
        <div className={PULSE_SLOT}>
          {/* No card exists yet, so the placeholder reserves the envelope — the
              default frame `pulseSubjectVars(null)` yields and the largest
              subject the stage can hold. A real subject lands inside it; the
              stage, the rail and the controls do not move. */}
          <div style={pulseSubjectVars(null) as CSSProperties} className={PULSE_MEDIA_FRAME}>
            <div
              data-pulse-skeleton-media
              className="relative h-full w-full overflow-hidden bg-surface-alt md:rounded-xl lg:overflow-visible lg:rounded-xl"
            >
              <Skeleton
                className="absolute inset-0 rounded-none lg:hidden"
                style={ON_MEDIA_SHIMMER}
              />
              <Skeleton className="absolute inset-0 hidden rounded-xl lg:block" />

              {/* Creator row — the card's own, which retreats to the details
                  rail at `lg` (that row is `lg:hidden` there). */}
              <div className="absolute inset-x-0 top-0 flex items-center gap-2.5 px-4 pt-4 lg:hidden">
                <Skeleton className="h-9 w-9 rounded-full" />
                <div className="flex-1">
                  <Skeleton className="h-3.5 w-28" />
                  <Skeleton className="mt-1.5 h-3 w-14" />
                </div>
                <Skeleton className="h-8 w-20 rounded-md" />
              </div>

              {/* Action rail — same box and same repositioning as PulseCard:
                  inside the media's bottom-right below `lg`, in the stage's
                  outer gutter at `lg`. */}
              <div className="absolute bottom-6 right-1.5 flex flex-col items-center gap-2 px-1.5 lg:bottom-auto lg:right-[var(--pulse-action-inset)] lg:top-1/2 lg:-translate-y-1/2">
                <Skeleton className="h-7 w-7 rounded-full" />
                <Skeleton className="h-3 w-6" />
                <Skeleton className="h-6 w-6 rounded-full" />
                <Skeleton className="h-6 w-6 rounded-full" />
              </div>

              {/* Caption + shoppable strip placeholders, below `lg` only —
                  at `lg` the caption and chips belong to the rail. */}
              <div className="absolute inset-x-0 bottom-0 pb-5 pl-4 pr-16 pt-16 lg:hidden">
                <Skeleton className="h-4 w-3/4" />
                <div className="mt-3 flex gap-2">
                  <Skeleton className="h-9 w-36 rounded-md" />
                  <Skeleton className="h-9 w-28 rounded-md" />
                </div>
              </div>
            </div>
          </div>
        </div>
      }
      details={
        <div>
          <div className="px-5 pb-5 pt-5">
            <div className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <span className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="mt-1.5 h-3 w-20" />
                </span>
                <Skeleton className="h-9 w-20 rounded-md" />
              </span>
            </div>
            <Skeleton className="mt-4 h-5 w-[78%]" />
            <Skeleton className="mt-2 h-5 w-[52%]" />
            <Skeleton className="mt-2 h-3 w-[38%]" />
            <Skeleton className="mt-3 h-4 w-[46%]" />
            <Skeleton className="mt-4 h-11 w-full rounded-md" />
          </div>
          <section className="border-t border-border-subtle px-5 py-4">
            <Skeleton className="h-3 w-24" />
            <div className="-mx-2 mt-2">
              <PanelRow />
              <PanelRow />
            </div>
          </section>
          <section className="border-t border-border-subtle px-5 py-4">
            <div className="flex items-baseline justify-between">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-10" />
            </div>
            <div className="-mx-2 mt-2">
              <PanelRow />
              <PanelRow />
              <PanelRow />
            </div>
          </section>
        </div>
      }
    />
  );
}
