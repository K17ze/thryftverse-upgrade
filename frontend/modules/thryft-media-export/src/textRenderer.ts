import { Skia, BlendMode, ClipOp, PaintStyle, TextAlign, TextDecoration, BlurStyle, type SkCanvas,
  type SkTypeface, type SkTextStyle, type SkParagraph, type SkMaskFilter } from '@shopify/react-native-skia';
import { resolveTextTypography, TEXT_BOX_DEFAULTS, type TextTypographyPayload } from './textTypography';
import { textColorSegments, type TextColorRange } from './textColorRanges';
import { buildCaptionHighlightPath } from './captionHighlightPath';
import { normalizeTextTreatment, treatmentCopies, parseHexColor, type TreatmentCopy } from './textTreatments';

type Color = { r: number; g: number; b: number; a: number };
export interface TextRenderLayer {
  x: number; y: number; width: number; height: number; scale: number; rotation: number; opacity: number;
  payload: TextTypographyPayload & {
    text?: string; textColor?: string; fill?: Color & { space?: 'srgb' }; opacity?: number; alignment?: string; underline?: boolean;
    colorRanges?: TextColorRange[];
    stroke?: { color: Color; width: number }; shadow?: { color: Color; blur: number; offsetX: number; offsetY: number };
    background?: { color: Color; radius: number; paddingX: number; paddingY: number; style?: 'block' | 'highlight' };
    backgroundColor?: string;
    /* Composed glyph treatment — the IG text_* catalog (extrude, block,
     * chromatic, offset, lift). Evaluated by the shared module into tinted
     * silhouette copies painted beneath the fill, identical to the canvas
     * underlay stack and the server renderer's mask re-tint. */
    textTreatment?: string;
    /* textAnimation is deliberately absent: export draws the text's rest
     * state — playback-time motion has no still-frame equivalent and the
     * preview is the only surface that runs it. */
  };
}
const rgba = (color: Color) => `rgba(${Math.round(color.r * 255)},${Math.round(color.g * 255)},${Math.round(color.b * 255)},${color.a})`;

/** Paragraph shaping provides multiline wrapping, alignment, spacing and
 * decorations; every glyph uses the exact bundled face loaded for the layer. */
export function drawTextLayer(canvas: SkCanvas, layer: TextRenderLayer, canvasWidth: number, canvasHeight: number,
  typefaces: Map<string, SkTypeface>): void {
  const p = layer.payload;
  if (!p.text || layer.opacity <= 0 || (p.opacity ?? 1) <= 0) return;
  /* One scale rule, shared by every renderer of the same document.
   * `layerScalesContent()` in the editor reports that a text layer's content
   * scales with the layer, and the preview applies that through the container
   * transform (`LayerRenderer`); the backend passes `layer.scale` straight
   * into this resolver (`creatorTextRenderer`). Taking the scale only for
   * authored payloads left a legacy layer at `scale: 1.6` drawing a 1.6x box
   * with 1.0x glyphs here — the box line below already multiplies by
   * `layer.scale` — so the exported frame disagreed with the canvas the user
   * actually composed. */
  const typography = resolveTextTypography(p, canvasWidth, layer.scale);
  const typeface = typefaces.get(typography.fontId);
  if (!typeface) throw new Error('The selected font is not ready for export.');
  const provider = Skia.TypefaceFontProvider.Make();
  provider.registerFont(typeface, typography.fontId);
  const width = layer.width * canvasWidth * layer.scale;
  const height = layer.height * canvasHeight * layer.scale;
  const cx = layer.x * canvasWidth, cy = layer.y * canvasHeight;
  const x = cx - width / 2, y = cy - height / 2;
  const unit = typography.unitScale;
  /* The inset is a layout number: it is subtracted from the box to give the
   * width this paragraph is wrapped to, so it has to be the same inset the
   * canvas reserves and the server reserves (`TEXT_BOX_DEFAULTS`, whose values
   * are the document schema's own defaults). A caption with no background used
   * to reserve 10/6 here and 12/8 on the canvas, which set the same text at
   * different line breaks in the exported frame than in the editor. */
  /* For the joined 'highlight' silhouette the authored background padding is
   * spent padding each line rectangle, not inseting the wrap box — so the
   * paragraph wraps at the same default inset the editor canvas uses, and the
   * same text breaks at the same lines on both surfaces. */
  const highlightBg = p.background?.style === 'highlight';
  const paddingX = (highlightBg ? TEXT_BOX_DEFAULTS.paddingX : p.background?.paddingX ?? TEXT_BOX_DEFAULTS.paddingX) * unit;
  const paddingY = (highlightBg ? TEXT_BOX_DEFAULTS.paddingY : p.background?.paddingY ?? TEXT_BOX_DEFAULTS.paddingY) * unit;
  const textWidth = Math.max(1, width - paddingX * 2);
  const segments = textColorSegments(p.text, p.colorRanges);
  const align = p.alignment === 'left' ? TextAlign.Left : p.alignment === 'right' ? TextAlign.Right
    : p.alignment === 'justify' ? TextAlign.Justify : TextAlign.Center;
  const style: SkTextStyle = { fontFamilies: [typography.fontId], fontSize: typography.fontSize,
    heightMultiplier: typography.lineHeight, letterSpacing: typography.letterSpacing,
    // Underline belongs to the text, not to how it was authored. The text
    // editor paints it from the payload (`InlineTextEditor`), the backend
    // paints it from the payload (`creatorTextRenderer`), and the document
    // schema carries it on every text layer — a layer that has never been
    // through the authoring flow (an imported document, a migrated historical
    // layer) asked for an underline here and got none.
    color: Skia.Color(p.fill ? rgba(p.fill) : p.textColor ?? '#ffffff'),
    decoration: p.underline ? TextDecoration.Underline : TextDecoration.NoDecoration,
    ...(p.shadow ? { shadows: [{ color: Skia.Color(rgba(p.shadow.color)), blurRadius: p.shadow.blur * unit,
      offset: { x: p.shadow.offsetX * unit, y: p.shadow.offsetY * unit } }] } : {}) };
  /* Composed glyph treatment: the shared evaluator hands back the tinted
   * silhouette copies for this treatment at this font size. They draw
   * beneath the fill (and beneath the stroke ring) — back-to-front, the IG
   * compose order — by repainting the same shaped paragraph in the copy
   * colour at each offset. Copies that share a paint build one paragraph
   * and stamp it at every offset, so a 14-copy 'block' costs one build. */
  const treatmentId = normalizeTextTreatment(p.textTreatment);
  const treatmentFill: Color = p.fill
    ? { r: p.fill.r, g: p.fill.g, b: p.fill.b, a: p.fill.a }
    : parseHexColor(p.textColor) ?? { r: 1, g: 1, b: 1, a: 1 };
  const copies: TreatmentCopy[] = treatmentId
    ? treatmentCopies(treatmentId, { space: 'srgb', ...treatmentFill }, typography.fontSize)
    : [];
  const paragraphs: SkParagraph[] = [];
  const paint = Skia.Paint(); paint.setAlphaf(layer.opacity * (p.opacity ?? 1)); paint.setBlendMode(BlendMode.SrcOver);
  canvas.save();
  if (layer.rotation) canvas.rotate(layer.rotation, cx, cy);
  /* The clip is the layer box plus the furthest a treatment copy reaches —
   * an extrusion is meant to hang outside the text's own rectangle the way
   * it does on the canvas, not to be cut at the box edge. */
  const overhang = copies.reduce((m, c) => Math.max(m,
    Math.abs(c.dx) + c.blur * 3, Math.abs(c.dy) + c.blur * 3), 0);
  canvas.clipRect({ x: x - overhang, y: y - overhang,
    width: width + overhang * 2, height: height + overhang * 2 }, ClipOp.Intersect, true);
  canvas.saveLayer(paint);
  try {
    if ((p.background || p.backgroundColor) && !highlightBg) {
      const background = Skia.Paint(); background.setAntiAlias(true);
      background.setColor(Skia.Color(p.background ? rgba(p.background.color) : p.backgroundColor!));
      const radius = (p.background?.radius ?? TEXT_BOX_DEFAULTS.radius) * unit;
      canvas.drawRRect({ rect: { x, y, width, height }, rx: radius, ry: radius }, background);
      background.dispose();
    }
    const build = (stroke = false) => {
      const builder = Skia.ParagraphBuilder.Make({ textAlign: align }, provider);
      let outline;
      try {
        if (stroke && p.stroke) {
          outline = Skia.Paint(); outline.setAntiAlias(true); outline.setStyle(PaintStyle.Stroke);
          outline.setStrokeWidth(p.stroke.width * unit * 2); outline.setColor(Skia.Color(rgba(p.stroke.color)));
        }
        for (const segment of segments) {
          builder.pushStyle({ ...style,
            ...(!stroke && segment.fill ? { color: Skia.Color(rgba(segment.fill)) } : {}),
            ...(stroke ? { shadows: [], decoration: TextDecoration.NoDecoration } : {}) }, outline);
          builder.addText(typography.uppercase ? segment.text.toUpperCase() : segment.text);
          builder.pop();
        }
        const paragraph = builder.build(); paragraph.layout(textWidth); paragraphs.push(paragraph);
        return paragraph;
      } finally { builder.dispose(); outline?.dispose(); }
    };
    /* A treatment copy: same shaped text, glyph foreground replaced by the
     * copy's flat colour — with a mask-filter blur when the copy carries
     * one (lift). Copies sharing a paint are grouped so each distinct
     * (colour, blur) builds exactly one paragraph stamped at its offsets. */
    const disposables: Array<{ dispose(): void }> = [];
    const buildCopy = (color: string, blur: number) => {
      const builder = Skia.ParagraphBuilder.Make({ textAlign: align }, provider);
      const fg = Skia.Paint(); disposables.push(fg);
      try {
        fg.setAntiAlias(true); fg.setColor(Skia.Color(color));
        if (blur > 0) {
          let mask: SkMaskFilter | undefined;
          try { mask = Skia.MaskFilter.MakeBlur(BlurStyle.Normal, blur, true) ?? undefined; }
          catch { mask = undefined; }
          if (mask) { disposables.push(mask); fg.setMaskFilter(mask); }
        }
        for (const segment of segments) {
          builder.pushStyle({ ...style, shadows: [], decoration: TextDecoration.NoDecoration,
            color: Skia.Color(color) }, fg);
          builder.addText(typography.uppercase ? segment.text.toUpperCase() : segment.text);
          builder.pop();
        }
        const paragraph = builder.build(); paragraph.layout(textWidth); paragraphs.push(paragraph);
        return paragraph;
      } finally { builder.dispose(); }
    };
    const paragraph = build();
    const textY = y + Math.max(paddingY, (height - paragraph.getHeight()) / 2);
    if (copies.length) {
      const groups = new Map<string, { color: string; blur: number; offsets: Array<{ dx: number; dy: number }> }>();
      for (const copy of copies) {
        const color = rgba(copy.color);
        const key = `${color}|${copy.blur}`;
        const group = groups.get(key);
        if (group) group.offsets.push({ dx: copy.dx, dy: copy.dy });
        else groups.set(key, { color, blur: copy.blur, offsets: [{ dx: copy.dx, dy: copy.dy }] });
      }
      try {
        for (const group of groups.values()) {
          const copyParagraph = buildCopy(group.color, group.blur);
          for (const offset of group.offsets) {
            copyParagraph.paint(canvas, x + paddingX + offset.dx, textY + offset.dy);
          }
        }
      } finally {
        for (const d of disposables) d.dispose();
      }
    }
    if (highlightBg && p.background) {
      const linePadX = p.background.paddingX * unit;
      const linePadY = p.background.paddingY * unit;
      const rects = paragraph.getLineMetrics().map((line) => ({
        left: x + paddingX + line.left - linePadX,
        top: textY + line.baseline - line.ascent - linePadY,
        right: x + paddingX + line.left + line.width + linePadX,
        bottom: textY + line.baseline + line.descent + linePadY,
      }));
      const d = buildCaptionHighlightPath(rects, {
        cornerRadius: Math.max(1, p.background.radius * unit),
        alignment: p.alignment === 'justify' ? 'left' : (p.alignment as 'left' | 'center' | 'right' | undefined),
        rtl: false,
        snapUnit: typography.fontSize * 0.2,
      });
      const highlightPaint = Skia.Paint(); highlightPaint.setAntiAlias(true);
      highlightPaint.setColor(Skia.Color(rgba(p.background.color)));
      const skPath = d ? Skia.Path.MakeFromSVGString(d) : null;
      if (skPath) { canvas.drawPath(skPath, highlightPaint); skPath.dispose(); }
      highlightPaint.dispose();
    }
    if (p.stroke && p.stroke.width > 0) build(true).paint(canvas, x + paddingX, textY);
    paragraph.paint(canvas, x + paddingX, textY);
  } finally {
    canvas.restore(); canvas.restore(); paint.dispose();
    for (const paragraph of paragraphs) paragraph.dispose();
    provider.dispose();
  }
}
