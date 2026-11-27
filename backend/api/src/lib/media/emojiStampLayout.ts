import { DEFAULT_EMOJI_ROTATION_RANGE } from './drawingDefaults.js';

interface Point { x: number; y: number }
export interface EmojiStamp extends Point { rotation: number }
const noise = (seed: number) => { const value = Math.sin(seed * 12.9898) * 43758.5453; return value - Math.floor(value); };

/** Independent server implementation of the persisted exact-distance stamp contract. Its defaults come from
 * `drawingDefaults.ts`, the verbatim copy of the file the app trees read. */
export function layoutEmojiStamps(points: Point[], spacing: number, jitter: number, size: number,
  seed = 0, rotationRange = DEFAULT_EMOJI_ROTATION_RANGE): EmojiStamp[] {
  if (!points.length) return [];
  if (!Number.isFinite(spacing) || spacing <= 0 || !Number.isFinite(size) || size <= 0
    || !Number.isFinite(jitter) || !Number.isFinite(rotationRange)
    || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new Error('Invalid emoji drawing geometry');
  const stamp = (x: number, y: number, index: number): EmojiStamp => ({
    x: x + (noise(seed * 997 + index * 13) - 0.5) * jitter * size * 0.5,
    y: y + (noise(seed * 997 + index * 29) - 0.5) * jitter * size * 0.5,
    rotation: rotationRange === 0 ? 0 : (noise(seed * 997 + index * 41) - 0.5) * rotationRange * 2,
  });
  const result = [stamp(points[0].x, points[0].y, 0)]; let accumulated = 0; let index = 0;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]; const current = points[i];
    const dx = current.x - previous.x; const dy = current.y - previous.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (!distance) continue;
    accumulated += distance;
    while (accumulated >= spacing) {
      if (result.length >= 4096) throw new Error('Emoji stroke exceeds the render limit');
      const t = 1 - (accumulated - spacing) / distance;
      result.push(stamp(previous.x + dx * t, previous.y + dy * t, ++index)); accumulated -= spacing;
    }
  }
  return result;
}
