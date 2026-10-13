/** Exact bundled faces. Loading never substitutes an arbitrary system font. */
export const TEXT_FONT_MODULES: Record<string, () => number> = {
  Anton_400Regular: () => require('@expo-google-fonts/anton/400Regular/Anton_400Regular.ttf'),
  BebasNeue_400Regular: () => require('@expo-google-fonts/bebas-neue/400Regular/BebasNeue_400Regular.ttf'),
  Caveat_400Regular: () => require('@expo-google-fonts/caveat/400Regular/Caveat_400Regular.ttf'),
  Inter_400Regular: () => require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
  Inter_600SemiBold: () => require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  Inter_700Bold: () => require('@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf'),
  Inter_400Regular_Italic: () => require('@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf'),
  Inter_600SemiBold_Italic: () => require('@expo-google-fonts/inter/600SemiBold_Italic/Inter_600SemiBold_Italic.ttf'),
  Inter_700Bold_Italic: () => require('@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf'),
  PlayfairDisplay_400Regular: () => require('@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf'),
  PlayfairDisplay_700Bold: () => require('@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf'),
  PlayfairDisplay_400Regular_Italic: () => require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf'),
  PlayfairDisplay_700Bold_Italic: () => require('@expo-google-fonts/playfair-display/700Bold_Italic/PlayfairDisplay_700Bold_Italic.ttf'),
};
