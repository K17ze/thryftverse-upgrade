import sharp from 'sharp';
import { displaceStrokePolyline, doodleFlickerAlpha, layoutBrushStamps, layoutDoodleSpecks, layoutPixelBlocks, resolveBrushLook, stampPhasePx, stampRotationDeg, whiteMixColor } from './brushGraph.js';
import { creatorEmojiArtwork } from './creatorEmojiArtwork.js';
// The same eight values the native app, the web app and the export renderer read. This file is a verbatim
// copy guarded by creator/__tests__/drawingDefaultsMirror.test.ts, the same mechanism the other seven vendored
// contract files use; a server that recovered different defaults would publish a drawing the app refuses to show.
import {
  DEFAULT_DRAW_TOOL,
  DEFAULT_EMOJI_CHARACTER,
  DEFAULT_EMOJI_ROTATION_RANGE,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
  DEFAULT_STROKE_COLOR,
  DEFAULT_STROKE_WIDTH,
} from './drawingDefaults.js';
import { layoutEmojiStamps } from './emojiStampLayout.js';
import { svgSolidColor } from './svgSolidColor.js';

interface DrawingLayer {
  width: number; height: number; scale: number; opacity: number;
  payload: Record<string, unknown>;
}
type Point = { x: number; y: number };

function finite(value: unknown, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid drawing geometry');
  return value;
}

/** Matches the creator's Catmull-Rom path in normalized drawing space. */
function pathData(points: Point[]): string {
  if (!points.length) return '';
  const first = points[0]; let path = `M${first.x},${first.y}`;
  if (points.length === 1) return `${path} L${first.x + 0.001},${first.y + 0.001}`;
  if (points.length === 2) return `${path} L${points[1].x},${points[1].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]; const p1 = points[i];
    const p2 = points[i + 1]; const p3 = points[i + 2] ?? p2;
    path += ` C${p1.x + (p2.x - p0.x) / 12},${p1.y + (p2.y - p0.y) / 12}`
      + ` ${p2.x - (p3.x - p1.x) / 12},${p2.y - (p3.y - p1.y) / 12} ${p2.x},${p2.y}`;
  }
  return path;
}

/** Rasterizes onto an isolated transparent surface: an eraser never removes media underneath. */
export async function renderDrawingLayer(layer: DrawingLayer, canvasWidth: number, canvasHeight: number): Promise<Buffer> {
  const width = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const height = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));
  if (!Number.isFinite(width * height) || width * height > 16_777_216) throw new Error('Drawing dimensions exceed the render limit');
  if (!Array.isArray(layer.payload['strokes'])) throw new Error('Required drawing strokes are missing');
  let image = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  for (const [index, raw] of layer.payload['strokes'].entries()) {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid drawing stroke');
    const stroke = raw as Record<string, unknown>;
    if (!Array.isArray(stroke['points'])) throw new Error('Invalid drawing points');
    const points = stroke['points'].map((rawPoint): Point => {
      if (!rawPoint || typeof rawPoint !== 'object') throw new Error('Invalid drawing point');
      const point = rawPoint as Record<string, unknown>;
      const x = finite(point['x'], NaN) * width; const y = finite(point['y'], NaN) * height;
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid drawing point');
      return { x, y };
    });
    if (!points.length) continue;
    const tool = stroke['tool'] ?? DEFAULT_DRAW_TOOL;
    if (!['pen', 'marker', 'highlighter', 'neon', 'glow', 'chalk', 'eraser', 'emoji',
      'wiggle', 'electricity', 'glitter', 'water', 'pixelate'].includes(String(tool))) {
      throw new Error('This drawing brush requires a compatible full renderer');
    }
    const sourceWidth = finite(stroke['sourceWidth'], width);
    const strokeWidth = finite(stroke['width'], DEFAULT_STROKE_WIDTH) * width / sourceWidth;
    if (sourceWidth <= 0 || strokeWidth <= 0 || !Number.isFinite(strokeWidth)) throw new Error('Invalid drawing width');
    const opacity = Math.max(0, Math.min(1, finite(stroke['opacity'], 1)));
    if (tool === 'emoji') {
      // A stroke that never declared a character, or declared the empty string, is the same stroke every app
      // surface draws: it recovers to the contract's default instead of being refused at the artwork lookup.
      const declared = typeof stroke['emoji'] === 'string' ? stroke['emoji'] : '';
      const artwork = creatorEmojiArtwork(declared.length > 0 ? declared : DEFAULT_EMOJI_CHARACTER,
        typeof stroke['emojiArtworkId'] === 'string' ? stroke['emojiArtworkId'] : undefined);
      const scale = width / sourceWidth;
      const size = finite(stroke['emojiSize'], DEFAULT_EMOJI_STAMP_SIZE) * scale;
      const fit = size / Math.max(artwork.width, artwork.height);
      const boundsW = artwork.width * fit; const boundsH = artwork.height * fit;
      const stamps = layoutEmojiStamps(points, finite(stroke['emojiSpacing'], DEFAULT_EMOJI_STAMP_SPACING) * scale,
        finite(stroke['emojiJitter'], DEFAULT_EMOJI_STAMP_JITTER), size, index,
        finite(stroke['emojiRotation'], DEFAULT_EMOJI_ROTATION_RANGE));
      const content = stamps.map(stamp => `<g transform="translate(${stamp.x} ${stamp.y}) rotate(${stamp.rotation})">`
        + artwork.svg.replace('<svg ', `<svg x="${-boundsW / 2}" y="${-boundsH / 2}" width="${boundsW}" height="${boundsH}" `)
        + '</g>').join('');
      const input = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
        + `<g opacity="${opacity}">${content}</g></svg>`)).png().toBuffer();
      image = await sharp(image).composite([{ input, blend: 'over' }]).png().toBuffer();
      continue;
    }
    const color = svgSolidColor(stroke['color'], DEFAULT_STROKE_COLOR);
    // The same brush graph every renderer runs: halo (dilated + gaussian
    // blur) under the white-mixed core, and a roughen filter chain
    // (displacement → tooth → erode → blur) where the look declares one.
    const resolved = resolveBrushLook(String(tool), strokeWidth, height);
    // Animated doodles degrade to their t = 0 frame on still export — the
    // documented contract, same as text animations. The shared evaluators
    // below are the identical functions the live canvas runs per tick.
    const anim = resolved.animated;
    const drawPoints = anim ? displaceStrokePolyline(points, anim, 0, index) : points;
    const frameAlpha = anim ? doodleFlickerAlpha(anim, 0, index) : 1;
    const d = pathData(drawPoints);
    const cap = resolved.cap === 'butt' ? 'butt' : 'round';
    const strokeAttrs = (w: number, c: string, a: number) =>
      `stroke="${c}" stroke-width="${w.toFixed(3)}" stroke-opacity="${a.toFixed(3)}"`
      + ` fill="none" stroke-linecap="${cap}" stroke-linejoin="round"`;
    const blend = resolved.core.blend === 'multiply' ? 'multiply'
      : resolved.core.blend === 'dstOut' ? 'dest-out' : 'over';
    const haloPath = resolved.halo
      ? `<path d="${d}" ${strokeAttrs(resolved.halo.width,
          svgSolidColor(whiteMixColor(color, resolved.halo.whiteMix), '#ffffff'),
          resolved.halo.alpha * opacity * frameAlpha)}`
        + ` filter="url(#halo${index})"/>`
      : '';
    const st = resolved.stamp;
    // Textured-stamp brushes draw the core as elliptical stamps from the
    // shared layout — same positions, tangent rotations and pressure
    // jitter the editors produce — not one swept path. Animated doodles
    // stamp along the frame's displaced points.
    const coreColorHex = svgSolidColor(whiteMixColor(color, resolved.core.whiteMix), '#ffffff');
    // Pixelate emits the stroke as grid-snapped blocks; glitter emits its
    // speck field — both the same shared layouts the editors run.
    const blocks = anim?.kind === 'pixelate' && anim.blockPx > 0
      ? layoutPixelBlocks(drawPoints, anim.blockPx, resolved.core.width / 2)
      : null;
    const specks = anim?.specks
      ? layoutDoodleSpecks(drawPoints, anim.specks, 0, index)
      : [];
    const corePath = blocks
      ? blocks.map(block => `<rect x="${(block.x - block.size / 2).toFixed(3)}"`
          + ` y="${(block.y - block.size / 2).toFixed(3)}"`
          + ` width="${block.size.toFixed(3)}" height="${block.size.toFixed(3)}"`
          + ` fill="${coreColorHex}" fill-opacity="${(resolved.core.alpha * frameAlpha * opacity).toFixed(3)}"/>`).join('')
      : st
        ? layoutBrushStamps(drawPoints, st.spacingPx, stampPhasePx(st, index),
            stampRotationDeg(st, index), st.rotationJitterDeg, st.sizeJitter,
            st.alphaJitter, index)
            .map(stamp => `<ellipse cx="${stamp.x.toFixed(3)}" cy="${stamp.y.toFixed(3)}"`
              + ` rx="${(st.halfLength * stamp.scale).toFixed(3)}" ry="${(st.halfWidth * stamp.scale).toFixed(3)}"`
              + ` fill="${coreColorHex}" fill-opacity="${(resolved.core.alpha * stamp.alpha * frameAlpha).toFixed(3)}"`
              + ` transform="rotate(${stamp.rotationDeg.toFixed(3)} ${stamp.x.toFixed(3)} ${stamp.y.toFixed(3)})"/>`)
            .join('')
        : `<path d="${d}" ${strokeAttrs(resolved.core.width,
            coreColorHex,
            resolved.core.alpha * frameAlpha)}${resolved.roughen ? '' : ` opacity="${opacity.toFixed(3)}"`}/>`;
    const speckColor = svgSolidColor(whiteMixColor(color, 0.85), '#ffffff');
    const speckSvg = specks
      .filter(speck => speck.alpha > 0.02)
      .map(speck => `<circle cx="${speck.x.toFixed(3)}" cy="${speck.y.toFixed(3)}"`
        + ` r="${speck.radiusPx.toFixed(3)}" fill="${speckColor}"`
        + ` fill-opacity="${(speck.alpha * frameAlpha * opacity).toFixed(3)}"/>`)
      .join('');
    const filters: string[] = [];
    if (resolved.halo) {
      // Enlarged region so the blurred halo is not clipped.
      filters.push(`<filter id="halo${index}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">`
        + `<feGaussianBlur stdDeviation="${resolved.halo.blurSigma.toFixed(3)}"/></filter>`);
    }
    let strokeSvg = `${haloPath}${corePath}${speckSvg}`;
    if (resolved.roughen) {
      const r = resolved.roughen;
      const seed = r.seed + index;
      const toothK = 6;
      const toothT = 1 - Math.max(0, Math.min(1, r.toothAmount));
      const displace = r.displacePx > 0
        ? `<feTurbulence type="fractalNoise" baseFrequency="${r.displaceFreq.toFixed(5)}" numOctaves="2" seed="${seed}" result="disp"/>`
          + `<feDisplacementMap in="SourceGraphic" in2="disp" scale="${r.displacePx.toFixed(3)}"`
          + ` xChannelSelector="R" yChannelSelector="G" result="displaced"/>`
        : '';
      // Ink-bleed dilate between displacement and the tooth mask.
      const markIn = r.displacePx > 0 ? 'displaced' : 'SourceGraphic';
      const dilate = r.dilatePx > 0
        ? `<feMorphology in="${markIn}" operator="dilate" radius="${r.dilatePx.toFixed(3)}" result="dilated"/>`
        : '';
      const toothedIn = r.dilatePx > 0 ? 'dilated' : markIn;
      filters.push(`<filter id="rough${index}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">`
        + displace
        + dilate
        + `<feTurbulence type="fractalNoise" baseFrequency="${r.toothFreq.toFixed(5)}" numOctaves="2" seed="${seed + 101}" result="toothN"/>`
        + `<feComponentTransfer in="toothN" result="toothA">`
        + `<feFuncA type="linear" slope="${toothK}" intercept="${(-toothK * toothT).toFixed(3)}"/></feComponentTransfer>`
        + `<feComposite in="${toothedIn}" in2="toothA" operator="in" result="toothed"/>`
        + `<feMorphology in="toothed" operator="erode" radius="${Math.max(0.1, r.erodeRadius).toFixed(3)}" result="eroded"/>`
        + `<feGaussianBlur in="eroded" stdDeviation="${r.blurSigma.toFixed(3)}"/>`
        + `</filter>`);
      strokeSvg = `<g filter="url(#rough${index})" opacity="${opacity.toFixed(3)}">${haloPath}${corePath}</g>`;
      if (st) {
        // Paper-fiber grain: an anisotropic turbulence mask composited over
        // the ROUGHENED field (outside the erode/blur, matching the editors'
        // layer order — erosion on a sparse mask field would swallow the
        // stroke at small render sizes).
        const fiberT = 1 - Math.max(0, Math.min(1, st.fiberAmount));
        filters.push(`<filter id="fiber${index}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">`
          + `<feTurbulence type="fractalNoise" baseFrequency="${st.fiberFreqX.toFixed(5)} ${st.fiberFreqY.toFixed(5)}"`
          + ` numOctaves="${st.fiberOctaves}" seed="${seed + st.seedOffset}" result="fiberN"/>`
          + `<feComponentTransfer in="fiberN" result="fiberA">`
          + `<feFuncA type="linear" slope="6" intercept="${(-6 * fiberT).toFixed(3)}"/></feComponentTransfer>`
          + `<feComposite in="SourceGraphic" in2="fiberA" operator="in"/>`
          + `</filter>`);
        strokeSvg = `<g filter="url(#fiber${index})">${strokeSvg}</g>`;
      }
    } else if (st) {
      // Stamp texture without a roughen chain — the fiber mask still
      // applies, inside its own filter.
      const fiberT = 1 - Math.max(0, Math.min(1, st.fiberAmount));
      filters.push(`<filter id="stamp${index}" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">`
        + `<feTurbulence type="fractalNoise" baseFrequency="${st.fiberFreqX.toFixed(5)} ${st.fiberFreqY.toFixed(5)}"`
        + ` numOctaves="${st.fiberOctaves}" seed="${index + st.seedOffset}" result="fiberN"/>`
        + `<feComponentTransfer in="fiberN" result="fiberA">`
        + `<feFuncA type="linear" slope="6" intercept="${(-6 * fiberT).toFixed(3)}"/></feComponentTransfer>`
        + `<feComposite in="SourceGraphic" in2="fiberA" operator="in"/>`
        + `</filter>`);
      strokeSvg = `<g filter="url(#stamp${index})" opacity="${opacity.toFixed(3)}">${haloPath}${corePath}</g>`;
    }
    const input = await sharp(Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
      + `<defs>${filters.join('')}</defs>${strokeSvg}</svg>`)).png().toBuffer();
    image = await sharp(image).composite([{ input, blend }]).png().toBuffer();
  }
  const alpha = Math.max(0, Math.min(1, layer.opacity * finite(layer.payload['opacity'], 1)));
  if (alpha === 1) return image;
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let offset = 3; offset < data.length; offset += 4) data[offset] = Math.round(data[offset] * alpha);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}
