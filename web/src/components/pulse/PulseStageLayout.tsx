'use client';

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/**
 * PulseStageLayout — one composition for the story stage and its loading twin.
 *
 * The stage is a two-column object: the media subject, and a details rail that
 * reads the same slot. Both columns come from one sizing rule, so they cannot
 * drift into two different layouts — the loading twin renders through this
 * component with the same `PULSE_SLOT` / `PULSE_MEDIA_FRAME` `PulseFeed` uses.
 *
 * The subject is sized from the canvas, not from a fixed pixel width. A story
 * feed whose media stays 480px on a 1920×1080 canvas puts the subject at 55%
 * of the height it has available and lets the composition float in margin; a
 * subject that grows with the canvas reads as the object it is. Growth is
 * bounded — legible on a laptop, never a stretched poster on an ultrawide.
 *
 * The stage publishes an envelope: the largest subject this canvas can hold.
 * Each card then takes the shape its own media declares inside it, through
 * `pulseSubjectVars` — the ratio comes from the model (`PulseCardModel.
 * mediaAspect`, resolved by the same helper the masonry feed and the PDP use),
 * not from a ratio the stage assumed. A stage that sizes every subject from a
 * frame it chose itself draws the same rectangle around a square photo and a
 * 2:3 one, and the subject pays for it in cropped sleeves or empty canvas.
 * When a source declares no ratio, the feed's default frame is used, which is
 * the honest fallback the media contract asks for rather than an invented fact.
 *
 * The rail and the control gutters are constants measured against the envelope,
 * not against any one card: chrome stays put while the subject inside it varies,
 * which is what a feed reads as calm.
 *
 * The same clamp is published twice on purpose: as a pure-CSS value in the
 * inline style (what the browser paints before any script runs) and as a
 * measured value in the layout effect (which knows the real chrome height, the
 * real viewport and the scrollbar). Two different formulas there would be a
 * layout shift at hydration — the stage would visibly grow when the page
 * becomes interactive. The measured pass refines a shape that is already right.
 */

/** Portrait frame of the feed's subjects — height : width. */
const MEDIA_RATIO = 0.8;
/** Ceiling: a product subject stays legible at this size; past it the frame is
 *  a poster and the details column is a long way from what it describes. */
const MEDIA_HEIGHT_MAX = 780;
/** Floor: below this the desktop stage is smaller than the story it presents,
 *  which happens when height, not width, is the binding constraint. */
const MEDIA_HEIGHT_FLOOR = 360;
/** Distance from a control block to the edge it belongs to: 44px of target
 *  plus 12px of breathing room. The two gutters are that distance twice, so
 *  the subject is centred in its column and the controls that live in the
 *  gutters — the step pair against the composition edge, the action rail out
 *  from the subject — sit the same distance from both. The composition width
 *  is the sum of these and the media, so a number derived from the canvas has
 *  to account for everything it is composed of. */
const STAGE_CONTROL = 56;
/** A control column is one 44px target wide, so the offset a control needs
 *  from the frame is the breathing distance plus its own width. The action rail
 *  was hung on the frame edge by the breathing distance alone, which put it 12px
 *  out from the subject while the step pair on the other side sat 56px out — the
 *  same gutter read as two different distances. */
const CONTROL_COLUMN = 44;
const ACTION_INSET = STAGE_CONTROL + CONTROL_COLUMN;
const STAGE_INSET = STAGE_CONTROL * 2;
const STAGE_GUTTER = STAGE_CONTROL * 2;
const STAGE_RAIL = 380;
const STAGE_FURNITURE = STAGE_INSET + STAGE_GUTTER + STAGE_RAIL;
/** Where the step pair sits: the inset minus the offset a control needs, so the
 *  two control columns are the same arithmetic mirrored rather than one number
 *  here and a tuned pixel value in the markup. */
const STEP_INSET = STAGE_INSET - ACTION_INSET;
/** Header + department nav at desktop, used only by the pre-measurement value;
 *  the measured pass reads the real offset instead of assuming it. */
const CHROME_HEIGHT_ASSUMED = 110;

/** Pre-measurement value of the measured clamp below, expressed in CSS.
 *  Deliberately height-only: CSS cannot see whether this browser has a
 *  scrollbar, so a viewport-width term here would disagree with the measured
 *  value on some platforms and settle at hydration. The width ceiling is
 *  structural instead — the frame is capped by its own column (max-w-full),
 *  and --pulse-stage-max leaves that column the room the media needs. */
const CSS_CLAMP =
  `clamp(0px, calc((100dvh - ${CHROME_HEIGHT_ASSUMED}px) * ${MEDIA_RATIO}), ${MEDIA_HEIGHT_MAX}px)`;

export const PULSE_MEDIA_FRAME =
  'h-full w-full max-w-107.5 md:py-3 lg:h-[var(--pulse-card-height)] lg:w-[var(--pulse-card-width)] lg:max-w-full lg:py-0';
// The gutters are read from the published variables rather than written as
// literals here: the composition width above is computed from the same
// numbers, and a slot whose padding can drift from the arithmetic it was
// sized for is an overflow waiting for the next breakpoint.
export const PULSE_SLOT =
  'flex h-full snap-start snap-always items-center justify-center lg:pl-[var(--pulse-stage-inset)] lg:pr-[var(--pulse-stage-gutter)]';

/**
 * The frame one subject takes inside the envelope, as custom properties on the
 * element that sizes it. Height first: the stage is bounded by the height the
 * canvas has, and the rail and gutters are measured against the envelope, so a
 * narrower subject must not move them. A ratio wider than the envelope is
 * capped by the envelope's width instead.
 *
 * The action rail hangs off the card, so a card narrower than the envelope
 * would drag it inward with the slack. Adding half the slack back keeps the
 * chrome where the stage put it: the subject is what varies between cards, not
 * the controls that read them.
 *
 * `null` — no declared ratio — resolves to the feed's default frame, which is
 * also the shape the loading twin reserves before any card exists.
 */
export function pulseSubjectVars(aspect: number | null): Record<string, string> {
  const ratio =
    typeof aspect === 'number' && Number.isFinite(aspect) && aspect > 0 ? aspect : MEDIA_RATIO;
  const width = `min(var(--pulse-media-width), calc(var(--pulse-media-height) * ${ratio}))`;
  return {
    '--pulse-card-width': width,
    '--pulse-card-height': `calc(${width} / ${ratio})`,
    '--pulse-action-inset': `calc(-${ACTION_INSET}px - ((var(--pulse-media-width) - (${width})) / 2))`,
  };
}

export function PulseStageLayout({ stage, details, loading = false }: {
  stage: ReactNode;
  details: ReactNode;
  loading?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const update = () => {
      // Document position is stable when the user scrolls to the footer.
      // Header rows and large text can change the actual chrome height.
      const top = root.getBoundingClientRect().top + window.scrollY;
      const available = Math.max(0, window.innerHeight - top);
      // Two ceilings, not one. A subject sized only by the height it has
      // available overflows its own column on a short wide window: the media
      // width is what the column has to hold, so the height is bounded by the
      // rail and gutters it shares the stage with. clientWidth, not innerWidth,
      // because this page scrolls vertically and the scrollbar is not canvas.
      const byHeight = available * MEDIA_RATIO;
      const byWidth =
        (document.documentElement.clientWidth - STAGE_FURNITURE) / MEDIA_RATIO;
      const mediaHeight = Math.round(
        Math.min(available, MEDIA_HEIGHT_MAX, Math.max(Math.min(MEDIA_HEIGHT_FLOOR, byHeight), Math.min(byHeight, byWidth))),
      );
      const mediaWidth = Math.round(mediaHeight * MEDIA_RATIO);
      root.style.setProperty('--pulse-viewport-height', `${available}px`);
      root.style.setProperty('--pulse-media-height', `${mediaHeight}px`);
      root.style.setProperty('--pulse-media-width', `${mediaWidth}px`);
      root.style.setProperty('--pulse-stage-max', `${mediaWidth + STAGE_FURNITURE}px`);
    };
    const observer = new ResizeObserver(update);
    const main = root.closest('main');
    if (main) observer.observe(main);
    for (const sibling of main?.parentElement?.children ?? []) {
      if (sibling !== main) observer.observe(sibling);
    }
    window.addEventListener('resize', update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);
  return (
    <div
      ref={ref}
      data-pulse-layout
      role={loading ? 'status' : undefined}
      aria-busy={loading || undefined}
      aria-label={loading ? 'Loading Pulse feed' : undefined}
      // The pre-measurement twin of the measured clamp above, and everything
      // derived from it reads --pulse-media-height, so the constants at the top
      // of this file are the only place the composition is expressed. The two
      // agree by construction: the CSS form knows only the viewport, the
      // measured form knows the real chrome and the scrollbar, and the width
      // ceiling is enforced structurally so a value CSS cannot know never has to.
      style={
        {
          '--pulse-viewport-height': `calc(100dvh - ${CHROME_HEIGHT_ASSUMED}px)`,
          '--pulse-media-height': CSS_CLAMP,
          '--pulse-media-width': `calc(var(--pulse-media-height) * ${MEDIA_RATIO})`,
          '--pulse-stage-max': `calc(var(--pulse-media-height) * ${MEDIA_RATIO} + ${STAGE_FURNITURE}px)`,
          '--pulse-stage-inset': `${STAGE_INSET}px`,
          '--pulse-stage-gutter': `${STAGE_GUTTER}px`,
          // Default for anything that has no card of its own (the loading
          // twin): the envelope position. pulseSubjectVars re-derives it per
          // card so a narrower subject does not pull the rail inward.
          '--pulse-action-inset': `${-ACTION_INSET}px`,
          '--pulse-step-inset': `${STEP_INSET}px`,
        } as CSSProperties
      }
      className="h-[calc(100dvh-4rem-76px)] md:h-[var(--pulse-viewport-height)] lg:mx-auto lg:flex lg:h-[var(--pulse-viewport-height)] lg:max-w-[var(--pulse-stage-max)]"
    >
      <div className="relative h-full bg-scrim-ink lg:min-w-0 lg:flex-1 lg:bg-background">
        {stage}
      </div>
      <aside
        aria-label="Post details"
        aria-hidden={loading || undefined}
        className="hidden h-full w-95 shrink-0 overflow-y-auto border-l border-border-subtle bg-background lg:block"
      >
        {details}
      </aside>
    </div>
  );
}
