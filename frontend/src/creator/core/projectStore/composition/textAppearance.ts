/**
 * The appearance a text layer carries, decided in one place.
 *
 * This module was `creator/tools/text/inlineTextAppearance.ts`. Its name came from
 * the inline caption editor that first needed it, but nothing in it is inline-editor
 * behaviour: it decides which fields of a `text` payload describe the painted result,
 * how a legacy `textColor` mirror resolves, and what a highlight mode writes into the
 * document. Four sub-departments ask that question — the inline editor
 * (`creator/tools/text`), the canvas renderer (`creator/canvas/layers`), the Look
 * sheet (`creator/look/composer`), the Poster media sheets
 * (`creator/poster/sheetStack`) — and the persistence test in this layer asks it too.
 * A single answer to "what colour does this record paint" belongs with the record it
 * reads and writes, which is what this file does.
 *
 * Imports: the text record (`./layers`) and the colour primitives (`creator/color`).
 * No React, no theme, no picker UI, no feature.
 */
import { toHexString, WHITE } from '../../../color/ColorMath';
import { parseHexToColorOrDefault } from '../../../color/ColorParser';
import type { CreatorColor } from '../../../color/ColorTypes';
import type { TextLayerPayload } from './layers';

export type HighlightMode = 'none' | 'semi' | 'solid';

type InlineTextAppearance = Pick<TextLayerPayload, 'background' | 'backgroundColor' | 'fill' | 'textColor'>;

function defaultBackground(mode: Exclude<HighlightMode, 'none'>, style?: 'block' | 'highlight'): NonNullable<TextLayerPayload['background']> {
  const shape = style ? { style } : {};
  return mode === 'semi'
    ? {
        color: { space: 'srgb', r: 0.08, g: 0.08, b: 0.1, a: 0.72 },
        radius: 6,
        paddingX: 10,
        paddingY: 6,
        ...shape,
      }
    : {
        color: { space: 'srgb', r: 0.96, g: 0.96, b: 0.96, a: 1 },
        radius: 6,
        paddingX: 10,
        paddingY: 6,
        ...shape,
      };
}

function defaultFill(mode: Exclude<HighlightMode, 'none'>): NonNullable<TextLayerPayload['fill']> {
  return mode === 'semi'
    ? { space: 'srgb', r: 1, g: 1, b: 1, a: 1 }
    : { space: 'srgb', r: 18 / 255, g: 18 / 255, b: 18 / 255, a: 1 };
}

/**
 * The colour a text layer paints, decided once.
 *
 * `fill` is the source of truth (layers.ts TextLayerPayload, spec 06_TEXT_TYPOGRAPHY
 * §1). `textColor` is the legacy mirror that the load-time migration rewrites
 * (./migrations.ts) and that stays optional only so older documents validate. A legacy
 * mirror that cannot be parsed resolves to white — the same resolution the compositors
 * apply (creator/export/__tests__/textExportParity.test.ts).
 */
export function textFillFor(payload: Pick<TextLayerPayload, 'fill' | 'textColor'>): CreatorColor {
  return payload.fill ?? parseHexToColorOrDefault(payload.textColor, WHITE);
}

/** Resolve the authored highlight state without interpreting legacy color strings. */
export function highlightModeFor(payload: TextLayerPayload): HighlightMode {
  if (payload.background) {
    return payload.background.color.a < 0.9 ? 'semi' : 'solid';
  }
  return payload.backgroundColor ? 'solid' : 'none';
}

/**
 * Resolve the preview and commit appearance from the same canonical payload.
 * Existing modes retain authored geometry and color alpha; choosing a new
 * mode writes its standard appearance and drops the legacy background mirror.
 *
 * `fillOverride` recolors the text; `boxColor` recolors the caption box. They
 * are orthogonal axes, the way Snap's caption carousel keeps the color action
 * independent of the style action — a color picked while a box is active
 * paints the box, and the text fill is untouched.
 */
export function resolveInlineTextAppearance(
  payload: TextLayerPayload,
  mode: HighlightMode,
  fallbackTextColor: string,
  fillOverride?: TextLayerPayload['fill'],
  boxColor?: TextLayerPayload['fill'],
): InlineTextAppearance {
  const textColorFor = (fill: TextLayerPayload['fill'], legacyTextColor: string | undefined) =>
    fill ? toHexString(fill) : legacyTextColor ?? fallbackTextColor;

  let appearance: InlineTextAppearance;
  if (mode === highlightModeFor(payload)) {
    appearance = {
      background: payload.background,
      backgroundColor: payload.backgroundColor,
      fill: payload.fill,
      textColor: textColorFor(payload.fill, payload.textColor),
    };
  } else if (mode === 'none') {
    appearance = {
      background: undefined,
      backgroundColor: undefined,
      fill: payload.fill,
      textColor: textColorFor(payload.fill, payload.textColor),
    };
  } else {
    appearance = {
      background: defaultBackground(mode, payload.background?.style),
      backgroundColor: undefined,
      fill: defaultFill(mode),
      textColor: mode === 'semi' ? '#ffffff' : '#121212',
    };
  }
  if (fillOverride) {
    appearance = { ...appearance, fill: fillOverride, textColor: toHexString(fillOverride) };
  }
  if (boxColor && mode !== 'none') {
    appearance = { ...appearance,
      background: appearance.background ? { ...appearance.background, color: boxColor } : appearance.background,
      // A legacy backgroundColor layer keeps its field — the hex mirror takes
      // the chosen color so older renderers follow the box too.
      backgroundColor: toHexString(boxColor) };
  }
  return appearance;
}
