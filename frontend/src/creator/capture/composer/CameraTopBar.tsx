import React from 'react';
import { View, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { IconGrammar, HitSlop } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { styles } from '../CreatorCameraStyles';

// ── Top controls — close (left), flash + tools (right) ───────────────

export interface CameraTopBarProps {
  insets: EdgeInsets;
  onClose: () => void;
  renderTopRightAccessory?: () => React.ReactNode;
}

export function CameraTopBar({
  insets,
  onClose,
  renderTopRightAccessory }: CameraTopBarProps) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 16) + 8 }]} pointerEvents="box-none">
      <Pressable
        style={({ pressed }) => [styles.topIconBtn, pressed && styles.btnPressed]}
        onPress={onClose}
        hitSlop={12}
        accessibilityLabel="Close camera"
        accessibilityHint="Closes the camera without capturing"
        accessibilityRole="button"
      >
        <Ionicons name="close" size={IconGrammar.standard} color={colors.scrimTextPrimary} />
      </Pressable>

      <View style={styles.topRightControls}>
        {renderTopRightAccessory?.()}
      </View>
    </View>
  );
}
