import { fileURLToPath } from 'node:url';
import sharp, { type OverlayOptions } from 'sharp';
import { fontConfigFamily, resolveTextTypography, TEXT_BOX_DEFAULTS } from './textTypography.js';
import { textColorSegments, type TextColorRange } from './textColorRanges.js';
import { buildCaptionHighlightPath, type CaptionLineRect } from './captionHighlightPath.js';
import {
  normalizeTextTreatment, treatmentCopies, parseHexColor, type TreatmentColor,
} from './textTreatments.js';

const number = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function rgba(value: unknown, fallback = { r: 255, g: 255, b: 255, alpha: 1 }) {
  if (!value || typeof value !== 'object') return fallback;
  const c = value as Record<string, unknown>;
  return { r: Math.round(clamp(number(c.r, 1), 0, 1) * 255), g: Math.round(clamp(number(c.g, 1), 0, 1) * 255),
    b: Math.round(clamp(number(c.b, 1), 0, 1) * 255), alpha: clamp(number(c.a, 1), 0, 1) };
}
function pangoForegroundAlpha(alpha: number): number {
  // Supported builds can reject the documented upper bound of 65536. Stay
  // inside 16 bits without quantizing through an 8-bit RGBA color.
  return Math.max(1, Math.min(65535, Math.round(clamp(alpha, 0, 1) * 65535)));
}

/**
 * Text colour grammar shared with the legacy video path: a Creator colour
 * object, or a `#rgb`/`#rgba`/`#rrggbb`/`#rrggbbaa` string. A present-but-
 * malformed colour is refused rather than silently rendered white, and an
 * absent colour means white — the same rule the editor applies.
 */
function resolveTextColor(p: Record<string, unknown>): { hex: string; alpha: number } {
  if (p.fill !== undefined && typeof p.fill === 'object') {
    const c = rgba(p.fill);
    return { hex: `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, alpha: c.alpha };
  }
  if (p.textColor === undefined) return { hex: '#ffffff', alpha: 1 };
  const value = p.textColor;
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
    throw new Error('The authored text colour is unavailable');
  }
  const digits = value.slice(1);
  const expanded = digits.length % 2 === 1 ? [...digits].map((d) => d + d).join('') : digits;
  if (expanded.length === 8) {
    const alpha = parseInt(expanded.slice(6, 8), 16) / 255;
    return { hex: `#${expanded.slice(0, 6)}`, alpha };
  }
  return { hex: `#${expanded}`, alpha: 1 };
}

export interface AuthoredTextLayer {
  width: number; height: number; scale: number; opacity: number; payload: Record<string, unknown>;
}

/**
 * Renders every visible text layer — authored or legacy — with the exact
 * licensed bundled face, using the published text system from
 * `textTypography.ts`. A legacy layer (no `fontReferenceWidth`) resolves
 * exactly as the editor preview and the device export renderer resolve it:
 * the style preset supplies face, size, leading and tracking at the
 * reference width. Pango performs wrapping/shaping. Native Skia pixel
 * parity is a separate gate.
 */
export async function renderAuthoredText(layer: AuthoredTextLayer, canvasWidth: number, canvasHeight: number): Promise<Buffer> {
  const p = layer.payload;
  const typography = resolveTextTypography(p, canvasWidth, layer.scale);
  const unit = typography.unitScale;
  const width = Math.max(1, Math.round(layer.width * canvasWidth * layer.scale));
  const height = Math.max(1, Math.round(layer.height * canvasHeight * layer.scale));
  const fontSize = Math.max(1, typography.fontSize);
  const lineHeight = clamp(typography.lineHeight, 0.8, 3);
  const background = p.background && typeof p.background === 'object' ? p.background as Record<string, unknown> : undefined;
  const highlightBg = background?.style === 'highlight';
  // The inset the paragraph width is derived from, taken from the published
  // text system rather than repeated here: the canvas, the on-device exporter
  // and this renderer all subtract the same inset from the same box, so the
  // same caption wraps at the same width wherever it is drawn. The values are
  // the document schema's own defaults (8/4), which is what
  // `migrations.ts` writes when it turns a legacy `backgroundColor` into a
  // `background` object. For the joined 'highlight' silhouette the authored
  // padding pads each line rectangle instead of the wrap box — same rule the
  // editor canvas and the device exporter apply.
  const bgPadX = Math.max(0, number(background?.paddingX, TEXT_BOX_DEFAULTS.paddingX) * unit);
  const bgPadY = Math.max(0, number(background?.paddingY, TEXT_BOX_DEFAULTS.paddingY) * unit);
  const paddingX = highlightBg ? TEXT_BOX_DEFAULTS.paddingX * unit : bgPadX;
  const paddingY = highlightBg ? TEXT_BOX_DEFAULTS.paddingY * unit : bgPadY;
  const align: 'left' | 'right' | 'centre' = p.alignment === 'left' ? 'left' : p.alignment === 'right' ? 'right' : 'centre';
  const rawText = typeof p.text === 'string' ? p.text : '';
  const text = typography.uppercase ? rawText.toUpperCase() : rawText;
  const color = resolveTextColor(p);
  // `resolveTextColor` already returns the structured fill's alpha (or the
  // legacy textColor alpha). Apply it once to the glyph mask; multiplying by
  // `rgba(p.fill).alpha` here would square structured fill alpha.
  const fillAlpha = color.alpha;
  const hasColorRanges = p.colorRanges !== undefined;
  const colorRanges = hasColorRanges ? p.colorRanges as TextColorRange[] : undefined;
  const segments = hasColorRanges ? textColorSegments(rawText, colorRanges) : [{ text: rawText, fill: undefined }];
  const family = fontConfigFamily(typography.fontId);
  const fontId = typography.fontId;
  const weight = fontId.includes('700') ? 'Bold' : fontId.includes('600') ? 'Semi-Bold' : '';
  const font = `${family} ${weight} ${fontId.endsWith('_Italic') ? 'Italic' : ''} ${fontSize}`;
  const markup = segments.map((segment) => {
    // Ranges address original UTF-16 source offsets. Segment first, then apply
    // uppercase so expansions such as ß → SS cannot shift later selections.
    const segmentText = typography.uppercase ? segment.text.toUpperCase() : segment.text;
    const segmentColor = segment.fill
      ? { hex: `#${[segment.fill.r, segment.fill.g, segment.fill.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`, alpha: segment.fill.a }
      : color;
    const foreground = segmentColor.hex;
    // Use Pango's explicit foreground alpha for every range. 8-bit RGBA
    // markup can round small nonzero alpha to 00, which some builds interpret
    // as unspecified and therefore opaque.
    const alpha = hasColorRanges ? ` alpha="${pangoForegroundAlpha(segmentColor.alpha)}"` : '';
    return `<span foreground="${foreground}"${alpha} letter_spacing="${Math.round(typography.letterSpacing * 1024)}"${p.underline ? ' underline="single"' : ''}>${escape(segmentText)}</span>`;
  }).join('');
  const textOptions = { font,
    fontfile: fileURLToPath(new URL(`../../../assets/creator-fonts/${fontId}.ttf`, import.meta.url)),
    width: Math.max(1, Math.round(width - paddingX * 2)), align, rgba: true,
    spacing: Math.round((lineHeight - 1) * fontSize), wrap: 'word-char' as const };
  const { data: opaqueFill, info } = await sharp({ text: { ...textOptions, text: markup } }).png().toBuffer({ resolveWithObject: true });
  // Pango does not accept a zero-alpha span. Keep glyph bounds independent
  // of fill alpha, then apply alpha to the fill alone (not its outline).
  const bitmap = !hasColorRanges && fillAlpha < 1 ? await sharp(opaqueFill).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}"><rect width="100%" height="100%" fill="white" opacity="${fillAlpha}"/></svg>`), blend: 'dest-in' }]).png().toBuffer() : opaqueFill;
  /* Composed glyph treatment (IG text_* catalog): the shared evaluator in
   * textTreatments.ts — vendored verbatim from thryft-media-export — turns
   * the authored id into tinted silhouette copies; this renderer's job is
   * to re-tint the glyph mask into each copy colour and stamp it at the
   * copy's offset, the same pass the canvas' underlay stack and the device
   * exporter's repainted paragraphs perform. */
  const treatment = normalizeTextTreatment(p.textTreatment);
  const treatmentFill: TreatmentColor = p.fill && typeof p.fill === 'object'
    ? {
        space: 'srgb',
        r: clamp(number((p.fill as Record<string, unknown>).r, 1), 0, 1),
        g: clamp(number((p.fill as Record<string, unknown>).g, 1), 0, 1),
        b: clamp(number((p.fill as Record<string, unknown>).b, 1), 0, 1),
        a: clamp(number((p.fill as Record<string, unknown>).a, 1), 0, 1),
      }
    : parseHexColor(typeof p.textColor === 'string' ? p.textColor : undefined)
      ?? { space: 'srgb', r: 1, g: 1, b: 1, a: 1 };
  const copies = treatment ? treatmentCopies(treatment, treatmentFill, fontSize) : [];
  const glyphMask = p.stroke || p.shadow || copies.length ? await sharp({ text: { ...textOptions,
    text: `<span foreground="#ffffff" letter_spacing="${Math.round(typography.letterSpacing * 1024)}">${escape(text)}</span>` } }).png().toBuffer() : bitmap;
  const x = align === 'left' ? paddingX : align === 'right' ? width - paddingX - info.width : (width - info.width) / 2;
  const y = Math.max(paddingY, (height - info.height) / 2);
  const overlays: OverlayOptions[] = [];
  /* Joined highlight underlay. sharp's Pango text API does not expose line
   * metrics, so the per-line boxes are recovered from the rendered glyph
   * bitmap itself: rows containing ink form bands (one per line, gaps split
   * at their midpoint to approximate the typographic line box), and each
   * band's column extremes give the line's horizontal extent — the same
   * inputs the canvas and device renderers read from their layout engines.
   * The shared path builder then traces the identical silhouette. */
  if (highlightBg && background) {
    const { data: raw, info: rawInfo } = await sharp(opaqueFill).raw().toBuffer({ resolveWithObject: true });
    const ch = rawInfo.channels;
    const ink = (px: number) => raw[px * ch + ch - 1]! > 8;
    const bands: Array<[number, number]> = [];
    let bandStart = -1;
    for (let row = 0; row < rawInfo.height; row++) {
      let hasInk = false;
      for (let col = 0; col < rawInfo.width; col++) {
        if (ink(row * rawInfo.width + col)) { hasInk = true; break; }
      }
      if (hasInk && bandStart < 0) bandStart = row;
      else if (!hasInk && bandStart >= 0) { bands.push([bandStart, row - 1]); bandStart = -1; }
    }
    if (bandStart >= 0) bands.push([bandStart, rawInfo.height - 1]);
    const rects: CaptionLineRect[] = [];
    for (let i = 0; i < bands.length; i++) {
      const [bandTop, bandBottom] = bands[i]!;
      let colMin = rawInfo.width; let colMax = -1;
      for (let row = bandTop; row <= bandBottom; row++) {
        for (let col = 0; col < rawInfo.width; col++) {
          if (ink(row * rawInfo.width + col)) {
            if (col < colMin) colMin = col;
            if (col > colMax) colMax = col;
          }
        }
      }
      if (colMax < colMin) continue;
      const lineTop = i === 0 ? bandTop : Math.round((bands[i - 1]![1] + bandTop) / 2);
      const lineBottom = i === bands.length - 1 ? bandBottom : Math.round((bandBottom + bands[i + 1]![0]) / 2);
      rects.push({
        left: x + colMin - bgPadX,
        top: y + lineTop - bgPadY,
        right: x + colMax + 1 + bgPadX,
        bottom: y + lineBottom + 1 + bgPadY,
      });
    }
    const d = buildCaptionHighlightPath(rects, {
      cornerRadius: Math.max(1, number(background.radius, TEXT_BOX_DEFAULTS.radius) * unit),
      alignment: align === 'centre' ? 'center' : align,
      rtl: false,
      snapUnit: fontSize * 0.2,
    });
    if (d) {
      const bg = rgba(background.color);
      overlays.push({ input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="${d}" fill="rgba(${bg.r},${bg.g},${bg.b},${bg.alpha})"/></svg>`),
        left: 0, top: 0 });
    }
  }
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
  /* Treatment copies paint beneath the shadow/stroke/fill — the IG compose
   * order — each a re-tint of the same glyph mask at its own offset; a copy
   * with a blur (lift) gets the same gaussian the shadow pass uses. */
  for (const copy of copies) {
    let buffer = await tint(copy.color);
    if (copy.blur > 0) buffer = await sharp(buffer).blur(clamp(copy.blur, 0.3, 100)).png().toBuffer();
    await place(buffer, x + copy.dx, y + copy.dy);
  }
  if (p.shadow && typeof p.shadow === 'object') {
    const shadow = p.shadow as Record<string, unknown>;
    let buffer = await tint(shadow.color);
    const blur = number(shadow.blur, 4) * unit;
    if (blur >= 0.3) buffer = await sharp(buffer).blur(clamp(blur, 0.3, 100)).png().toBuffer();
    await place(buffer, x + number(shadow.offsetX, 0) * unit, y + number(shadow.offsetY, 2) * unit);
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
    background: highlightBg ? { r: 0, g: 0, b: 0, alpha: 0 } :
      background ? rgba(background.color, { r: 0, g: 0, b: 0, alpha: 0 }) :
      typeof p.backgroundColor === 'string' ? p.backgroundColor : { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(overlays).png().toBuffer();
  const radius = Math.max(0, number(background?.radius, background ? TEXT_BOX_DEFAULTS.radius : 0) * unit);
  if (radius > 0 && !highlightBg) result = await sharp(result).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" rx="${radius}" fill="white"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  const opacity = clamp(layer.opacity * number(p.opacity, 1), 0, 1);
  if (opacity < 1) result = await sharp(result).composite([{ input: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white" opacity="${opacity}"/></svg>`), blend: 'dest-in' }]).png().toBuffer();
  return result;
}
