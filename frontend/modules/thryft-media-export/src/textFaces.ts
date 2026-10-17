/**
 * Text faces — the typefaces this app can actually render.
 *
 * This module is the authority for what a person may pick. A face belongs here
 * only if all three of these are true:
 *   1. the font file is bundled in the app (an @expo-google-fonts package),
 *   2. the interface can draw it on screen,
 *   3. the export renderer can draw the same file into the published artwork.
 *
 * The third condition is the one that used to break silently. The export
 * renderer resolves a face by name and throws when it cannot find it
 * (`textFonts.ts` → `loadTextStyleTypefaces`), and the interface used to offer
 * faces that this module had never heard of. Faces named after system fonts —
 * Impact, Georgia, Times New Roman, Helvetica, Courier — are not offered at all:
 * Android has no such faces, so the picker would show several identical pills
 * with different labels, and the published artwork would carry the platform
 * default rather than the face that was chosen.
 *
 * A face is named here by its real typeface. The editor is free to call a
 * composition role "Poster" or "Editorial"; that is a role, not a font, and a
 * role name must never stand in for a face the person cannot get.
 */

export type TextFaceCategory =
  | 'neutral-sans'
  | 'condensed-display'
  | 'high-contrast-serif'
  | 'hand-script'
  | 'rounded-display'
  | 'vintage-display'
  | 'retro-pixel';

export interface TextFace {
  /** Stable key used by the editor and by stored documents. */
  readonly id: string;
  /** The real typeface name, shown as written. A face is not a brand coinage. */
  readonly typeface: string;
  /** Root of the bundled font file names for this face. */
  readonly root: string;
  readonly category: TextFaceCategory;
  /** Every weight that is bundled and therefore safe to request. */
  readonly weights: readonly string[];
  /** Why this face is offered at all. A face without a reason is decoration. */
  readonly reason: string;
}

export const TEXT_FACES: readonly TextFace[] = [
  {
    id: 'inter',
    typeface: 'Inter',
    root: 'Inter',
    category: 'neutral-sans',
    weights: [
      'Inter_400Regular', 'Inter_500Medium', 'Inter_600SemiBold', 'Inter_700Bold',
      'Inter_400Regular_Italic', 'Inter_600SemiBold_Italic', 'Inter_700Bold_Italic',
    ],
    reason:
      'The reading face. It is also the face of the interface itself, so a poster that needs to sound like this app rather than like a poster says so here.',
  },
  {
    id: 'anton',
    typeface: 'Anton',
    root: 'Anton',
    category: 'condensed-display',
    weights: ['Anton_400Regular'],
    reason:
      'One weight, very large, very condensed. For the line a person is meant to read across the room, not the line they read at arm length.',
  },
  {
    id: 'bebas-neue',
    typeface: 'Bebas Neue',
    root: 'BebasNeue',
    category: 'condensed-display',
    weights: ['BebasNeue_400Regular'],
    reason:
      'Condensed caps at a smaller size than Anton. Carries the price-and-detail register of a market stall sign.',
  },
  {
    id: 'playfair-display',
    typeface: 'Playfair Display',
    root: 'PlayfairDisplay',
    category: 'high-contrast-serif',
    weights: [
      'PlayfairDisplay_400Regular', 'PlayfairDisplay_700Bold',
      'PlayfairDisplay_400Regular_Italic', 'PlayfairDisplay_700Bold_Italic',
    ],
    reason:
      'The only serif with enough weight range to carry both a garment label and a headline. Thin to bold within one face, which is what a caption and its title need.',
  },
  {
    id: 'caveat',
    typeface: 'Caveat',
    root: 'Caveat',
    category: 'hand-script',
    weights: ['Caveat_400Regular'],
    reason:
      'A hand-written annotation, which is how a person marks up something they are selling. Not a decorative script — a note.',
  },
  {
    id: 'pacifico',
    typeface: 'Pacifico',
    root: 'Pacifico',
    category: 'rounded-display',
    weights: ['Pacifico_400Regular'],
    reason:
      'Rounded, soft, friendly. The register a hand-me-down or a repaired thing needs when the point is that it was cared for.',
  },
  {
    id: 'lobster',
    typeface: 'Lobster',
    root: 'Lobster',
    category: 'vintage-display',
    weights: ['Lobster_400Regular'],
    reason:
      'A vintage display face for second-hand goods with a period. Distinct from the two condensed faces above, which read modern.',
  },
  {
    id: 'dancing-script',
    typeface: 'Dancing Script',
    root: 'DancingScript',
    category: 'hand-script',
    weights: ['DancingScript_400Regular'],
    reason:
      'A connected script for a signature or a thank-you card. Caveat is the note; this is the greeting.',
  },
  {
    id: 'press-start-2p',
    typeface: 'Press Start 2P',
    root: 'PressStart2P',
    category: 'retro-pixel',
    weights: ['PressStart2P_400Regular'],
    reason:
      'Pixel type for archival and gaming stock, where the letterform is part of the object being sold.',
  },
];

const FACE_BY_ID = new Map(TEXT_FACES.map((face) => [face.id, face]));
const FACE_BY_WEIGHT = new Map(TEXT_FACES.flatMap((face) => face.weights.map((weight) => [weight, face])));

export function textFaceById(id: string): TextFace | undefined {
  return FACE_BY_ID.get(id);
}

/** Which face a rendered font file belongs to, given the file name it resolved to. */
export function textFaceForWeight(weight: string): TextFace | undefined {
  return FACE_BY_WEIGHT.get(weight);
}

/** Every weight this app is allowed to request, on screen and in export alike. */
export const TEXT_FACE_WEIGHTS: readonly string[] = TEXT_FACES.flatMap((face) => [...face.weights]);
