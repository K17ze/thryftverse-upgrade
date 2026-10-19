/**
 * Sticker card renderer — drawing the question box a person drops on a poster.
 *
 * `stickerChipRenderer.ts` draws a single row. A question card is two blocks
 * stacked inside an outlined frame, so it needs a measured height: the prompt is
 * laid out first, and the frame grows around it the way the composed `View`
 * grows around its children. Everything numeric comes from
 * `stickerCardGeometry.ts`, which takes it from `layerContentShared.ts`,
 * `typography.v2.ts` and `designTokens.ts`; the colours that are not in the
 * document arrive in the `palette` argument, resolved by the caller from the same
 * theme the canvas is painted with.
 */
import { Skia, BlendMode, ClipOp, PaintStyle, TextAlign,
  type SkCanvas, type SkParagraph, type SkTypeface } from '@shopify/react-native-skia';
import { TEXT_REFERENCE_WIDTH } from './textTypography';
import { QUESTION_CARD, questionCardTexts, type CardTextPayload, type OverlayPalette } from './stickerCardGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from './stickerGlyphs';

export { QUESTION_CARD, CARD, questionCardTexts } from './stickerCardGeometry';
export type { OverlayPalette, CardTextPayload } from './stickerCardGeometry';

export interface CardRenderLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: CardTextPayload;
}

function layerAlpha(payload: CardRenderLayer['payload']): number {
  return typeof payload.opacity === 'number' ? payload.opacity : 1;
}

function colour(payload: CardRenderLayer['payload'], key: 'backgroundColor' | 'textColor', fallback: string): string {
  const value = payload[key];
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

export function drawQuestionLayer(
  canvas: SkCanvas,
  layer: CardRenderLayer,
  canvasWidth: number,
  canvasHeight: number,
  typefaces: Map<string, SkTypeface>,
  palette: OverlayPalette,
): void {
  const texts = questionCardTexts(layer.payload);
  if (!texts || layer.opacity <= 0 || layerAlpha(layer.payload) <= 0) return;
  const promptFace = typefaces.get(QUESTION_CARD.promptFace);
  const glyphFace = typefaces.get(STICKER_GLYPH_FACE);
  if (!promptFace) throw new Error('The card prompt face is not ready for export.');
  if (!glyphFace) throw new Error('The sticker icon face is not ready for export.');
  const chatGlyph = stickerGlyphCharacter(QUESTION_CARD.glyph);
  const sendGlyph = stickerGlyphCharacter(QUESTION_CARD.sendHintGlyph);
  if (!chatGlyph) throw new Error(`The ${QUESTION_CARD.glyph} icon is not available for export.`);
  if (!sendGlyph) throw new Error(`The ${QUESTION_CARD.sendHintGlyph} icon is not available for export.`);

  /* The same scale rule `drawTextLayer` and the chips use: card geometry is
   * authored against a 360-wide canvas. */
  const unit = canvasWidth / TEXT_REFERENCE_WIDTH * layer.scale;
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(promptFace, QUESTION_CARD.promptFace);
  provider.registerFont(glyphFace, STICKER_GLYPH_FACE);

  const boxWidth = layer.width * canvasWidth * layer.scale;
  const boxHeight = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth;
  const cy = layer.y * canvasHeight;
  const paddingX = QUESTION_CARD.paddingX * unit;
  const paddingY = QUESTION_CARD.paddingY * unit;
  const cardWidth = Math.max(QUESTION_CARD.minWidth * unit, boxWidth);
  const promptColor = colour(layer.payload, 'textColor', palette.textPrimary);
  const cardColor = colour(layer.payload, 'backgroundColor', palette.surface);

  const paragraphs: SkParagraph[] = [];
  const buildParagraph = (
    family: string, size: number, lineHeight: number, color: string, text: string,
    width: number, align: 'left' | 'center', letterSpacing = 0,
  ): SkParagraph => {
    const builder = Skia.ParagraphBuilder.Make(
      { textAlign: align === 'center' ? TextAlign.Center : TextAlign.Left }, provider,
    );
    try {
      builder.pushStyle({
        fontFamilies: [family],
        fontSize: size * unit,
        // `heightMultiplier` is a multiple of the size; the published line box is
        // `lineHeight` at `size`, which is what the component's role asks for.
        heightMultiplier: lineHeight / size,
        letterSpacing: letterSpacing * unit,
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

  // The prompt is measured before the frame is sized: the card is as tall as its
  // content, which is what a column of views does. `minWidth` is the floor the
  // frame will not fall below, and the layer box clips what does not fit.
  const promptWidth = Math.max(1, cardWidth - paddingX * 2);
  const prompt = buildParagraph(
    QUESTION_CARD.promptFace, QUESTION_CARD.promptSize, QUESTION_CARD.promptLineHeight,
    promptColor, texts.prompt, promptWidth, 'center',
  );
  const promptHeight = prompt.getHeight();
  const affordanceHeight = QUESTION_CARD.affordancePaddingY * 2 * unit + QUESTION_CARD.placeholderLineHeight * unit;
  const cardHeight = Math.max(paddingY * 2 + promptHeight + QUESTION_CARD.gap * unit + affordanceHeight, boxHeight);
  const x = cx - cardWidth / 2;
  const y = cy - cardHeight / 2;

  const affordanceX = x + paddingX;
  const affordanceWidth = Math.max(1, cardWidth - paddingX * 2);
  const affordanceY = y + paddingY + promptHeight + QUESTION_CARD.gap * unit;
  const affordancePadX = QUESTION_CARD.affordancePaddingX * unit;
  const glyphBox = QUESTION_CARD.glyphSize * unit;
  const gap = QUESTION_CARD.affordanceGap * unit;
  const sendHintBox = QUESTION_CARD.sendHintSize * unit;
  const sendCx = affordanceX + affordanceWidth - affordancePadX - sendHintBox / 2;
  const affordanceCentre = affordanceY + affordanceHeight / 2;

  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setColor(Skia.Color(cardColor));
  const outline = Skia.Paint();
  outline.setAntiAlias(true);
  outline.setStyle(PaintStyle.Stroke);
  outline.setStrokeWidth(QUESTION_CARD.borderWidth * unit);
  outline.setColor(Skia.Color(palette.border));
  const chrome = Skia.Paint();
  chrome.setAntiAlias(true);
  chrome.setColor(Skia.Color(palette.surfaceAlt));
  const ink = Skia.Paint();
  ink.setAlphaf(layer.opacity * layerAlpha(layer.payload));
  ink.setBlendMode(BlendMode.SrcOver);

  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  canvas.clipRect({ x: cx - boxWidth / 2, y: cy - boxHeight / 2, width: boxWidth, height: boxHeight }, ClipOp.Intersect, true);
  canvas.saveLayer(ink);
  try {
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: QUESTION_CARD.radius * unit, ry: QUESTION_CARD.radius * unit }, fill);
    canvas.drawRRect({ rect: { x, y, width: cardWidth, height: cardHeight }, rx: QUESTION_CARD.radius * unit, ry: QUESTION_CARD.radius * unit }, outline);
    prompt.paint(canvas, x + paddingX, y + paddingY);

    canvas.drawRRect({ rect: { x: affordanceX, y: affordanceY, width: affordanceWidth, height: affordanceHeight }, rx: QUESTION_CARD.affordanceRadius * unit, ry: QUESTION_CARD.affordanceRadius * unit }, chrome);
    const chat = buildParagraph(STICKER_GLYPH_FACE, QUESTION_CARD.glyphSize, QUESTION_CARD.glyphSize, palette.textSecondary, chatGlyph, glyphBox, 'left');
    chat.paint(canvas, affordanceX + affordancePadX, affordanceCentre - chat.getHeight() / 2);
    if (texts.placeholder) {
      const placeholderWidth = Math.max(1, affordanceWidth - affordancePadX * 2 - glyphBox - sendHintBox - gap * 2);
      const placeholder = buildParagraph(
        QUESTION_CARD.placeholderFace, QUESTION_CARD.placeholderSize, QUESTION_CARD.placeholderLineHeight,
        palette.textSecondary, texts.placeholder, placeholderWidth, 'left',
      );
      placeholder.paint(canvas, affordanceX + affordancePadX + glyphBox + gap, affordanceCentre - placeholder.getHeight() / 2);
    }
    canvas.drawCircle(sendCx, affordanceCentre, sendHintBox / 2, chrome);
    canvas.drawCircle(sendCx, affordanceCentre, sendHintBox / 2, outline);
    const send = buildParagraph(STICKER_GLYPH_FACE, QUESTION_CARD.sendHintGlyphSize, QUESTION_CARD.sendHintGlyphSize, palette.textMuted, sendGlyph, sendHintBox, 'center');
    send.paint(canvas, sendCx - sendHintBox / 2, affordanceCentre - send.getHeight() / 2);
  } finally {
    canvas.restore();
    canvas.restore();
    fill.dispose();
    outline.dispose();
    chrome.dispose();
    ink.dispose();
    provider.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
  }
}
