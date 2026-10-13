import sharp from 'sharp';
import { creatorEmojiArtwork } from './creatorEmojiArtwork.js';
import { layoutEmojiStamps } from './emojiStampLayout.js';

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
function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    const tool = stroke['tool'] ?? 'pen';
    if (!['pen', 'marker', 'highlighter', 'neon', 'eraser', 'emoji'].includes(String(tool))) {
      throw new Error('This drawing brush requires a compatible full renderer');
    }
    const sourceWidth = finite(stroke['sourceWidth'], width);
    const strokeWidth = finite(stroke['width'], 4) * width / sourceWidth;
    if (sourceWidth <= 0 || strokeWidth <= 0 || !Number.isFinite(strokeWidth)) throw new Error('Invalid drawing width');
    const opacity = Math.max(0, Math.min(1, finite(stroke['opacity'], 1)));
    if (tool === 'emoji') {
      const artwork = creatorEmojiArtwork(typeof stroke['emoji'] === 'string' ? stroke['emoji'] : '',
        typeof stroke['emojiArtworkId'] === 'string' ? stroke['emojiArtworkId'] : undefined);
      const scale = width / sourceWidth;
      const size = finite(stroke['emojiSize'], 32) * scale;
      const fit = size / Math.max(artwork.width, artwork.height);
      const boundsW = artwork.width * fit; const boundsH = artwork.height * fit;
      const stamps = layoutEmojiStamps(points, Math.max(4, finite(stroke['emojiSpacing'], 24) * scale),
        finite(stroke['emojiJitter'], 0), size, index, finite(stroke['emojiRotation'], 15));
      const content = stamps.map(stamp => `<g transform="translate(${stamp.x} ${stamp.y}) rotate(${stamp.rotation})">`
        + artwork.svg.replace('<svg ', `<svg x="${-boundsW / 2}" y="${-boundsH / 2}" width="${boundsW}" height="${boundsH}" `)
        + '</g>').join('');
      const input = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
        + `<g opacity="${opacity}">${content}</g></svg>`)).png().toBuffer();
      image = await sharp(image).composite([{ input, blend: 'over' }]).png().toBuffer();
      continue;
    }
    const color = escapeAttribute(typeof stroke['color'] === 'string' ? stroke['color'] : '#ffffff');
    const d = pathData(points);
    type Pass = { width: number; alpha: number; blend: 'over' | 'add' | 'multiply' | 'dest-out' };
    const passes: Pass[] = tool === 'eraser' ? [{ width: 2, alpha: 1, blend: 'dest-out' }]
      : tool === 'neon' ? [{ width: 3, alpha: 0.15 * opacity, blend: 'add' }, { width: 2, alpha: 0.3 * opacity, blend: 'add' },
        { width: 1, alpha: opacity, blend: 'over' }]
      : tool === 'highlighter' ? [{ width: 1.8, alpha: 0.3 * opacity, blend: 'multiply' }]
      : tool === 'marker' ? [{ width: 1.25, alpha: 0.6 * opacity, blend: 'over' }]
      : [{ width: 1, alpha: opacity, blend: 'over' }];
    const overlays = await Promise.all(passes.map(async pass => ({
      input: await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
        + `<path d="${d}" stroke="${color}" stroke-width="${strokeWidth * pass.width}" stroke-opacity="${pass.alpha}"`
        + ` fill="none" stroke-linecap="${tool === 'highlighter' ? 'butt' : 'round'}" stroke-linejoin="round"/></svg>`)).png().toBuffer(),
      blend: pass.blend,
    })));
    image = await sharp(image).composite(overlays).png().toBuffer();
  }
  const alpha = Math.max(0, Math.min(1, layer.opacity * finite(layer.payload['opacity'], 1)));
  if (alpha === 1) return image;
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let offset = 3; offset < data.length; offset += 4) data[offset] = Math.round(data[offset] * alpha);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}
