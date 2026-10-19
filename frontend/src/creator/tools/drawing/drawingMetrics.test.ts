import { describe, expect, it } from 'vitest';
import { createDrawingMetrics, DRAWING_METRIC_KEYS } from './drawingMetrics';

describe('drawingMetrics — per-session drawTool counters', () => {
  it('zero-fills every Snap counter on a fresh session', () => {
    const metrics = createDrawingMetrics();
    const snapshot = metrics.snapshot();
    for (const key of DRAWING_METRIC_KEYS) {
      expect(snapshot[key]).toBe(0);
    }
    expect(Object.keys(snapshot).sort()).toEqual([...DRAWING_METRIC_KEYS].sort());
  });

  it('counts taps and effective undos independently — Snap tap/count split', () => {
    const metrics = createDrawingMetrics();
    metrics.increment('drawToolUndoButtonTapCount');
    metrics.increment('drawToolUndoButtonTapCount');
    metrics.increment('drawToolUndoCount');
    const snapshot = metrics.snapshot();
    expect(snapshot.drawToolUndoButtonTapCount).toBe(2);
    expect(snapshot.drawToolUndoCount).toBe(1);
  });

  it('supports weighted increments and isolated snapshots', () => {
    const metrics = createDrawingMetrics();
    metrics.increment('brushResizeCount', 3);
    const snapshot = metrics.snapshot();
    snapshot.brushResizeCount = 999;
    expect(metrics.snapshot().brushResizeCount).toBe(3);
  });

  it('reset returns every counter to zero for a new session', () => {
    const metrics = createDrawingMetrics();
    for (const key of DRAWING_METRIC_KEYS) metrics.increment(key);
    metrics.reset();
    const snapshot = metrics.snapshot();
    for (const key of DRAWING_METRIC_KEYS) {
      expect(snapshot[key]).toBe(0);
    }
  });
});
