/**
 * The ink a sticker's words are set in, chosen from the ground they sit on.
 *
 * A sticker payload carries a ground and an ink, and all three renderers that
 * draw a sticker — the composer's layer components, the draft export in
 * `modules/thryft-media-export`, and the published render in
 * `backend/api/src/lib/media/compositionRenderer.ts` — paint the two values the
 * document carries. A picker that writes one fixed ink onto whatever ground a
 * person chose therefore writes the defect into the saved frame, not just into a
 * preview: `#C9A46A` under `#ffffff` is 2.33:1, and a sticker that carries no
 * ground at all is painted with the theme surface, which `#ffffff` disappears
 * into in the light theme (1.09:1 on `#F5F5F5`).
 *
 * So the ink follows the ground, measured with the WCAG maths the creator colour
 * module publishes. This is the rule `creator/palette/finishPalette.ts` already
 * applies to finishes — "declaring which text token sits on it, chosen from
 * luminance" — and `creatorFinishPaletteContract.test.ts` holds to 4.5:1 on
 * every stop a finish paints. The sticker pickers were the remaining place that
 * picked a ground without picking an ink.
 *
 * Where a sticker carries no ground of its own it is not painted on the theme
 * surface: the layer components paint it on the media scrim
 * (`TimeLayerContent.tsx:27`, `WeatherLayerContent.tsx:20` — both
 * `payload.backgroundColor ?? colors.mediaOverlayScrim`), and the export paints
 * it on `CHIP_SCRIM.background` (`stickerChipGeometry.ts:72-74`). Both are
 * `rgba(0,0,0,0.6)`, published identically in both palettes
 * (`coreTokens.generated.ts:59,109`), and both pair it with the theme's scrim
 * ink — `colors.scrimTextPrimary`, `#FFFFFF` in both themes, which is what
 * `CHIP_SCRIM.text` draws in a saved frame. So the ink for those chips is the
 * theme's *scrim* ink, not its body ink: a `textPrimary` chosen for
 * `colors.surface` would set black words on a dark scrim in the light theme.
 */
import { contrastRatio } from '../../color/ColorMath';
import { parseHexToColor } from '../../color/ColorParser';
import type { ThemeColors } from '../../../theme/ThemeContext';

/**
 * The two inks a sticker's words may be set in: the neutral pair already in the
 * picker's swatch list. Every ground this app offers is dark enough for the
 * light one or light enough for the dark one, so choosing between two is enough,
 * and a neutral ink is the only kind that cannot clash with a coloured ground.
 */
export const STICKER_INKS = ['#ffffff', '#000000'] as const;

/**
 * Returns the neutral ink with the higher WCAG contrast against `background`, or
 * the theme's scrim ink when the sticker carries no ground — because a sticker
 * with no ground is painted on the media scrim, not on the theme surface.
 */
export function stickerInkFor(background: string | undefined, colors: ThemeColors): string {
  const ground = background ? parseHexToColor(background) : null;
  if (!ground) return colors.scrimTextPrimary;
  const [light, dark] = STICKER_INKS;
  const lightInk = parseHexToColor(light)!;
  const darkInk = parseHexToColor(dark)!;
  return contrastRatio(lightInk, ground) >= contrastRatio(darkInk, ground) ? light : dark;
}
