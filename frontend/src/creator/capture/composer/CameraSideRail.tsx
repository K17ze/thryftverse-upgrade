import React from 'react';
import { View, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { HitSlop } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { styles } from '../CreatorCameraStyles';

// ── Camera side rail ─────────────────────────────────────────────────
// Snapchat grammar (01-launch.xml): secondary capture controls live in a
// right-edge vertical rail ordered Flip Camera → Flash → Sounds → More
// (content-desc on the camera_mode_icon_image_view column), leaving the
// bottom bar to Memories(gallery) + shutter + the lens strip.
//
// "Sounds" is intentionally absent: the only audio surface in the build
// (tools/audio/AudioBrowserSheet) has no library backend — its own header
// documents the honest empty state — and CreatorInitialMedia carries no
// capture-time audio field, so a rail entry would open a sheet in which
// nothing can be selected or persisted. Per the truthfulness gate a dead
// rail button is worse than a missing one; wire it when a real audio
// backend + a capture-time audio contract exist.
//
// Transparent 44pt targets over the top scrim — glyph legibility comes
// from the gradient, not plates.

export interface CameraSideRailProps {
  insets: EdgeInsets;
  onFlip: () => void;
  flash: 'off' | 'on' | 'auto';
  onCycleFlash: () => void;
  onOpenTools: () => void;
}

export function CameraSideRail({ insets, onFlip, flash, onCycleFlash, onOpenTools }: CameraSideRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const flashState =
    flash === 'off'
      ? t('capture.flashOff')
      : flash === 'auto'
        ? t('capture.flashAuto')
        : t('capture.flashOn');
  return (
    <View
      style={[styles.sideRail, { top: Math.max(insets.top, 16) + 60 }]}
      pointerEvents="box-none"
    >
      <Pressable
        style={({ pressed }) => [styles.sideRailBtn, pressed && { backgroundColor: colors.scrimTextTertiary }]}
        onPress={onFlip}
        hitSlop={HitSlop.around(20)}
        accessibilityLabel={t('capture.railFlip')}
        accessibilityHint={t('capture.railFlipHint')}
        accessibilityRole="button"
      >
        <Ionicons name="camera-reverse-outline" size={20} color={colors.scrimTextPrimary} />
      </Pressable>
      <Pressable
        style={({ pressed }) => [
          styles.sideRailBtn,
          pressed && { backgroundColor: colors.scrimTextTertiary },
          flash !== 'off' && { backgroundColor: colors.scrimTextTertiary },
        ]}
        onPress={onCycleFlash}
        hitSlop={HitSlop.around(20)}
        accessibilityLabel={t('capture.railFlash', { state: flashState })}
        accessibilityHint={t('capture.railFlashHint')}
        accessibilityRole="button"
      >
        <Ionicons
          name={flash === 'off' ? 'flash-off' : flash === 'auto' ? 'flash-outline' : 'flash'}
          size={20}
          color={flash === 'off' ? colors.scrimTextPrimary : colors.brand}
        />
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.sideRailBtn, pressed && { backgroundColor: colors.scrimTextTertiary }]}
        onPress={onOpenTools}
        hitSlop={HitSlop.around(20)}
        accessibilityLabel={t('capture.railMore')}
        accessibilityHint={t('capture.railMoreHint')}
        accessibilityRole="button"
      >
        <Ionicons name="ellipsis-vertical" size={20} color={colors.scrimTextPrimary} />
      </Pressable>
    </View>
  );
}
