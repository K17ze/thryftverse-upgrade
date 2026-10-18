/**
 * Sticker chip renderer — drawing the pill a person drops onto a poster.
 *
 * The on-device image export draws text, media, decorative shapes and ink. A
 * hashtag sticker used to be refused even though it is the simplest object in
 * the composer: a rounded rectangle and one line of text, with no icon and no
 * image. That was a table entry, not a limit. This file draws it from the
 * numbers in `stickerChipGeometry.ts`, so the saved frame carries the pill the
 * person composed.
 */
import { Skia, BlendMode, ClipOp, TextAlign,
  type SkCanvas, type SkParagraph, type SkTypeface } from '@shopify/react-native-skia';
import { TEXT_REFERENCE_WIDTH } from './textTypography';
import { HASHTAG_CHIP, hashtagChipText } from './stickerChipGeometry';

export { HASHTAG_CHIP, hashtagChipText } from './stickerChipGeometry';

export interface ChipRenderLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: { tag?: unknown; backgroundColor?: unknown; textColor?: unknown; opacity?: unknown };
}

function layerAlpha(payload: ChipRenderLayer['payload']): number {
  return typeof payload.opacity === 'number' ? payload.opacity : 1;
}

export function drawHashtagLayer(
  canvas: SkCanvas,
  layer: ChipRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
): void {
  const text = hashtagChipText(layer.payload);
  if (!text || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;

  const typeface = typefaces.get(HASHTAG_CHIP.fontId);
  if (!typeface) throw new Error('The hashtag label face is not ready for export.');

  /* One scale rule, the one `drawTextLayer` uses: sticker geometry is authored
   * against a 360-wide canvas, so a 1080-wide export multiplies every layout
   * number by the same unit. */
  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(typeface, HASHTAG_CHIP.fontId);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = HASHTAG_CHIP.paddingX * unit;
  const paddingY = HASHTAG_CHIP.paddingY * unit;
  const lineBox = (HASHTAG_CHIP.lineHeight / HASHTAG_CHIP.fontSize) * HASHTAG_CHIP.fontSize * unit;
  /* The pill hugs its content the way the composed View does: the layer box is
   * the space it may occupy, `minWidth` is the floor it will not fall below,
   * and the box clips whatever does not fit. */
  const chipWidth = Math.max(HASHTAG_CHIP.minWidth * unit, boxWidth);
  const chipHeight = Math.max(paddingY * 2 + lineBox, boxHeight);
  const x = cx - chipWidth / 2;
  const y = cy - chipHeight / 2;
  const textWidth = Math.max(1, chipWidth - paddingX * 2);

  const background = Skia.Paint();
  background.setAntiAlias(true);
  background.setColor(Skia.Color(typeof layer.payload.backgroundColor === 'string' ? layer.payload.backgroundColor : 'transparent'));
  const foreground = Skia.Paint();
  foreground.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  foreground.setBlendMode(BlendMode.SrcOver);

  const paragraphs: SkParagraph[] = [];
  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  canvas.clipRect({ x: cx - boxWidth / 2, y: cy - boxHeight / 2, width: boxWidth, height: boxHeight }, ClipOp.Intersect, true);
  canvas.saveLayer(foreground);
  try {
    canvas.drawRRect({ rect: { x, y, width: chipWidth, height: chipHeight }, rx: HASHTAG_CHIP.radius * unit, ry: HASHTAG_CHIP.radius * unit }, background);
    const builder = Skia.ParagraphBuilder.Make({ textAlign: TextAlign.Left }, provider);
    try {
      builder.pushStyle({
        fontFamilies: [HASHTAG_CHIP.fontId],
        fontSize: HASHTAG_CHIP.fontSize * unit,
        // `heightMultiplier` is a multiple of the size; the published line box
        // is 16 at a 12 point size.
        heightMultiplier: HASHTAG_CHIP.lineHeight / HASHTAG_CHIP.fontSize,
        letterSpacing: HASHTAG_CHIP.letterSpacing * unit,
        color: Skia.Color(typeof layer.payload.textColor === 'string' ? layer.payload.textColor : '#ffffff'),
      });
      builder.addText(text);
      builder.pop();
      const paragraph = builder.build();
      paragraph.layout(textWidth);
      paragraphs.push(paragraph);
      paragraph.paint(canvas, x + paddingX, y + paddingY);
    } finally {
      builder.dispose();
    }
  } finally {
    canvas.restore();
    canvas.restore();
    background.dispose();
    foreground.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}
