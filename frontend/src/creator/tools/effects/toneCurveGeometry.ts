import type { ToneCurvePoints } from './colorRecipeNodes';

const MIN_POINT_GAP = 0.015;
export const IDENTITY_TONE_POINTS: ToneCurvePoints = [[0, 0], [1, 1]];

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));

/** Use the same padded axes for hit testing, marks, and gesture coordinates. */
export function tonePointAt(x: number, y: number, width: number, height: number, inset: number): [number, number] {
  return [clamp((x - inset) / width), clamp(1 - (y - inset) / height)];
}

export function closestTonePoint(
  points: ToneCurvePoints,
  x: number,
  y: number,
  width: number,
  height: number,
  inset: number,
  radius: number,
): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  for (const [index, [input, output]] of points.entries()) {
    const distance = Math.hypot(input * width + inset - x, (1 - output) * height + inset - y);
    if (distance > bestDistance || (distance === bestDistance && best != null)) continue;
    best = index;
    bestDistance = distance;
  }
  return best;
}

export function addTonePoint(points: ToneCurvePoints, point: [number, number]): { points: ToneCurvePoints; index: number } | null {
  if (points.some(([x]) => Math.abs(x - point[0]) < MIN_POINT_GAP)) return null;
  return { points: [...points, point], index: points.length };
}

export function moveTonePoint(points: ToneCurvePoints, index: number, [x, y]: [number, number]): ToneCurvePoints {
  const point = points[index];
  if (!point) return points;
  const [input, output] = point;
  let nextX = input;
  if (input > 0 && input < 1) {
    let lower = 0;
    let upper = 1;
    for (const [neighborIndex, [neighbor]] of points.entries()) {
      if (index === neighborIndex) continue;
      if (neighbor <= input) lower = Math.max(lower, neighbor + MIN_POINT_GAP);
      else upper = Math.min(upper, neighbor - MIN_POINT_GAP);
    }
    // A legacy curve may contain neighboring samples closer than today's gap.
    // It can still be adjusted vertically without crossing those samples.
    if (lower <= upper && x !== input) nextX = clamp(x, lower, upper);
  }
  const nextY = clamp(y);
  if (nextX === input && nextY === output) return points;
  return points.map((candidate, i) => i === index ? [nextX, nextY] : candidate);
}
