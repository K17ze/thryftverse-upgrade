import { fileURLToPath } from 'node:url';
import sharp, { type OverlayOptions } from 'sharp';

const FONT_IDS = new Set(['Anton_400Regular', 'BebasNeue_400Regular', 'Caveat_400Regular',
  'Inter_400Regular', 'Inter_600SemiBold', 'Inter_700Bold', 'Inter_400Regular_Italic',
  'Inter_600SemiBold_Italic', 'Inter_700Bold_Italic', 'PlayfairDisplay_400Regular',
  'PlayfairDisplay_700Bold', 'PlayfairDisplay_400Regular_Italic', 'PlayfairDisplay_700Bold_Italic']);
const number = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function rgba(value: unknown, fallback = { r: 255, g: 255, b: 255, alpha: 1 }) {
  if (!value || typeof value !== 'object') return fallback;
  const c = value as Record<string, unknown>;
  return { r: Math.round(clamp(number(c.r, 1), 0, 1) * 255), g: Math.round(clamp(number(c.g, 1), 0, 1) * 255),
    b: Math.round(clamp(number(c.b, 1), 0, 1) * 255), alpha: clamp(number(c.a, 1), 0, 1) };
}

export interface AuthoredTextLayer {
  width: number; height: number; scale: number; opacity: number; payload: Record<string, unknown>;
}

/** Renders explicit authoring units with the exact licensed bundled face.
 * Pango performs wrapping/shaping. Native Skia pixel parity is a separate gate. */
export async function renderAuthoredText(layer: AuthoredTextLayer, canvasWidth: number, canvasHeight: number): Promise<Buffer> {
  const p = layer.payload;
  const fontId = typeof p.fontFamilyId === 'string' ? p.fontFamilyId : '';
  if (!FONT_IDS.has(fontId)) throw new Error('The authored text font is unavailable');
  const referenceWidth = number(p.fontReferenceWidth, 0);
  if (referenceWidth < 128 || referenceWidth > 10000) throw new Error('Invalid text authoring width');
  const unit = canvasWidth / referenceWidth * layer.scale;
  const width = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const height = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));
  const fontSize = Math.max(1, number(p.fontSize, 15) * unit);
  const lineHeight = clamp(number(p.lineHeight, 1.3), 0.8, 3);
  const background = p.background && typeof p.background === 'object' ? p.background as Record<string, unknown> : undefined;
  const paddingX = Math.max(0, number(background?.paddingX, 10) * unit);
  const paddingY = Math.max(0, number(background?.paddingY, 6) * unit);
  const align: 'left' | 'right' | 'centre' = p.alignment === 'left' ? 'left' : p.alignment === 'right' ? 'right' : 'centre';
  const rawText = typeof p.text === 'string' ? p.text : '';
  const text = p.textStyle === 'compact' ? rawText.toUpperCase() : rawText;
  const fill = rgba(p.fill);
  const color = p.fill ? `#${[fill.r, fill.g, fill.b].map(v => v.toString(16).padStart(2, '0')).join('')}`
    : typeof p.textColor === 'string' && /^#[0-9a-f]{6}$/i.test(p.textColor) ? p.textColor : '#ffffff';
  const family = fontId.startsWith('PlayfairDisplay') ? 'Playfair Display' : fontId.startsWith('BebasNeue') ? 'Bebas Neue' : fontId.split('_')[0];
  const weight = fontId.includes('700') ? 'Bold' : fontId.includes('600') ? 'Semi-Bold' : '';
  const font = `${family} ${weight} ${fontId.endsWith('_Italic') ? 'Italic' : ''} ${fontSize}`;
  const markup = `<span foreground="${color}" letter_spacing="${Math.round(number(p.letterSpacing, 0) * unit * 1024)}"${p.underline ? ' underline="single"' : ''}>${escape(text)}</span>`;
  const textOptions = { font,
    fontfile: fileURLToPath(new URL(`../../../assets/creator-fonts/${fontId}.ttf`, import.meta.url)),
    width: Math.max(1, Math.round(width - paddingX * 2)), align, rgba: true,
    spacing: Math.round((lineHeight - 1) * fontSize), wrap: 'word-char' as const };
  const { data: opaqueFill, info } = await sharp({ text: { ...textOptions, text: markup } }).png().toBuffer({ resolveWithObject: true });
  // Pango does not accept a zero-alpha span. Keep glyph bounds independent
  // of fill alpha, then apply alpha to the fill alone (not its outline).
  const bitmap = fill.alpha < 1 ? await sharp(opaqueFill).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}"><rect width="100%" height="100%" fill="white" opacity="${fill.alpha}"/></svg>`), blend: 'dest-in' }]).png().toBuffer() : opaqueFill;
  const glyphMask = p.stroke || p.shadow ? await sharp({ text: { ...textOptions,
    text: `<span foreground="#ffffff" letter_spacing="${Math.round(number(p.letterSpacing, 0) * unit * 1024)}">${escape(text)}</span>` } }).png().toBuffer() : bitmap;
  const x = align === 'left' ? paddingX : align === 'right' ? width - paddingX - info.width : (width - info.width) / 2;
  const y = Math.max(paddingY, (height - info.height) / 2);
  const overlays: OverlayOptions[] = [];
  const place = async (input: Buffer, left: number, top: number) => {
    const meta = await sharp(input).metadata();
    const sx = Math.max(0, -Math.round(left)), sy = Math.max(0, -Math.round(top));
    const dx = Math.max(0, Math.round(left)), dy = Math.max(0, Math.round(top));
    const w = Math.min((meta.width ?? 0) - sx, width - dx), h = Math.min((meta.height ?? 0) - sy, height - dy);
    if (w <= 0 || h <= 0) return;
    overlays.push({ input: await sharp(input).extract({ left: sx, top: sy, width: w, height: h }).png().toBuffer(), left: dx, top: dy });
  };
  const tint = async (colorValue: unknown) => sharp({ create: { width: info.width, height: info.height, channels: 4,
    background: rgba(colorValue) } }).composite([{ input: glyphMask, blend: 'dest-in' }]).png().toBuffer();
  if (p.shadow && typeof p.shadow === 'object') {
    const shadow = p.shadow as Record<string, unknown>;
    let buffer = await tint(shadow.color);
    const blur = number(shadow.blur, 0) * unit;
    if (blur >= 0.3) buffer = await sharp(buffer).blur(clamp(blur, 0.3, 100)).png().toBuffer();
    await place(buffer, x + number(shadow.offsetX, 0) * unit, y + number(shadow.offsetY, 0) * unit);
  }
  if (p.stroke && typeof p.stroke === 'object') {
    const stroke = p.stroke as Record<string, unknown>;
    const distance = number(stroke.width, 0) * unit;
    if (distance > 0) {
      const buffer = await tint(stroke.color);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        await place(buffer, x + dx! * distance, y + dy! * distance);
      }
    }
  }
  await place(bitmap, x, y);
  let result = await sharp({ create: { width, height, channels: 4,
    background: background ? rgba(background.color, { r: 0, g: 0, b: 0, alpha: 0 }) :
      typeof p.backgroundColor === 'string' ? p.backgroundColor : { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(overlays).png().toBuffer();
  const radius = Math.max(0, number(background?.radius, p.backgroundColor ? 4 : 0) * unit);
  if (radius > 0) result = await sharp(result).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" rx="${radius}" fill="white"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const opacity = clamp(layer.opacity * number(p.opacity, 1), 0, 1);
  if (opacity < 1) result = await sharp(result).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white" opacity="${opacity}"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  return result;
}
