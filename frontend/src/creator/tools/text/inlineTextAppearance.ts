import type { CreatorLayer } from '../../core/projectStore/composition';
import { toHexString } from '../../color/ColorMath';

type TextLayer = Extract<CreatorLayer, { type: 'text' }>;
type TextPayload = TextLayer['payload'];

export type HighlightMode = 'none' | 'semi' | 'solid';

type InlineTextAppearance = Pick<TextPayload, 'background' | 'backgroundColor' | 'fill' | 'textColor'>;

function defaultBackground(mode: Exclude<HighlightMode, 'none'>, style?: 'block' | 'highlight'): NonNullable<TextPayload['background']> {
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

function defaultFill(mode: Exclude<HighlightMode, 'none'>): NonNullable<TextPayload['fill']> {
  return mode === 'semi'
    ? { space: 'srgb', r: 1, g: 1, b: 1, a: 1 }
    : { space: 'srgb', r: 18 / 255, g: 18 / 255, b: 18 / 255, a: 1 };
}

/** Resolve the authored highlight state without interpreting legacy color strings. */
export function highlightModeFor(payload: TextPayload): HighlightMode {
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
  payload: TextPayload,
  mode: HighlightMode,
  fallbackTextColor: string,
  fillOverride?: TextPayload['fill'],
  boxColor?: TextPayload['fill'],
): InlineTextAppearance {
  const textColorFor = (fill: TextPayload['fill'], legacyTextColor: string | undefined) =>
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
