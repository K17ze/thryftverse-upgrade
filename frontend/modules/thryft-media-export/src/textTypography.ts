/** Authored text coordinates are independent of device density and export size.
 * Legacy layers keep their canvas typography until an explicit text edit. */
export const TEXT_REFERENCE_WIDTH = 360;

/**
 * One face per text style.
 *
 * These ids are stored in people's documents, so they are not renamed. What
 * they resolve to is a different matter, and three of them were wrong:
 *   - `bubble` asked for Playfair Display while describing itself as rounded;
 *     it now asks for Pacifico, which is the rounded face this app bundles.
 *   - `deco` asked for the same file as `headline`; it now asks for Lobster, a
 *     vintage display face that suits second-hand stock with a period.
 *   - `signature` asked for an italic serif as a stand-in for a script; it now
 *     asks for Dancing Script, which is an actual connected script.
 * Sizes, line heights and tracking moved with the faces, because those numbers
 * belong to the face and not to the id.
 *
 * `compact` and `squeeze` are deliberately *not* faces. They are treatments of
 * `clean` (Inter, uppercased and tracked out) and `poster` (Bebas Neue, set at
 * a smaller size). They stay selectable as styles and are never offered as
 * fonts. See `creator/tools/text/FontRegistry.ts`.
 */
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

export function resolveTextTypography(payload: TextTypographyPayload, canvasWidth: number, scale = 1) {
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
  return { fontId, fontSize: (authored ? payload.fontSize ?? preset.size : preset.size) * unitScale,
    lineHeight: authored ? payload.lineHeight ?? preset.lineHeight : preset.lineHeight,
    letterSpacing: (authored ? payload.letterSpacing ?? preset.spacing : preset.spacing) * unitScale,
    unitScale, uppercase: payload.textStyle === 'compact' };
}

/** Freeze resolved authoring metrics in the document sent to every renderer. */
export function authorTextTypography<T extends TextTypographyPayload>(payload: T): T & {
  fontReferenceWidth: number; fontFamilyId: string; fontSize: number; lineHeight: number; letterSpacing: number;
} {
  const preset = textStyleDefinition(payload.textStyle);
  const authored = { ...payload, fontReferenceWidth: payload.fontReferenceWidth ?? TEXT_REFERENCE_WIDTH,
    fontFamilyId: preset.fontId, fontSize: payload.fontSize ?? preset.size,
    lineHeight: payload.lineHeight ?? preset.lineHeight, letterSpacing: payload.letterSpacing ?? preset.spacing };
  return { ...authored, fontFamilyId: resolveTextTypography(authored, authored.fontReferenceWidth).fontId };
}
