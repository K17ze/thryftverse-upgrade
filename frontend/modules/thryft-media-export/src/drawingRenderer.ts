import { BlendMode, ClipOp, PaintStyle, Skia, StrokeCap, StrokeJoin, type SkCanvas, type SkSVG } from '@shopify/react-native-skia';
import { drawingPaintPasses, drawingWidthScale, traceDrawingPath, type DrawingStroke } from './drawingGeometry';
import { emojiArtworkBounds, requireDrawingEmojiArtwork } from './drawingEmojiArtwork';
import { layoutEmojiStamps } from './emojiStampLayout';

interface DrawingLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: { strokes?: DrawingStroke[]; opacity?: number };
}

export function drawDrawingLayer(canvas: SkCanvas, layer: DrawingLayer, canvasWidth: number, canvasHeight: number,
  emojiResources: ReadonlyMap<string, SkSVG>): void {
  const strokes = layer.payload.strokes;
  if (!strokes) throw new Error('This drawing could not be loaded for export.');
  const width = layer.width * canvasWidth * layer.scale;
  const height = layer.height * canvasHeight * layer.scale;
  const x = layer.x * canvasWidth - width / 2;
  const y = layer.y * canvasHeight - height / 2;
  const alpha = Math.max(0, Math.min(1, layer.opacity * (layer.payload.opacity ?? 1)));
  if (alpha === 0) return;
  const groupPaint = Skia.Paint();
  groupPaint.setAlphaf(alpha);
  canvas.save();
  try {
    canvas.rotate(layer.rotation, layer.x * canvasWidth, layer.y * canvasHeight);
    canvas.clipRect({ x, y, width, height }, ClipOp.Intersect, true);
    canvas.saveLayer(groupPaint);
    try {
      for (let index = 0; index < strokes.length; index++) {
        const stroke = strokes[index];
        if (!stroke.points.length) continue;
        if (!['pen', 'marker', 'highlighter', 'neon', 'eraser', 'emoji'].includes(stroke.tool)
          || !Number.isFinite(stroke.width) || stroke.width <= 0
          || (stroke.sourceWidth !== undefined && (!Number.isFinite(stroke.sourceWidth) || stroke.sourceWidth <= 0))
          || stroke.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
          throw new Error('This drawing contains invalid brush data. Your drawing is preserved.');
        }
        const points = stroke.points.map(point => ({ x: x + point.x * width, y: y + point.y * height }));
        if (stroke.tool === 'emoji') {
          const artwork = requireDrawingEmojiArtwork(stroke.emoji ?? '', stroke.emojiArtworkId);
          const svg = emojiResources.get(artwork.sha256);
          if (!svg) throw new Error('Required emoji artwork was not loaded. Your drawing is preserved.');
          const scale = drawingWidthScale(stroke.sourceWidth, width);
          const size = (stroke.emojiSize ?? 32) * scale;
          const bounds = emojiArtworkBounds(artwork, size);
          const paint = Skia.Paint(); paint.setAlphaf(stroke.opacity ?? 1);
          canvas.saveLayer(paint);
          try {
            for (const stamp of layoutEmojiStamps(points, Math.max(4, (stroke.emojiSpacing ?? 24) * scale),
              stroke.emojiJitter ?? 0, size, index, stroke.emojiRotation ?? 15)) {
              canvas.save();
              try {
                canvas.rotate(stamp.rotation, stamp.x, stamp.y);
                canvas.translate(stamp.x - bounds.width / 2, stamp.y - bounds.height / 2);
                canvas.drawSvg(svg, bounds.width, bounds.height);
              } finally { canvas.restore(); }
            }
          } finally { canvas.restore(); paint.dispose(); }
          continue;
        }
        const path = Skia.Path.Make();
        traceDrawingPath(path, points);
        try {
          for (const pass of drawingPaintPasses(stroke.tool, stroke.opacity)) {
            const paint = Skia.Paint();
            try {
              paint.setAntiAlias(true);
              paint.setColor(Skia.Color(stroke.color));
              paint.setAlphaf(pass.alpha);
              paint.setBlendMode(pass.blend === 'plus' ? BlendMode.Plus : pass.blend === 'multiply' ? BlendMode.Multiply
                : pass.blend === 'dstOut' ? BlendMode.DstOut : BlendMode.SrcOver);
              paint.setStyle(PaintStyle.Stroke);
              paint.setStrokeWidth(stroke.width * drawingWidthScale(stroke.sourceWidth, width) * pass.width);
              paint.setStrokeCap(stroke.tool === 'highlighter' ? StrokeCap.Butt : StrokeCap.Round);
              paint.setStrokeJoin(StrokeJoin.Round);
              canvas.drawPath(path, paint);
            } finally { paint.dispose(); }
          }
        } finally { path.dispose(); }
      }
    } finally { canvas.restore(); }
  } finally { canvas.restore(); groupPaint.dispose(); }
}
