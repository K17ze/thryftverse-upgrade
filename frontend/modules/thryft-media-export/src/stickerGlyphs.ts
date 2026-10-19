/**
 * Sticker glyphs — the icon half of a poster sticker.
 *
 * A location, a clock and a link are laid out as an icon beside a line of text,
 * and a question card carries two icons inside its response row. Until now the
 * on-device image export could draw the text and the frame and had to refuse the
 * whole object, because this module had no way to reach an icon. It does not
 * need its own icon set: the composer draws these stickers with Ionicons
 * (`creator/studio/layers/LocationLayerContent.tsx:23`,
 * `TimeLayerContent.tsx:29`, `QuestionLayerContent.tsx:19,22`), and the package
 * that renders them ships the font file and the table turning a glyph name into
 * a code point.
 *
 * The code points below are copied from that table
 * (`@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json`)
 * rather than imported across the package boundary, and
 * `creator/export/__tests__/stickerChipParity.test.ts` asserts they still match
 * the installed table and the names the components pass to `<Ionicons name>`:
 * the same arrangement `textTypography.ts` uses for metrics and
 * `textFaceParityContract.test.ts` uses for fonts, because a Nitrogen module
 * resolves app packages differently from the app itself.
 *
 * The rule `textFaces.ts` states for typefaces applies here too: a glyph may be
 * requested only if the file that contains it is bundled. A missing glyph is a
 * refusal, never a substitute.
 */

/** The icon face, resolved the way `textFonts.ts` resolves a typeface: a
 * require the bundler turns into an asset the renderer can load. The path is
 * the one `@expo/vector-icons/build/Ionicons.js` imports for the `Ionicons`
 * component the interface draws these stickers with, so it is the same file. */
export const ICON_FONT_MODULES: Record<string, () => number> = {
  Ionicons: () => require('@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf'),
};

export const STICKER_GLYPH_FACE = 'Ionicons';

/**
 * The single glyph each sticker kind draws, by the name the composer uses.
 * Values are the installed Ionicons table: `location-outline` 62405 (0xF3C5),
 * `time-outline` 62942 (0xF5DE), `timer-outline` 62945 (0xF5E1),
 * `link-outline` 62393 (0xF3B9), `chatbubbles-outline` 61976 (0xF218),
 * `arrow-up` 61765 (0xF145). A name that is not here is not drawn.
 *
 * `time-outline` and `timer-outline` are two different icons and the app uses
 * both: a countdown shows a clock face (`CountdownLayerContent.tsx:34`), a poll's
 * open-time badge shows a stopwatch (`VoteLayerContent.tsx:33`). Choosing the one
 * already in this file would draw the wrong object.
 */
export const STICKER_GLYPH_NAMES = {
  location: 'location-outline',
  time: 'time-outline',
  link: 'link-outline',
  // The question card carries two: the response affordance and the send ring
  // inside it (`QuestionLayerContent.tsx:19,22`).
  chatbubbles: 'chatbubbles-outline',
  timer: 'timer-outline',
  send: 'arrow-up',
  // The music sticker carries both ends of itself: the note inside the tile when
  // the document carries no artwork, and the play affordance at the right end
  // (`MusicLayerContent.tsx:52,72`). The published frame draws the same two
  // (`compositionRenderer.ts:2033,2042`).
  musicalNotes: 'musical-notes',
  // The two the marketplace stickers pass to `<Ionicons name="…">`
  // (`ProductLayerContent.tsx:86`, `LookLayerContent.tsx:16`).
  bagHandleOutline: 'bag-handle-outline',
  shirtOutline: 'shirt-outline',
  play: 'play',
} as const;

export const STICKER_GLYPH_CODEPOINTS: Readonly<Record<string, number>> = {
  'location-outline': 0xF3C5,
  'time-outline': 0xF5DE,
  'timer-outline': 0xF5E1,
  'link-outline': 0xF3B9,
  'chatbubbles-outline': 0xF218,
  'arrow-up': 0xF145,
  // Read off the glyph map the app's own icon package ships
  // (`@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json:894,987`
  // as 62569 and 62662), which is the font `@expo/vector-icons` renders the
  // component's `<Ionicons name="…">` with, and checked against it by
  // `stickerChipParity.test.ts` on every run. Not derived from a name convention:
  // `play-circle` at 62669 is a different glyph and is not what the component asks for.
  'musical-notes': 0xF469,
  'play': 0xF4C6,
  // `ProductLayerContent.tsx:86` and `LookLayerContent.tsx:16` pass these names to
  // `<Ionicons name="…">`. Read off the same shipped glyph map, at 61791 and 62849.
  // Neither name is implied by the other: `bag-handle` at 61790 and `shirt` at 62848
  // are the filled variants the components do not ask for.
  'bag-handle-outline': 0xF15F,
  'shirt-outline': 0xF581,
};

/**
 * The character a glyph name resolves to, or null when this export has no such
 * glyph. A null means the sticker is refused rather than drawn with an empty
 * box or a mark that looks close.
 */
export function stickerGlyphCharacter(name: string): string | null {
  const codePoint = STICKER_GLYPH_CODEPOINTS[name];
  if (typeof codePoint !== 'number' || !Number.isInteger(codePoint) || codePoint < 0x100 || codePoint > 0x10FFFF) return null;
  return String.fromCodePoint(codePoint);
}
