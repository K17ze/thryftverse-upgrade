/**
 * drawingSmoothing — commit-time stroke point simplification.
 *
 * Snap parity (§A.4 `SolidPathBuilder` + `DrawingLineSmoothingUtils`): the
 * persisted stroke keeps only the points the smoothed curve needs. Raw touch
 * input arrives already distance-filtered (>2px apart) and renders through a
 * Catmull-Rom spline; this pass removes the residual jitter and near-collinear
 * points the spline would hide anyway, so stored drafts stay small without a
 * visible change to the rendered curve.
 *
 * Pure and deterministic — no RN imports, safe to unit-test and safe to call
 * from the UI-thread commit path.
 *
 * NOTE: never run this on emoji strokes — stamp layout derives spacing from
 * the raw point sequence.
 */

export interface StrokePoint {
  x: number;
  y: number;
}

/**
 * Default simplification tolerance in canvas px. Below ~1.5px the Catmull-Rom
 * spline swallows the deviation entirely; larger values start visibly
 * reshaping tight curves.
 */
export const STROKE_SIMPLIFY_TOLERANCE = 1.25;

/** Squared distance from point `p` to the segment `a`–`b`. */
function sqSegmentDistance(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    const px = p.x - a.x;
    const py = p.y - a.y;
    return px * px + py * py;
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  const px = p.x - cx;
  const py = p.y - cy;
  return px * px + py * py;
}

/**
 * Ramer–Douglas–Peucker simplification over the raw stroke points. Endpoints
 * are always preserved; the result is a subset of the input (no invented
 * points), so round-trip persistence stays exact.
 *
 * Iterative (explicit stack) so a very long stroke cannot overflow the call
 * stack. Points are returned in input order.
 */
export function simplifyStrokePoints(
  points: StrokePoint[],
  tolerance = STROKE_SIMPLIFY_TOLERANCE,
): StrokePoint[] {
  if (points.length <= 2) return points.slice();
  const sqTolerance = tolerance * tolerance;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxSq = -1;
    let farthest = -1;
    for (let i = first + 1; i < last; i++) {
      const distance = sqSegmentDistance(points[i]!, points[first]!, points[last]!);
      if (distance > maxSq) {
        maxSq = distance;
        farthest = i;
      }
    }
    if (farthest > 0 && maxSq > sqTolerance) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  const simplified: StrokePoint[] = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) simplified.push(points[i]!);
  }
  return simplified;
}
