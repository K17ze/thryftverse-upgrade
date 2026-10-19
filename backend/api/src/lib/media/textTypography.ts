/**
 * The published creator text style table, mirrored on the server so every
 * renderer — the editor preview, the device-side export renderer and the
 * composition rasterizers here — resolves a text layer the same way.
 *
 * The source of truth is `frontend/modules/thryft-media-export/src/textTypography.ts`;
 * this file is a deliberate mirror, and
 * `src/__tests__/textTypographyParity.test.ts` fails the build if the two
 * tables drift apart or if a face named here is not bundled under
 * `assets/creator-fonts`. A value that appears in this file must never be
 * hand-adjusted for one renderer: when a face's metrics change, they change
 * in the frontend table first and the parity test drags this mirror along.
 *
 * Resolution semantics (mirrored from the frontend resolver):
 * - A layer is *authored* when it carries `fontReferenceWidth`; every field
 *   it states is honoured, and the rest falls back to the style preset.
 * - A layer is *legacy* when it does not: the published preset for its style
 *   supplies the face, size, leading and tracking at the reference width.
 *   Legacy payloads never override the published system with their own
 *   numbers, and a legacy style id always resolves.
 * - An unknown style id is refused, never substituted. There is no default
 *   face and no per-call-site fallback leading in this module.
 */

/** Authored text coordinates are independent of device density and export size. */
export const TEXT_REFERENCE_WIDTH = 360;

/**
 * The inset left between a text layer's box edge and the glyphs laid out
 * inside it — the value the paragraph width is derived from, so it has to be
 * the same on every renderer of the same document. Mirrored from
 * `frontend/modules/thryft-media-export/src/textTypography.ts`; the two are
 * held equal by `src/__tests__/textTypographyParity.test.ts`, which reads the
 * published source and fails the build on drift.
 */
export const TEXT_BOX_DEFAULTS = { paddingX: 8, paddingY: 4, radius: 4 } as const;

export const TEXT_STYLES = {
  headline: { fontId: 'Anton_400Regular', size: 28, lineHeight: 1.15, spacing: 0 },
  editorial: { fontId: 'PlayfairDisplay_700Bold', size: 25, lineHeight: 1.2, spacing: 0 },
  clean: { fontId: 'Inter_400Regular', size: 15, lineHeight: 1.35, spacing: 0 },
  compact: { fontId: 'Inter_600SemiBold', size: 11, lineHeight: 1.3, spacing: 0.8 },
  handwritten: { fontId: 'Caveat_400Regular', size: 16, lineHeight: 1.3, spacing: 0 },
  bubble: { fontId: 'Pacifico_400Regular', size: 20, lineHeight: 1.35, spacing: 0 },
  deco: { fontId: 'Lobster_400Regular', size: 18, lineHeight: 1.25, spacing: 0.2 },
  poster: { fontId: 'BebasNeue_400Regular', size: 22, lineHeight: 1.1, spacing: -0.5 },
  squeeze: { fontId: 'BebasNeue_400Regular', size: 14, lineHeight: 1.1, spacing: -0.3 },
  signature: { fontId: 'DancingScript_400Regular', size: 17, lineHeight: 1.4, spacing: 0 },
} as const;
export type CreatorTextStyle = keyof typeof TEXT_STYLES;

/**
 * Every face the resolver can produce: the ten style faces plus the weight
 * and italic variants the Inter/Playfair escalation can name. A renderer
 * accepts nothing outside this set — the document never chooses a file path.
 */
export const RESOLVABLE_FACES: ReadonlySet<string> = new Set<string>([
  ...Object.values(TEXT_STYLES).map((style) => style.fontId),
  'Inter_400Regular',
  'Inter_400Regular_Italic',
  'Inter_600SemiBold',
  'Inter_600SemiBold_Italic',
  'Inter_700Bold',
  'Inter_700Bold_Italic',
  'PlayfairDisplay_400Regular',
  'PlayfairDisplay_400Regular_Italic',
  'PlayfairDisplay_700Bold',
  'PlayfairDisplay_700Bold_Italic',
]);

export interface TextTypographyPayload {
  textStyle?: string;
  fontFamilyId?: string;
  fontReferenceWidth?: number;
  fontSize?: number;
  lineHeight?: number;
  letterSpacing?: number;
  bold?: boolean;
  italic?: boolean;
}

export function textStyleDefinition(style?: string) {
  if (style && !(style in TEXT_STYLES)) throw new Error('The selected text style is unavailable for rendering.');
  return TEXT_STYLES[(style ?? 'clean') as CreatorTextStyle];
}

/** Pango/FontConfig family names differ from the file-name ids. */
export function fontConfigFamily(fontId: string): string {
  if (fontId.startsWith('PlayfairDisplay')) return 'Playfair Display';
  if (fontId.startsWith('BebasNeue')) return 'Bebas Neue';
  if (fontId.startsWith('DancingScript')) return 'Dancing Script';
  return fontId.split('_')[0]!;
}

/**
 * Resolve a text layer to renderable typography. Mirrors the frontend
 * `resolveTextTypography`: same authored/legacy split, same weight
 * escalation, same unit scale. `fontSize`/`letterSpacing` come back scaled
 * to the output canvas; `lineHeight` stays a ratio.
 */
export function resolveTextTypography(
  payload: TextTypographyPayload,
  canvasWidth: number,
  scale = 1,
): { fontId: string; referenceWidth: number; fontSize: number; lineHeight: number; letterSpacing: number; unitScale: number; uppercase: boolean } {
  const preset = textStyleDefinition(payload.textStyle);
  const authored = payload.fontReferenceWidth !== undefined;
  const referenceWidth = authored ? payload.fontReferenceWidth! : TEXT_REFERENCE_WIDTH;
  if (!Number.isFinite(referenceWidth) || referenceWidth < 128 || referenceWidth > 10000) throw new Error('Invalid text authoring width');
  const unitScale = canvasWidth / referenceWidth * scale;
  let fontId: string = authored ? payload.fontFamilyId ?? preset.fontId : preset.fontId;
  if (authored && fontId.startsWith('Inter_')) {
    const weight = payload.bold || fontId.includes('700') ? '700Bold' : fontId.includes('600') ? '600SemiBold' : '400Regular';
    fontId = `Inter_${weight}${payload.italic ? '_Italic' : ''}`;
  } else if (authored && fontId.startsWith('PlayfairDisplay_')) {
    const weight = payload.bold || fontId.includes('700') ? '700Bold' : '400Regular';
    const italic = payload.italic || fontId.endsWith('_Italic');
    fontId = `PlayfairDisplay_${weight}${italic ? '_Italic' : ''}`;
  }
  if (!RESOLVABLE_FACES.has(fontId)) throw new Error('The authored text font is unavailable');
  return {
    fontId,
    referenceWidth,
    fontSize: (authored ? payload.fontSize ?? preset.size : preset.size) * unitScale,
    lineHeight: authored ? payload.lineHeight ?? preset.lineHeight : preset.lineHeight,
    letterSpacing: (authored ? payload.letterSpacing ?? preset.spacing : preset.spacing) * unitScale,
    unitScale,
    uppercase: payload.textStyle === 'compact',
  };
}
