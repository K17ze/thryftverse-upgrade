import React from 'react';
import { View, Pressable } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { HitSlop, Control } from '../../../theme/designTokens';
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
// from the gradient, not plates. Icons ride the creator rail band
// (IconSize.lg = 24pt, the size every other rail cell draws via
// CreatorToolButton); the launch-screen evidence (01-launch.xml) shows
// ~33dp cells on a ~46dp pitch, which a 24pt glyph in a 44pt target
// reproduces.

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
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.railFlip')}
        accessibilityHint={t('capture.railFlipHint')}
        accessibilityRole="button"
      >
        <AppIcon name="camera-reverse-outline" size="lg" color="scrimTextPrimary" decorative />
      </Pressable>
      <Pressable
        style={({ pressed }) => [
          styles.sideRailBtn,
          pressed && { backgroundColor: colors.scrimTextTertiary },
          flash !== 'off' && { backgroundColor: colors.scrimTextTertiary },
        ]}
        onPress={onCycleFlash}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.railFlash', { state: flashState })}
        accessibilityHint={t('capture.railFlashHint')}
        accessibilityRole="button"
      >
        <AppIcon
          name={flash === 'off' ? 'flash-off' : flash === 'auto' ? 'flash-outline' : 'flash'}
          size="lg"
          color={flash === 'off' ? 'scrimTextPrimary' : 'brand'}
          decorative
        />
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.sideRailBtn, pressed && { backgroundColor: colors.scrimTextTertiary }]}
        onPress={onOpenTools}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.railMore')}
        accessibilityHint={t('capture.railMoreHint')}
        accessibilityRole="button"
      >
        <AppIcon name="ellipsis-vertical" size="lg" color="scrimTextPrimary" decorative />
      </Pressable>
    </View>
  );
}
