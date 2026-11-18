/**
 * Canonical creator transition timing — the single timing contract shared by
 * every surface that folds transition boundaries into a timeline.
 *
 * Native authoring (frontend/modules/thryft-media-export/src/transitionGraph.ts)
 * and backend export (backend/api/src/lib/media/transitionGraph.ts) carry render
 * specs alongside these same windows; the parity test in
 * creatorTransitionTiming.test.cjs parses both tables and fails on any drift,
 * so a window can never mean one thing in the editor and another in export.
 * The web timeline model consumes this module directly.
 *
 * Semantics (FFmpeg xfade / buildXfadeChain): a transition window is the
 * OVERLAP of the outgoing page tail and the incoming page head. The authored
 * override wins, clamped to the preset bounds; a window that does not fit
 * strictly inside both neighbouring spans degrades to a plain cut (0).
 */
'use strict';

/** @type {Record<string, { durationMs: number, minDurationMs: number, maxDurationMs: number }>} */
const CREATOR_TRANSITION_TIMING = {
  "cut": { durationMs: 0, minDurationMs: 0, maxDurationMs: 0 },
  "fade": { durationMs: 300, minDurationMs: 120, maxDurationMs: 1500 },
  "dissolve": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "slide": { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  "zoom": { durationMs: 300, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "flash": { durationMs: 200, minDurationMs: 100, maxDurationMs: 1000 },
  "spin": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "slide-right": { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  "slide-up": { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  "slide-down": { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-right": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-up": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-down": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "cube": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "exposure": { durationMs: 450, minDurationMs: 150, maxDurationMs: 1500 },
  "blur": { durationMs: 350, minDurationMs: 120, maxDurationMs: 1500 },
  "glitch": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1500 },
  "checkerboard": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "light-wipe": { durationMs: 450, minDurationMs: 150, maxDurationMs: 1500 },
  "scanner": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "jump-cut": { durationMs: 400, minDurationMs: 120, maxDurationMs: 1200 },
  "blinds-horizontal": { durationMs: 500, minDurationMs: 120, maxDurationMs: 1500 },
  "blinds-vertical": { durationMs: 500, minDurationMs: 120, maxDurationMs: 1500 },
  "unfold": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "scroll": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "fall": { durationMs: 600, minDurationMs: 150, maxDurationMs: 1500 },
  "rock": { durationMs: 700, minDurationMs: 200, maxDurationMs: 1500 },
  "center-wipe": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "shape-wipe": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "diagonal-wipe": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-oval-in": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-oval-out": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-circle-in": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "wipe-circle-out": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "heart-wipe": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "gel-fill": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "slide-bounce": { durationMs: 450, minDurationMs: 120, maxDurationMs: 1500 },
  "datamosh": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "morph-flow": { durationMs: 600, minDurationMs: 150, maxDurationMs: 1500 },
  "frames": { durationMs: 600, minDurationMs: 150, maxDurationMs: 1500 },
  "fireflies": { durationMs: 700, minDurationMs: 200, maxDurationMs: 1500 },
  "ripple": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "rotate-warp": { durationMs: 600, minDurationMs: 150, maxDurationMs: 1500 },
  "scanner-vertical": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "spray-reveal": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "brush-reveal": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
  "doodles": { durationMs: 550, minDurationMs: 150, maxDurationMs: 1500 },
  "clone-slide-h": { durationMs: 700, minDurationMs: 200, maxDurationMs: 1500 },
  "clone-slide-v": { durationMs: 700, minDurationMs: 200, maxDurationMs: 1500 },
  "emphasis": { durationMs: 500, minDurationMs: 150, maxDurationMs: 1500 },
};

/**
 * Effective window length for a preset: authored override clamped into the
 * preset bounds, else the preset default. Unknown/empty ids resolve to 0.
 * Mirrors native resolveTransitionDurationMs exactly.
 */
function resolveCreatorTransitionWindowMs(id, overrideMs) {
  const spec = id ? CREATOR_TRANSITION_TIMING[id] : undefined;
  if (!spec) return 0;
  if (typeof overrideMs !== 'number' || !Number.isFinite(overrideMs)) {
    return spec.durationMs;
  }
  return Math.max(spec.minDurationMs, Math.min(spec.maxDurationMs, overrideMs));
}

/**
 * The time a page boundary consumes on the output timeline. Mirrors native
 * effectiveBoundaryWindowMs and the backend buildXfadeChain rule: the window
 * must fit STRICTLY inside the folded output so far and the incoming span;
 * an edge-touching window is a concat (cut), never a clamped fake.
 */
function creatorBoundaryWindowMs(params) {
  const resolved = resolveCreatorTransitionWindowMs(params.transitionId, params.transitionDurationMs);
  if (
    resolved <= 0
    || resolved >= params.accumulatedOutputMs
    || resolved >= params.incomingSpanMs
  ) {
    return 0;
  }
  return resolved;
}

module.exports = {
  CREATOR_TRANSITION_TIMING,
  resolveCreatorTransitionWindowMs,
  creatorBoundaryWindowMs,
};