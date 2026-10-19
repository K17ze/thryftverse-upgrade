/**
 * drawingMetrics — per-session interaction counters for the drawing tool.
 *
 * Snap parity (§A.4 `brushResizeCount`, `drawToolUndoButtonTapCount`,
 * `drawToolUndoCount`): the draw tool counts how it was used during a
 * session and reports the counters once when the session closes — never
 * per-gesture, so analytics cannot stall the stroke pipeline.
 *
 * Pure module — no RN imports. `createDrawingMetrics` returns a collector;
 * the workspace increments it and flushes the snapshot through
 * `CreatorAnalytics.drawingSession` on session end.
 */

export const DRAWING_METRIC_KEYS = [
  /** Size-slider commits (Snap `brushResizeCount`). */
  'brushResizeCount',
  /** Undo-button taps, including taps while nothing was undoable. */
  'drawToolUndoButtonTapCount',
  /** Undo operations that actually restored state (Snap `drawToolUndoCount`). */
  'drawToolUndoCount',
  /** Redo-button taps, including taps while nothing was redoable. */
  'drawToolRedoButtonTapCount',
  /** Redo operations that actually restored state. */
  'drawToolRedoCount',
  /** Confirmed clear-all operations. */
  'drawToolClearCount',
  /** Brush-pill selections. */
  'brushSwitchCount',
  /** Colors committed from the gradient bars. */
  'gradientBarColorPickCount',
] as const;

export type DrawingMetricKey = (typeof DRAWING_METRIC_KEYS)[number];

export type DrawingMetricsSnapshot = Record<DrawingMetricKey, number> & {
  /** Strokes in the document when the session ended. */
  strokesDrawn?: number;
  /** Wall-clock session length in ms. */
  sessionDurationMs?: number;
};

export interface DrawingMetrics {
  /** Increment a counter (default +1). */
  increment: (key: DrawingMetricKey, by?: number) => void;
  /** Current counter values — all keys present, zero-filled. */
  snapshot: () => Record<DrawingMetricKey, number>;
  /** Return all counters to zero (new session). */
  reset: () => void;
}

function zeroed(): Record<DrawingMetricKey, number> {
  const counts = {} as Record<DrawingMetricKey, number>;
  for (const key of DRAWING_METRIC_KEYS) counts[key] = 0;
  return counts;
}

export function createDrawingMetrics(): DrawingMetrics {
  let counts = zeroed();
  return {
    increment(key, by = 1) {
      counts[key] += by;
    },
    snapshot() {
      return { ...counts };
    },
    reset() {
      counts = zeroed();
    },
  };
}
