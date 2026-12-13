import React from 'react';
import { View, StatusBar, StyleSheet } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { CommerceDetailHeader } from '../commerce/detail';
import { useAppTheme } from '../../theme/ThemeContext';
import {
  CommerceStateCanvas,
  type CommerceStateCanvasProps,
} from '../commerce/CommerceStateCanvas';

export type ItemDetailStateCanvasProps = CommerceStateCanvasProps & { onBack: () => void };

/**
 * Full-screen state scene for the item detail early returns — loading,
 * error and not-found. The themed container + translucent StatusBar wrap
 * the shared commerce state canvas so every state scene renders the same
 * chrome as the populated screen.
 */
export function ItemDetailStateCanvas({ onBack, ...props }: ItemDetailStateCanvasProps) {
  const scrollY = useSharedValue(0);
  const { isDark, colors } = useAppTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar translucent backgroundColor="transparent" barStyle={isDark ? 'light-content' : 'dark-content'} />
      <CommerceDetailHeader scrollY={scrollY} onBack={onBack} pinned={{}} />
      <CommerceStateCanvas {...props} topInsetHandled />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
