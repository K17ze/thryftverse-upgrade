import { BlendMode, ClipOp, PaintStyle, Skia, StrokeCap, StrokeJoin, BlurStyle, ColorChannel, TileMode, type SkCanvas, type SkSVG } from '@shopify/react-native-skia';
import { drawingPaintPasses, drawingWidthScale, emojiStrokeFields, traceDrawingPath, type DrawingStroke } from './drawingGeometry';
import { displaceStrokePolyline, doodleFlickerAlpha, layoutBrushStamps, layoutDoodleSpecks, layoutPixelBlocks, stampPhasePx, stampRotationDeg, toothColorMatrix, whiteMixColor, type ResolvedStamp } from './brushGraph';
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
        if (!['pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk', 'eraser', 'emoji',
          'wiggle', 'electricity', 'glitter', 'water', 'pixelate'].includes(stroke.tool)
          || !Number.isFinite(stroke.width) || stroke.width <= 0
          || (stroke.sourceWidth !== undefined && (!Number.isFinite(stroke.sourceWidth) || stroke.sourceWidth <= 0))
          || stroke.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
          throw new Error('This drawing contains invalid brush data. Your drawing is preserved.');
        }
        const points = stroke.points.map(point => ({ x: x + point.x * width, y: y + point.y * height }));
        if (stroke.tool === 'emoji') {
          const fields = emojiStrokeFields(stroke);
          const artwork = requireDrawingEmojiArtwork(fields.emoji, stroke.emojiArtworkId);
          const svg = emojiResources.get(artwork.sha256);
          if (!svg) throw new Error('Required emoji artwork was not loaded. Your drawing is preserved.');
          const scale = drawingWidthScale(stroke.sourceWidth, width);
          const size = fields.size * scale;
          const bounds = emojiArtworkBounds(artwork, size);
          const paint = Skia.Paint(); paint.setAlphaf(stroke.opacity ?? 1);
          canvas.saveLayer(paint);
          try {
            for (const stamp of layoutEmojiStamps(points, fields.spacing * scale,
              fields.jitter, size, index, fields.rotationRange)) {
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
        const strokeWidthPx = stroke.width * drawingWidthScale(stroke.sourceWidth, width);
        const resolved = drawingPaintPasses(stroke.tool, strokeWidthPx, height, stroke.opacity);
        // Animated doodles export their t = 0 frame — the documented
        // still-export contract (same as text animations), evaluated by
        // the identical shared functions the live canvas runs per tick.
        const anim = resolved.animated;
        const frameAlpha = anim ? doodleFlickerAlpha(anim, 0, index) : 1;
        const drawPoints = anim ? displaceStrokePolyline(points, anim, 0, index) : points;
        const path = Skia.Path.Make();
        traceDrawingPath(path, drawPoints);
        const blendOf = (b: string) => b === 'multiply' ? BlendMode.Multiply
          : b === 'dstOut' ? BlendMode.DstOut : BlendMode.SrcOver;
        const capOf = (c: string) => c === 'butt' ? StrokeCap.Butt : StrokeCap.Round;
        const drawPasses = (): void => {
          // Halo first (dilated + gaussian blur), then the white-mixed core.
          if (resolved.halo) {
            const hp = Skia.Paint();
            try {
              hp.setAntiAlias(true);
              hp.setColor(Skia.Color(whiteMixColor(stroke.color, resolved.halo.whiteMix)));
              hp.setAlphaf(resolved.halo.alpha * frameAlpha);
              hp.setBlendMode(BlendMode.SrcOver);
              hp.setStyle(PaintStyle.Stroke);
              hp.setStrokeWidth(resolved.halo.width);
              hp.setStrokeCap(capOf(resolved.cap));
              hp.setStrokeJoin(StrokeJoin.Round);
              hp.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, resolved.halo.blurSigma, false));
              canvas.drawPath(path, hp);
            } finally { hp.dispose(); }
          }
          // Textured-stamp brushes paint the core as elliptical stamps
          // laid out along the stroke — the same shared layout the editor
          // and server use — instead of one swept stroke.
          if (resolved.stamp) {
            const st: ResolvedStamp = resolved.stamp;
            const sp = Skia.Paint();
            try {
              sp.setAntiAlias(true);
              sp.setColor(Skia.Color(whiteMixColor(stroke.color, resolved.core.whiteMix)));
              sp.setBlendMode(blendOf(resolved.core.blend));
              for (const stamp of layoutBrushStamps(drawPoints, st.spacingPx, stampPhasePx(st, index),
                stampRotationDeg(st, index), st.rotationJitterDeg, st.sizeJitter, st.alphaJitter, index)) {
                canvas.save();
                try {
                  canvas.rotate(stamp.rotationDeg, stamp.x, stamp.y);
                  sp.setAlphaf(resolved.core.alpha * stamp.alpha * frameAlpha);
                  canvas.drawOval({
                    x: stamp.x - st.halfLength * stamp.scale,
                    y: stamp.y - st.halfWidth * stamp.scale,
                    width: 2 * st.halfLength * stamp.scale,
                    height: 2 * st.halfWidth * stamp.scale,
                  }, sp);
                } finally { canvas.restore(); }
              }
            } finally { sp.dispose(); }
            return;
          }
          // Pixelate draws the core as grid-snapped blocks — the shared
          // layout the editors and server run.
          if (anim?.kind === 'pixelate' && anim.blockPx > 0) {
            const bp = Skia.Paint();
            try {
              bp.setAntiAlias(true);
              bp.setColor(Skia.Color(whiteMixColor(stroke.color, resolved.core.whiteMix)));
              bp.setAlphaf(resolved.core.alpha * frameAlpha);
              bp.setBlendMode(blendOf(resolved.core.blend));
              for (const block of layoutPixelBlocks(drawPoints, anim.blockPx, resolved.core.width / 2)) {
                canvas.drawRect({
                  x: block.x - block.size / 2,
                  y: block.y - block.size / 2,
                  width: block.size,
                  height: block.size,
                }, bp);
              }
            } finally { bp.dispose(); }
          } else {
            const cp = Skia.Paint();
            try {
              cp.setAntiAlias(true);
              cp.setColor(Skia.Color(whiteMixColor(stroke.color, resolved.core.whiteMix)));
              cp.setAlphaf(resolved.core.alpha * frameAlpha);
              cp.setBlendMode(blendOf(resolved.core.blend));
              cp.setStyle(PaintStyle.Stroke);
              cp.setStrokeWidth(resolved.core.width);
              cp.setStrokeCap(capOf(resolved.cap));
              cp.setStrokeJoin(StrokeJoin.Round);
              canvas.drawPath(path, cp);
            } finally { cp.dispose(); }
          }
          // Glitter specks ride on top of the core — the same shared
          // path-anchored particle layout the editors run.
          if (anim?.specks) {
            const kp = Skia.Paint();
            try {
              kp.setAntiAlias(true);
              kp.setColor(Skia.Color(whiteMixColor(stroke.color, 0.85)));
              kp.setBlendMode(BlendMode.SrcOver);
              for (const speck of layoutDoodleSpecks(drawPoints, anim.specks, 0, index)) {
                if (speck.alpha <= 0.02) continue;
                kp.setAlphaf(speck.alpha * frameAlpha);
                canvas.drawOval({
                  x: speck.x - speck.radiusPx,
                  y: speck.y - speck.radiusPx,
                  width: speck.radiusPx * 2,
                  height: speck.radiusPx * 2,
                }, kp);
              }
            } finally { kp.dispose(); }
          }
        };
        try {
          if (!resolved.roughen) {
            drawPasses();
          } else {
            // Roughen graph: displacement → tooth (DstIn thresholded
            // turbulence) → erode → blur, all inside an isolated layer so
            // the DstIn tooth only eats this stroke.
            const r = resolved.roughen;
            const seed = r.seed + index;
            const outerPaint = Skia.Paint();
            const dispPaint = Skia.Paint();
            const dilatePaint = Skia.Paint();
            const toothPaint = Skia.Paint();
            const fiberPaint = Skia.Paint();
            try {
              outerPaint.setImageFilter(Skia.ImageFilter.MakeCompose(
                Skia.ImageFilter.MakeBlur(r.blurSigma, r.blurSigma, TileMode.Clamp, null),
                Skia.ImageFilter.MakeErode(Math.max(0.1, r.erodeRadius), Math.max(0.1, r.erodeRadius), null)));
              // Extra isolation layer so the paper-fiber DstIn rect can sit
              // OUTSIDE the erode/blur layer — masking the roughened field
              // after erosion, never feeding a sparse field into it.
              canvas.saveLayer();
              try {
                canvas.saveLayer(outerPaint);
                try {
                  // Ink-bleed dilate wraps the displaced mark (inner first):
                  // displace → dilate → tooth mask → erode → blur.
                  if (r.dilatePx > 0) {
                    dilatePaint.setImageFilter(Skia.ImageFilter.MakeDilate(
                      r.dilatePx, r.dilatePx, null));
                    canvas.saveLayer(dilatePaint);
                  }
                  try {
                    if (r.displacePx > 0) {
                      dispPaint.setImageFilter(Skia.ImageFilter.MakeDisplacementMap(
                        ColorChannel.R, ColorChannel.G, r.displacePx,
                        Skia.ImageFilter.MakeShader(
                          Skia.Shader.MakeTurbulence(r.displaceFreq, r.displaceFreq, 2, seed, 0, 0))));
                      canvas.saveLayer(dispPaint);
                    }
                    try { drawPasses(); }
                    finally { if (r.displacePx > 0) canvas.restore(); }
                  } finally { if (r.dilatePx > 0) canvas.restore(); }
                  toothPaint.setBlendMode(BlendMode.DstIn);
                  toothPaint.setShader(Skia.Shader.MakeTurbulence(r.toothFreq, r.toothFreq, 2, seed + 101, 0, 0));
                  toothPaint.setColorFilter(Skia.ColorFilter.MakeMatrix(toothColorMatrix(r.toothAmount)));
                  canvas.drawRect({ x, y, width, height }, toothPaint);
                } finally { canvas.restore(); }
                if (resolved.stamp) {
                  // Paper-fiber grain — anisotropic turbulence DstIn over the
                  // roughened stamp field, same params as every renderer.
                  const st = resolved.stamp;
                  fiberPaint.setBlendMode(BlendMode.DstIn);
                  fiberPaint.setShader(Skia.Shader.MakeTurbulence(st.fiberFreqX, st.fiberFreqY,
                    st.fiberOctaves, seed + st.seedOffset, 0, 0));
                  fiberPaint.setColorFilter(Skia.ColorFilter.MakeMatrix(toothColorMatrix(st.fiberAmount)));
                  canvas.drawRect({ x, y, width, height }, fiberPaint);
                }
              } finally { canvas.restore(); }
            } finally { outerPaint.dispose(); dispPaint.dispose(); dilatePaint.dispose(); toothPaint.dispose(); fiberPaint.dispose(); }
          }
        } finally { path.dispose(); }
      }
    } finally { canvas.restore(); }
  } finally { canvas.restore(); groupPaint.dispose(); }
}
