import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { Control, HitSlop, Space } from '../../../theme/designTokens';
import { PressScale } from '../../shared/CreatorAnimations';
import { styles } from '../CreatorCameraStyles';

// ── Top controls — close (left), flash + tools (right) ───────────────
// Same chrome grammar as the composer top bars: a ghost Control.hit box
// carrying a scrim glyph, the derived 48pt reach, PressScale feedback.

export interface CameraTopBarProps {
  insets: EdgeInsets;
  onClose: () => void;
  renderTopRightAccessory?: () => React.ReactNode;
}

export function CameraTopBar({
  insets,
  onClose,
  renderTopRightAccessory }: CameraTopBarProps) {
  return (
    <View style={[styles.topBar, { paddingTop: Math.max(insets.top, Space.md) + Space.sm }]} pointerEvents="box-none">
      <PressScale
        style={styles.topIconBtn}
        onPress={onClose}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel="Close camera"
        accessibilityHint="Closes the camera without capturing"
        accessibilityRole="button"
      >
        <AppIcon concept="close" size="standard" color="scrimTextPrimary" decorative />
      </PressScale>

      <View style={styles.topRightControls}>
        {renderTopRightAccessory?.()}
      </View>
    </View>
  );
}
