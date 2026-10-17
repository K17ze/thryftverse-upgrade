/** Exact bundled faces. Loading never substitutes an arbitrary system font.
 *
 * Each key here is a weight of a face declared in `textFaces.ts`. The requires
 * stay literal because the bundler resolves them at build time, so the parity
 * between the two lists is enforced by test
 * (`__tests__/textFaceParityContract.test.ts`) rather than by construction.
 * Anything offered in a picker must appear here, or the export renderer refuses
 * to render the artwork.
 */
export const TEXT_FONT_MODULES: Record<string, () => number> = {
  Anton_400Regular: () => require('@expo-google-fonts/anton/400Regular/Anton_400Regular.ttf'),
  BebasNeue_400Regular: () => require('@expo-google-fonts/bebas-neue/400Regular/BebasNeue_400Regular.ttf'),
  Caveat_400Regular: () => require('@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf'),
  DancingScript_400Regular: () => require('@expo-google-fonts/dancing-script/400Regular/DancingScript_400Regular.ttf'),
  Inter_400Regular: () => require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
  Inter_500Medium: () => require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
  Inter_600SemiBold: () => require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  Inter_700Bold: () => require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
  Inter_400Regular_Italic: () => require('@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf'),
  Inter_600SemiBold_Italic: () => require('@expo-google-fonts/inter/600SemiBold_Italic/Inter_600SemiBold_Italic.ttf'),
  Inter_700Bold_Italic: () => require('@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf'),
  PlayfairDisplay_400Regular: () => require('@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf'),
  PlayfairDisplay_700Bold: () => require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf'),
  PlayfairDisplay_400Regular_Italic: () => require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf'),
  PlayfairDisplay_700Bold_Italic: () => require('@expo-google-fonts/playfair-display/700Bold_Italic/PlayfairDisplay_700Bold_Italic.ttf'),
  Lobster_400Regular: () => require('@expo-google-fonts/lobster/400Regular/Lobster_400Regular.ttf'),
  Pacifico_400Regular: () => require('@expo-google-fonts/pacifico/400Regular/Pacifico_400Regular.ttf'),
  PressStart2P_400Regular: () => require('@expo-google-fonts/press-start-2p/400Regular/PressStart2P_400Regular.ttf'),
};
