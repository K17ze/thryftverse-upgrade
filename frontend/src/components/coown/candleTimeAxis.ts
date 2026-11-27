export interface CandleWindow {
  from: number;
  to: number;
  bucketMs: number;
}

/** Positions are candle centers in chronological order. Missing periods
 * keep their space, without inventing an observation or a volume bar. */
export function candleTimeAxis(timestamps: readonly number[], offset: number, width: number, window?: CandleWindow) {
  const plotWidth = Math.max(0, width);
  if (window && window.to > window.from && window.bucketMs > 0) {
    const span = window.to - window.from;
    const bodyWidth = Math.min(6, plotWidth * window.bucketMs / span * 0.72);
    const usableWidth = Math.max(0, plotWidth - bodyWidth);
    const centers = timestamps.map((time) => {
      const phase = Math.max(0, Math.min(1, (time - window.from) / span));
      return offset + bodyWidth / 2 + usableWidth * phase;
    });
    return { centers, bodyWidth };
  }
  const first = timestamps[0];
  const last = timestamps[timestamps.length - 1];
  const span = last - first;
  let smallestStep = span;
  for (let i = 1; i < timestamps.length; i += 1) {
    const step = timestamps[i] - timestamps[i - 1];
    if (step > 0) smallestStep = Math.min(smallestStep, step);
  }
  const bucketWidth = span > 0 ? plotWidth * smallestStep / (span + smallestStep) : plotWidth;
  const bodyWidth = Math.min(6, bucketWidth * 0.72);
  const centers = timestamps.map((time) => offset + (span > 0
    ? bucketWidth / 2 + (plotWidth - bucketWidth) * (time - first) / span
    : plotWidth / 2));
  return { centers, bodyWidth };
}

/** One run per uninterrupted sequence. A missing bar never draws an interpolated price. */
export function candleRuns(timestamps: readonly number[], bucketMs?: number) {
  const runs: number[][] = [];
  timestamps.forEach((time, index) => {
    const previous = timestamps[index - 1];
    if (index === 0 || (bucketMs != null && time - previous > bucketMs)) runs.push([]);
    runs[runs.length - 1].push(index);
  });
  return runs;
}

export function candleAxisPosition(candle: { t: number; periodStart?: number; periodEnd?: number }, window?: CandleWindow) {
  if (!window) return candle.t;
  // Older API versions supply the aligned start only. Clip the bucket to
  // the request before calculating its midpoint in either response shape.
  const start = Math.max(window.from, candle.periodStart ?? candle.t);
  const end = Math.min(window.to, candle.periodEnd ?? candle.t + window.bucketMs);
  return end > start ? start + (end - start) / 2 : candle.t;
}

/** Use the same positions for inspection and drawing. */
export function nearestCandleIndex(centers: readonly number[], x: number): number | null {
  if (!centers.length || !Number.isFinite(x)) return null;
  let nearest = 0;
  for (let i = 1; i < centers.length; i += 1) {
    if (Math.abs(centers[i] - x) < Math.abs(centers[nearest] - x)) nearest = i;
  }
  return nearest;
}
