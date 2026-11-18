/**
 * usePosterPageTransition — derive the active page transition from the
 * single PlaybackClock snapshot.
 *
 * The returned {@link ActiveTransition} is computed per clock emission (the
 * `currentTimeMs` React state already updates every RAF during playback and
 * every scrub), so the composited transition stays in lock-step with media
 * seek, overlay visibility, text animation, and keyframes — one clock.
 */

import { useMemo } from 'react';

import type { CreatorDocument } from '../../../core/projectStore/composition';
import type { ProjectedTimeline } from '../../../core/playback';
import { computeActiveTransition, type ActiveTransition } from '../../../core/playback/transitionTiming';

export function usePosterPageTransition(params: {
  document: CreatorDocument;
  projectedTimeline: ProjectedTimeline;
  currentTimeMs: number;
}): ActiveTransition | null {
  const { document, projectedTimeline, currentTimeMs } = params;
  return useMemo(
    () => computeActiveTransition(document, projectedTimeline, currentTimeMs),
    [document, projectedTimeline, currentTimeMs],
  );
}
