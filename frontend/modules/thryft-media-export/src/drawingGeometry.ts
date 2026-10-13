export interface DrawingStroke {
  points: Array<{ x: number; y: number }>;
  color: string;
  width: number;
  tool: 'pen' | 'marker' | 'highlighter' | 'neon' | 'eraser' | 'emoji';
  opacity?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  emoji?: string;
  emojiSize?: number;
  emojiSpacing?: number;
  emojiJitter?: number;
  emojiRotation?: number;
  emojiArtworkId?: string;
}

interface DrawingPathWriter {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): unknown;
}

/** The same Catmull-Rom curve is used while drawing, replaying and exporting. */
export function traceDrawingPath(path: DrawingPathWriter, points: Array<{ x: number; y: number }>, tension = 0.5): void {
  'worklet';
  if (points.length === 0) return;
  path.moveTo(points[0].x, points[0].y);
  if (points.length === 1) {
    // A round-capped, nonzero segment makes a tap visible on every renderer.
    path.lineTo(points[0].x + 0.001, points[0].y + 0.001);
    return;
  }
  if (points.length === 2) { path.lineTo(points[1].x, points[1].y); return; }
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i]; const p2 = points[i + 1]; const p3 = points[i + 2] ?? p2;
    path.cubicTo(p1.x + (p2.x - p0.x) * tension / 6, p1.y + (p2.y - p0.y) * tension / 6,
      p2.x - (p3.x - p1.x) * tension / 6, p2.y - (p3.y - p1.y) * tension / 6, p2.x, p2.y);
  }
}

export function drawingWidthScale(sourceWidth: number | undefined, renderedWidth: number): number {
  return sourceWidth && Number.isFinite(sourceWidth) && sourceWidth > 0 ? renderedWidth / sourceWidth : 1;
}

export function drawingPaintPasses(tool: DrawingStroke['tool'], opacity = 1) {
  const alpha = Math.max(0, Math.min(1, opacity));
  type Pass = { width: number; alpha: number; blend: 'srcOver' | 'multiply' | 'plus' | 'dstOut' };
  const passes: Pass[] = tool === 'eraser' ? [{ width: 2, alpha: 1, blend: 'dstOut' }]
    : tool === 'neon' ? [{ width: 3, alpha: 0.15 * alpha, blend: 'plus' },
      { width: 2, alpha: 0.3 * alpha, blend: 'plus' }, { width: 1, alpha, blend: 'srcOver' }]
    : tool === 'highlighter' ? [{ width: 1.8, alpha: 0.3 * alpha, blend: 'multiply' }]
    : tool === 'marker' ? [{ width: 1.25, alpha: 0.6 * alpha, blend: 'srcOver' }]
    : [{ width: 1, alpha, blend: 'srcOver' }];
  return passes;
}
