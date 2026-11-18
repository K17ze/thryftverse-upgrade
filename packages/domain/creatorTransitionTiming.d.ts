export interface CreatorTransitionWindow {
  durationMs: number;
  minDurationMs: number;
  maxDurationMs: number;
}

export const CREATOR_TRANSITION_TIMING: Readonly<Record<string, CreatorTransitionWindow>>;

export function resolveCreatorTransitionWindowMs(
  id: string | null | undefined,
  overrideMs?: number,
): number;

export function creatorBoundaryWindowMs(params: {
  transitionId: string | null | undefined;
  transitionDurationMs?: number;
  accumulatedOutputMs: number;
  incomingSpanMs: number;
}): number;