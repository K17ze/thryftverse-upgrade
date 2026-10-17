import { textStyleDefinition } from '../../../../modules/thryft-media-export/src/textTypography';
import { TEXT_FACES, type TextFace, type TextFaceCategory } from '../../../../modules/thryft-media-export/src/textFaces';
/**
 * Font registry — the faces a person may set text in, and the treatments that
 * are not faces.
 *
 * A font *style id* and a *face* are two different things, and conflating them
 * is what made the picker feel hollow. Ten style ids exist because people's
 * saved documents name them; those ids are never renamed. What each id resolves
 * to is now one distinct typeface, and only typefaces this app can actually
 * render are offered — the list comes from `textFaces.ts`, which is also the
 * list the export renderer reads.
 *
 * Two of the ten ids are **treatments**, not faces: `compact` is the neutral
 * sans uppercased and tracked out, `squeeze` is the condensed display face set
 * smaller. They remain selectable as styles because the treatment is real, and
 * `fontChoices()` never offers them as fonts. A picker that lists the same
 * typeface twice under two names is the shortcut this file used to take.
 *
 * Weights and italic availability are read from the bundled faces rather than
 * declared here, so a face cannot promise a weight the app does not ship.
 *
 * Per spec 06_TEXT_TYPOGRAPHY_EDITORIAL_SYSTEM §3: "Preview the user's real
 * words." FontChooserRail renders the person's actual text in each face.
 */

// ── Categories ───────────────────────────────────────────────────────
// One taxonomy, shared with the face catalog, so a face cannot be classified
// one way in the editor and another way in the renderer.

export type FontCategory = TextFaceCategory;

export const FONT_CATEGORIES: readonly FontCategory[] = [
  'neutral-sans',
  'condensed-display',
  'high-contrast-serif',
  'hand-script',
  'rounded-display',
  'vintage-display',
  'retro-pixel',
];

// ── Archetype definition ─────────────────────────────────────────────

export type FontArchetype = {
  /** Style id stored in documents. Stable; never renamed. */
  id: string;
  /** The editorial role this style is for. A role, not a typeface. */
  name: string;
  /** The font family string to use in React Native styles. */
  family: string;
  category: FontCategory;
  /** A face is a typeface; a treatment is a setting applied to one. */
  kind: 'face' | 'treatment';
  /** Which entry of the face catalog this style resolves to. */
  faceId: string;
  /** Weights this app actually bundles for that face. */
  weights: number[];
  italicAvailable: boolean;
  /** Sample text shown in the chooser rail when the user hasn't typed. */
  previewText: string;
  /** Optional line-height multiplier for this font. */
  lineHeightMultiplier?: number;
};

// ── Style ids and the roles they stand for ───────────────────────────

interface StyleRole {
  id: string;
  name: string;
  category: FontCategory;
  kind: 'face' | 'treatment';
  faceId: string;
  previewText: string;
}

const STYLE_ROLES: readonly StyleRole[] = [
  { id: 'clean', name: 'Clean', category: 'neutral-sans', kind: 'face', faceId: 'inter', previewText: 'Aa' },
  { id: 'compact', name: 'Compact', category: 'neutral-sans', kind: 'treatment', faceId: 'inter', previewText: 'Aa' },
  { id: 'headline', name: 'Headline', category: 'condensed-display', kind: 'face', faceId: 'anton', previewText: 'Aa' },
  { id: 'squeeze', name: 'Squeeze', category: 'condensed-display', kind: 'treatment', faceId: 'bebas-neue', previewText: 'Aa' },
  { id: 'poster', name: 'Poster', category: 'condensed-display', kind: 'face', faceId: 'bebas-neue', previewText: 'Aa' },
  { id: 'editorial', name: 'Editorial', category: 'high-contrast-serif', kind: 'face', faceId: 'playfair-display', previewText: 'Aa' },
  { id: 'deco', name: 'Deco', category: 'vintage-display', kind: 'face', faceId: 'lobster', previewText: 'Aa' },
  { id: 'bubble', name: 'Bubble', category: 'rounded-display', kind: 'face', faceId: 'pacifico', previewText: 'Aa' },
  { id: 'handwritten', name: 'Handwritten', category: 'hand-script', kind: 'face', faceId: 'caveat', previewText: 'Aa' },
  { id: 'signature', name: 'Signature', category: 'hand-script', kind: 'face', faceId: 'dancing-script', previewText: 'Aa' },
];

const FACE_BY_ID: Map<string, TextFace> = TEXT_FACES.reduce((map, face) => {
  map.set(face.id, face);
  return map;
}, new Map<string, TextFace>());

/** "Inter_600SemiBold" → 600, so weight lists come from what is bundled. */
function weightNumber(weight: string): number {
  const match = weight.match(/_(\d{3})/);
  return match ? Number(match[1]) : 400;
}

function archetypeFor(role: StyleRole): FontArchetype {
  const face = FACE_BY_ID.get(role.faceId);
  if (!face) {
    throw new Error(`Text style "${role.id}" names a face this app does not bundle.`);
  }
  const definition = textStyleDefinition(role.id);
  if (definition.fontId.split('_')[0] !== face.root) {
    throw new Error(`Text style "${role.id}" renders ${definition.fontId}, which is not the ${face.typeface} face it is registered as.`);
  }
  return {
    id: role.id,
    name: role.name,
    family: definition.fontId,
    category: role.category,
    kind: role.kind,
    faceId: face.id,
    weights: face.weights.map(weightNumber),
    italicAvailable: face.weights.some((weight) => weight.endsWith('_Italic')),
    previewText: role.previewText,
    lineHeightMultiplier: definition.lineHeight,
  };
}

export const CURATED_FONTS: FontArchetype[] = STYLE_ROLES.map(archetypeFor);

/** The faces a person may pick. One entry per distinct typeface. */
export function fontChoices(): FontArchetype[] {
  return CURATED_FONTS.filter((font) => font.kind === 'face');
}

/** Treatments applied to a face already in `fontChoices()`. */
export function treatmentChoices(): FontArchetype[] {
  return CURATED_FONTS.filter((font) => font.kind === 'treatment');
}

/** The real typeface behind a style, for a rail that wants to name it. */
export function typefaceFor(fontId: string): string | undefined {
  const font = CURATED_FONTS.find((entry) => entry.id === fontId);
  return font ? FACE_BY_ID.get(font.faceId)?.typeface : undefined;
}

// ── Lookup helpers ───────────────────────────────────────────────────

const FONT_BY_ID: Map<string, FontArchetype> = CURATED_FONTS.reduce(
  (map, font) => {
    map.set(font.id, font);
    return map;
  },
  new Map<string, FontArchetype>(),
);

/**
 * Get a font archetype by its ID. Returns undefined if not found.
 */
export function getFontById(id: string): FontArchetype | undefined {
  return FONT_BY_ID.get(id);
}

/**
 * Get the default font archetype (Clean / neutral sans).
 */
export function getDefaultFont(): FontArchetype {
  return CURATED_FONTS[0]!;
}

/**
 * Resolve a preview text style (fontFamily / fontSize / lineHeight) for a
 * given font ID and base size. Used by FontChooserRail and the live
 * preview in TextEditorSheet.
 */
export function resolveFontPreviewStyle(
  fontId: string,
  baseSize: number,
): { fontFamily: string; fontSize: number; lineHeight: number } {
  const font = FONT_BY_ID.get(fontId) ?? getDefaultFont();
  const multiplier = font.lineHeightMultiplier ?? 1.25;
  return {
    fontFamily: font.family,
    fontSize: baseSize,
    lineHeight: Math.round(baseSize * multiplier),
  };
}

/**
 * Get all fonts in a specific category.
 */
export function getFontsByCategory(category: FontCategory): FontArchetype[] {
  return CURATED_FONTS.filter((f) => f.category === category);
}
