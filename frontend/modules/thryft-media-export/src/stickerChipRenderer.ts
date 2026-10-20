/**
 * Sticker chip renderer — drawing the pill a person drops onto a poster.
 *
 * The on-device image export draws text, media, decorative shapes and ink. It
 * used to refuse every poster sticker: that was a table entry, not a limit. A
 * hashtag is a rounded rectangle and one line of text (`HashtagLayerContent.tsx`),
 * a location, a time and a link add one glyph from the same icon set the
 * interface uses, and all of them are built from numbers this app already
 * publishes. This file draws them from `stickerChipGeometry.ts` so the saved
 * frame carries the pill the person composed.
 */
import { Skia, BlendMode, TextAlign,
  type SkCanvas, type SkParagraph, type SkTypeface } from '@shopify/react-native-skia';
import { TEXT_REFERENCE_WIDTH } from './textTypography';
import { clipCardArea } from './stickerCardRenderer';
import {
  CHIP_GEOMETRY, HASHTAG_CHIP, LOCATION_CHIP, TIME_CHIP, LINK_CHIP, CHIP_SCRIM,
  hashtagChipText, locationChipText, timeChipText, linkChipText, type ChipTextPayload,
} from './stickerChipGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from './stickerGlyphs';

export {
  HASHTAG_CHIP, LOCATION_CHIP, TIME_CHIP, LINK_CHIP,
  hashtagChipText, locationChipText, timeChipText, linkChipText,
} from './stickerChipGeometry';

export interface ChipRenderLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: ChipTextPayload & { backgroundColor?: unknown; textColor?: unknown; opacity?: unknown };
}

interface ChipSpec {
  text: string;
  /** The character drawn before the label, or null for a pill with no glyph. */
  glyph: string | null;
  /** Inset and floor width, per kind: `LinkLayerContent.tsx:16-20` insets this
   *  pill wider than the others, so the inset is not a family-wide number. */
  paddingX: number;
  paddingY: number;
  /** Glyph box in authored points; ignored when `glyph` is null. */
  glyphSize: number;
  gap: number;
  minWidth: number;
  background: string;
  foreground: string;
}

function layerAlpha(payload: ChipRenderLayer['payload']): number {
  return typeof payload.opacity === 'number' ? payload.opacity : 1;
}

function colour(payload: ChipRenderLayer['payload'], key: 'backgroundColor' | 'textColor', fallback: string): string {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function paintChip(
  canvas: SkCanvas,
  layer: ChipRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  spec: ChipSpec,
): void {
  const labelFace = typefaces.get(CHIP_GEOMETRY.fontId);
  const glyphFace = spec.glyph ? typefaces.get(STICKER_GLYPH_FACE) : null;
  if (spec.glyph && !glyphFace) throw new Error('The sticker icon face is not ready for export.');
  if (!labelFace) throw new Error('The sticker label face is not ready for export.');

  /* One scale rule, the one `drawTextLayer` uses: sticker geometry is authored
   * against a 360-wide canvas, so a 1080-wide export multiplies every layout
   * number by the same unit. */
  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(labelFace, CHIP_GEOMETRY.fontId);
  if (glyphFace) provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = spec.paddingX * unit;
  const paddingY = spec.paddingY * unit;
  const glyphBox = spec.glyph ? spec.glyphSize * unit : 0;
  const gap = spec.glyph ? spec.gap * unit : 0;
  const lineBox = (CHIP_GEOMETRY.lineHeight / CHIP_GEOMETRY.fontSize) * CHIP_GEOMETRY.fontSize * unit;
  /* The pill hugs its content the way the composed View does: the layer box is the space it was placed in,
   * `minWidth` is the floor it will not fall below, and nothing inside it is cut. The published frame's
   * `pill(...)` is the same shape drawn to the same measured box, so the clip is the pill's own rectangle
   * rather than the authored one — the rule `clipCardArea` exists to state. */
  const chipWidth = Math.max(spec.minWidth * unit, boxWidth);
  const chipHeight = Math.max(paddingY * 2 + lineBox, boxHeight);
  const x = cx - chipWidth / 2;
  const y = cy - chipHeight / 2;
  const labelX = x + paddingX + glyphBox + gap;
  const labelWidth = Math.max(1, chipWidth - paddingX * 2 - glyphBox - gap);

  const background = Skia.Paint();
  background.setAntiAlias(true);
  background.setColor(Skia.Color(spec.background));
  const foreground = Skia.Paint();
  foreground.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  foreground.setBlendMode(BlendMode.SrcOver);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (family: string, size: number, color: string, text: string, width: number): SkParagraph => {
    const builder = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left }, provider);
    try {
      builder.pushStyle({
        fontFamilies: [family],
        fontSize: size * unit,
        // `heightMultiplier` is a multiple of the size; the published line box
        // is 16 at a 12 point label.
        heightMultiplier: CHIP_GEOMETRY.lineHeight / CHIP_GEOMETRY.fontSize,
        /* A pill's words carry the tracking its component declared, and `CHIP_GEOMETRY` records that
         * as none: all four label styles name a family and a size on a plain object and no letter
         * spacing. The glyph run carries no typographic tracking in any case. */
        letterSpacing: family === CHIP_GEOMETRY.fontId ? CHIP_GEOMETRY.letterSpacing * unit : 0,
        color: Skia.Color(color),
      });
      builder.addText(text);
      builder.pop();
      const paragraph = builder.build();
      paragraph.layout(width);
      paragraphs.push(paragraph);
      return paragraph;
    } finally {
      builder.dispose();
    }
  };

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  clipCardArea(canvas, { x, y, width: chipWidth, height: chipHeight }, 0);
  canvas.saveLayer(foreground);
  try {
    canvas.drawRRect({ rect: { x, y, width: chipWidth, height: chipHeight }, rx: CHIP_GEOMETRY.radius * unit, ry: CHIP_GEOMETRY.radius * unit }, background);
    if (spec.glyph && glyphFace) {
      const glyph = buildParagraph(STICKER_GLYPH_FACE, spec.glyphSize, spec.foreground, spec.glyph, glyphBox);
      glyph.paint(canvas, x + paddingX, y + (chipHeight - glyph.getHeight()) / 2);
    }
    const label = buildParagraph(CHIP_GEOMETRY.fontId, CHIP_GEOMETRY.fontSize, spec.foreground, spec.text, labelWidth);
    label.paint(canvas, labelX, y + (chipHeight - label.getHeight()) / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    background.dispose();
    foreground.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}

export function drawHashtagLayer(
  canvas: SkCanvas, layer: ChipRenderLayer, canvasWidth: number, canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
): void {
  const text = hashtagChipText(layer.payload);
  if (!text || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  paintChip(canvas, layer, canvasWidth, canvasHeight, typefaces, {
    text, glyph: null, paddingX: HASHTAG_CHIP.paddingX, paddingY: HASHTAG_CHIP.paddingY,
    glyphSize: 0, gap: 0, minWidth: HASHTAG_CHIP.minWidth,
    background: colour(layer.payload, 'backgroundColor', CHIP_SCRIM.background),
    foreground: colour(layer.payload, 'textColor', CHIP_SCRIM.text),
  });
}

export function drawLocationLayer(
  canvas: SkCanvas, layer: ChipRenderLayer, canvasWidth: number, canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
): void {
  const text = locationChipText(layer.payload);
  if (!text || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const glyph = stickerGlyphCharacter(LOCATION_CHIP.glyph);
  if (!glyph) throw new Error(`The ${LOCATION_CHIP.glyph} icon is not available for export.`);
  // The composer paints this pill from the theme (`LocationLayerContent.tsx:21`),
  // and the published palette gives the same values in both themes.
  paintChip(canvas, layer, canvasWidth, canvasHeight, typefaces, {
    text, glyph, paddingX: LOCATION_CHIP.paddingX, paddingY: LOCATION_CHIP.paddingY,
    glyphSize: LOCATION_CHIP.glyphSize, gap: LOCATION_CHIP.gap, minWidth: LOCATION_CHIP.minWidth,
    background: CHIP_SCRIM.background,
    foreground: CHIP_SCRIM.text,
  });
}

export function drawTimeLayer(
  canvas: SkCanvas, layer: ChipRenderLayer, canvasWidth: number, canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
): void {
  const text = timeChipText(layer.payload);
  if (!text || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const glyph = stickerGlyphCharacter(TIME_CHIP.glyph);
  if (!glyph) throw new Error(`The ${TIME_CHIP.glyph} icon is not available for export.`);
  paintChip(canvas, layer, canvasWidth, canvasHeight, typefaces, {
    text, glyph, paddingX: TIME_CHIP.paddingX, paddingY: TIME_CHIP.paddingY,
    glyphSize: TIME_CHIP.glyphSize, gap: TIME_CHIP.gap, minWidth: TIME_CHIP.minWidth,
    background: colour(layer.payload, 'backgroundColor', TIME_CHIP.backgroundFallback),
    foreground: colour(layer.payload, 'textColor', TIME_CHIP.textFallback),
  });
}

export function drawLinkLayer(
  canvas: SkCanvas, layer: ChipRenderLayer, canvasWidth: number, canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
): void {
  const text = linkChipText(layer.payload);
  if (!text || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const glyph = stickerGlyphCharacter(LINK_CHIP.glyph);
  if (!glyph) throw new Error(`The ${LINK_CHIP.glyph} icon is not available for export.`);
  // Both colours come from the document (`LinkLayerContent.tsx:19,21-22`): the
  // sticker's own background and text colours, not a colour this module chose.
  paintChip(canvas, layer, canvasWidth, canvasHeight, typefaces, {
    text, glyph, paddingX: LINK_CHIP.paddingX, paddingY: LINK_CHIP.paddingY,
    glyphSize: LINK_CHIP.glyphSize, gap: LINK_CHIP.gap, minWidth: LINK_CHIP.minWidth,
    background: colour(layer.payload, 'backgroundColor', CHIP_SCRIM.background),
    foreground: colour(layer.payload, 'textColor', CHIP_SCRIM.text),
  });
}
