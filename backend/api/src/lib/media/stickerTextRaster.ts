/**
 * The published frame's sticker words, typeset by the same engine its text layers use.
 *
 * `creatorTextRenderer.ts` renders a published text layer through libvips' text operator with
 * one of the faces bundled in `assets/creator-fonts`, and it never measures with a constant: the
 * width Pango lays out is the width the renderer knows (`info.width`). Sticker chrome is drawn as
 * SVG instead, which is the right tool for rounded surfaces, scrims, badges and dots - but an SVG
 * `<text>` element reaches a font only through the deployment's font configuration, and it reaches
 * none that this API ships: an embedded `@font-face` and a family name that resolves to nothing
 * rasterise identically, so every sticker caption in a published frame is painted in whatever the
 * host happens to have. The composer and the exported file both draw those words in Inter.
 *
 * This module closes that gap for the words themselves. The chrome stays vector; each line the
 * card lays out is handed back as a run, typeset here with the bundled face and the width the
 * card reserved, and composited over the chrome. A run is placed so its ink sits on the line the
 * card reserved - the centre of the line box, which is where the SVG path's baseline arithmetic
 * (`lineBoxTop + lineBoxHeight / 2 + size * 0.35`) puts a line of that size - and any ink wider
 * or taller than the region is cropped to it rather than allowed to spill.
 *
 * Nothing here decides *what* to draw or where: `buildStickerLayerSvg` owns that geometry and
 * hands the runs over. Fitting a too-long line to the region is `stickerTextMetrics.fitStickerText`,
 * which cuts at a word and appends the same ellipsis the composer and the exported file draw;
 * Pango's own wrapping is the second bound, and the crop is the last one.
 */
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { fontConfigFamily } from './textTypography.js';
import type { StickerTextFace } from './stickerTextMetrics.js';

/** One line of sticker text, exactly as the card's geometry asked for it. */
export interface StickerTextRun {
  readonly text: string;
  readonly face: StickerTextFace;
  /** The colour the card paints this line in. */
  readonly color: string;
  /** Font size in canvas pixels, at this layer's scale. */
  readonly sizePx: number;
  /** Left edge of the region the card reserved for this line. */
  readonly x: number;
  /** How the line sits in that region: at its left edge, or centred on `x`. */
  readonly align: 'left' | 'center';
  /** Width the region leaves for this line. */
  readonly maxWidth: number;
  /** Vertical centre of the line box the card reserved. */
  readonly lineBoxCentreY: number;
  /** Height of that line box. */
  readonly lineBoxHeight: number;
  /** Ink alpha, when the card paints the line faded. */
  readonly opacity?: number;
  /**
   * Extra space between glyphs, in canvas pixels. A card paints some of its lines in a style that
   * carries tracking - the chip text in `stickerChipGeometry.ts` is tracked 0.15 - and a line set
   * without it is a different line from the one the author saw.
   */
  readonly letterSpacingPx?: number;
  /**
   * Set the line's digits at one shared advance, the way `tnum` does it.
   *
   * The document asks for this on numeric text: `typography.v2.ts` marks `priceHero`, `priceList` and
   * `numericMeta` as `tabularFigures: true` and `typographyV2Style` renders that as
   * `fontVariant: ['tabular-nums']`, which React Native turns into `'tnum'` on the paint
   * (`ReactTextInputManager.java:460-461` in Instagram's shipped bundle, `views/text/j.java:346-347` in
   * Coinbase's). `CountdownLayerContent.tsx:65` sets it on the readout a countdown card ticks with.
   * A frame that ignores it draws the same interval at a different width every second.
   */
  readonly tabularFigures?: boolean;
}

const faces = new Map<StickerTextFace, string>();

function faceFile(face: StickerTextFace): string {
  const cached = faces.get(face);
  if (cached) return cached;
  const file = fileURLToPath(new URL(`../../../assets/creator-fonts/${face}.ttf`, import.meta.url));
  faces.set(face, file);
  return file;
}

function escapePangoMarkup(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * The frame's colour dialect, expressed the way Pango will accept it.
 *
 * A sticker's colours come from SVG constants, and those are written both ways: `#FFFFFF` for a
 * line on a photo and `rgba(255,255,255,0.60)` for a faded one. Pango rejects the functional form
 * outright - `text: invalid markup in text` - and it rejects an alpha outside 0..65535, so the
 * colour is split into `#rrggbb` plus Pango's own 16-bit alpha here, which is the same translation
 * `creatorTextRenderer.ts` makes for a published text layer. A colour Pango can name is left alone.
 */
function pangoColor(value: string, opacity?: number): { foreground: string; alpha?: string } | null {
  let red: number | null = null;
  let green: number | null = null;
  let blue: number | null = null;
  let alpha = 1;
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value);
  const func = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i.exec(value);
  if (hex) {
    const digits = hex[1];
    const step = digits.length === 3 || digits.length === 4 ? 1 : 2;   // digits per channel
    red = parseInt(digits.slice(0, step), 16);
    green = parseInt(digits.slice(step, step * 2), 16);
    blue = parseInt(digits.slice(step * 2, step * 3), 16);
    if (digits.length === 4 || digits.length === 8) {
      alpha = parseInt(digits.slice(step * 3, step * 4), 16) / 255;
    }
    if (step === 1) {
      red *= 17;
      green *= 17;
      blue *= 17;
    }
  } else if (func) {
    red = Number(func[1]);
    green = Number(func[2]);
    blue = Number(func[3]);
    alpha = func[4] === undefined ? 1 : Number(func[4]);
  } else {
    return { foreground: value };
  }
  if (red === null || green === null || blue === null
    || !Number.isFinite(red) || !Number.isFinite(green) || !Number.isFinite(blue)) {
    return { foreground: value };
  }
  if (!Number.isFinite(alpha)) alpha = 1;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const foreground = `#${clamp(red).toString(16).padStart(2, '0')}${clamp(green).toString(16).padStart(2, '0')}${clamp(blue).toString(16).padStart(2, '0')}`;
  const combined = alpha * (opacity === undefined ? 1 : opacity);
  if (combined <= 0) return null;
  if (combined >= 1) return { foreground };
  // 65535 is Pango's ceiling; 65536 is not a value it will parse.
  return { foreground, alpha: String(Math.max(1, Math.min(65535, Math.round(combined * 65535)))) };
}

/**
 * The line as the bundled face sets it: the PNG of its ink, and the width and height that ink
 * actually occupies. `width` is the region the card reserved, so Pango cannot lay out a line
 * wider than the card gives it; the string handed in has already been fitted to that region with
 * the ellipsis the document's other renderers use.
 */
async function typesetRun(run: StickerTextRun): Promise<{ png: Buffer; width: number; height: number } | null> {
  if (run.text.length === 0) return null;
  const color = pangoColor(run.color, run.opacity);
  if (!color) return null;
  const alphaAttribute = color.alpha === undefined ? '' : ` alpha="${color.alpha}"`;
  /* Tracking is Pango's own unit - 1024 of them to the pixel - which is the conversion
   * `creatorTextRenderer.ts:104` makes for a published text layer. The value is passed through with its
   * sign, because the roles have signs: `TypographyV2.body` asks for −0.2 px and `meta` for +0.15, and a
   * surface that sets a role sets its tracking - the way `bg0.m.<init>` calls `setLetterSpacing(0.0f)`
   * explicitly even when the value it names is zero (REA evidence
   * ev_d27d23c32912de08cfbbd8f98f5e2ef3920b2d22ca3f21faf54ecc1873c990e5). Dropping a negative value is
   * what made a body-role line come out wider than the card measured room for.
   *
   * Pango wraps within `width` *including* the tracking it is told to add, so a line that has been fitted
   * to the region by `fitStickerText` on unmeasured-tracked advances can only come out shorter, never
   * wider. */
  const trackingAttribute = run.letterSpacingPx
    ? ` letter_spacing="${Math.round(run.letterSpacingPx * 1024)}"`
    : '';
  /* `font_features` is Pango's own OpenType switch, and this is the only path in this renderer that can
   * reach one: an SVG `<text>` element gets its face from the deployment's font configuration and
   * nothing else. The attribute is asked for only when the document asks for the feature. */
  const featureAttribute = run.tabularFigures ? ' font_features="tnum=1"' : '';
  const markup = `<span foreground="${color.foreground}"${alphaAttribute}${trackingAttribute}${featureAttribute}>${escapePangoMarkup(run.text)}</span>`;
  const { data, info } = await sharp({
    text: {
      text: markup,
      font: `${fontConfigFamily(run.face)} ${Math.round(run.sizePx)}`,
      fontfile: faceFile(run.face),
      width: Math.max(1, Math.round(run.maxWidth)),
      /* A run that asks for its lines centred gets them centred by the typesetter, not a centred
       * placement of a left-aligned block: `run.align` records the `textAlign` the document's own
       * component sets (`VoteLayerContent.tsx:28`), and this is where a run that spans more than one
       * line is actually laid out. `TextAlign` accepts 'left' | 'center' in the installed sharp
       * typings (`sharp/lib/index.d.ts:1117,1886`). */
      align: run.align === 'center' ? 'center' : 'left',
      rgba: true,
      wrap: 'word-char',
    },
  }).png().toBuffer({ resolveWithObject: true }).catch((error: unknown) => {
    // A line that cannot be set is worth naming: it is a card's words, not a byte count.
    throw new Error(`the frame could not set "${run.text}" in ${run.face} at ${run.sizePx}px: ${String(error)}`);
  });
  return { png: data, width: info.width, height: info.height };
}

/**
 * A caption set once, reused. A video overlay asks for the same words once per frame and the
 * line cannot differ between them; the cache is bounded because it is a convenience for one
 * render, not a store. A line that failed to set is dropped rather than remembered, so a
 * transient failure is not carried into the next frame.
 */
const typesetCache = new Map<string, Promise<{ png: Buffer; width: number; height: number } | null>>();
const MAX_TYPESET_CACHE_ENTRIES = 24;

function typesetRunCached(run: StickerTextRun) {
  const key = [run.face, run.sizePx.toFixed(2), run.maxWidth.toFixed(2), run.color, run.opacity ?? '', run.letterSpacingPx ?? '', run.tabularFigures ? 'tnum' : '', run.text].join('\u0000');
  const cached = typesetCache.get(key);
  if (cached) return cached;
  const pending = typesetRun(run).catch((error: unknown) => {
    typesetCache.delete(key);
    throw error;
  });
  if (typesetCache.size >= MAX_TYPESET_CACHE_ENTRIES) {
    const oldest = typesetCache.keys().next();
    if (!oldest.done) typesetCache.delete(oldest.value);
  }
  typesetCache.set(key, pending);
  return pending;
}

/**
 * Rasterise the chrome the card drew, then paint its text runs on top of it in the face the
 * document is authored in. Each run is cropped to the region it was given - a line wider than
 * its region had no business being on the sticker in the first place - and centred on the line
 * box the card reserved, which is the same line the SVG path would have drawn it on.
 */
export async function compositeStickerText(
  chromeSvg: Buffer,
  runs: readonly StickerTextRun[],
): Promise<Buffer> {
  const chrome = sharp(chromeSvg).png();
  const bounds = await chrome.metadata();
  const canvasWidth = bounds.width ?? 0;
  const canvasHeight = bounds.height ?? 0;
  let composed = chrome;
  const overlays: { input: Buffer; left: number; top: number }[] = [];
  for (const run of runs) {
    const typeset = await typesetRunCached(run);
    if (!typeset) continue;
    const regionWidth = Math.max(1, Math.round(run.maxWidth));
    const regionHeight = Math.max(1, Math.round(run.lineBoxHeight));
    const width = Math.min(typeset.width, regionWidth);
    const height = Math.min(typeset.height, regionHeight);
    if (width <= 0 || height <= 0) continue;
    const ink = width === typeset.width && height === typeset.height
      ? typeset.png
      : await sharp(typeset.png).extract({ left: 0, top: 0, width, height }).png().toBuffer();
    const left = run.align === 'center'
      ? run.x - width / 2
      : run.x;
    const top = run.lineBoxCentreY - height / 2;
    overlays.push({
      input: ink,
      left: Math.max(0, Math.min(Math.round(left), Math.max(0, canvasWidth - width))),
      top: Math.max(0, Math.min(Math.round(top), Math.max(0, canvasHeight - height))),
    });
  }
  if (overlays.length > 0) composed = composed.composite(overlays);
  return composed.png().toBuffer();
}
