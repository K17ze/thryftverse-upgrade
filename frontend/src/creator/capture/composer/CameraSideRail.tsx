import React from 'react';
import { View } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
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
// "Sounds" is absent from the capture rail because this rail controls the
// camera session itself. The composition editor has a separate music sheet
// for uploading a finalized audio track; CreatorInitialMedia still has no
// capture-time audio field for this camera surface to persist.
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
  /** Whether the active lens has flash or torch hardware. Front cameras
   *  report neither — offering a Flash control that cannot fire is a
   *  dishonest affordance, so the button is omitted entirely (iOS
   *  grammar). Defaults true for callers without device capability. */
  flashAvailable?: boolean;
  onCycleFlash: () => void;
  onOpenTools: () => void;
}

export function CameraSideRail({ insets, onFlip, flash, flashAvailable = true, onCycleFlash, onOpenTools }: CameraSideRailProps) {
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
      <AnimatedPressable
        style={styles.sideRailBtn}
        onPress={onFlip}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.railFlip')}
        accessibilityHint={t('capture.railFlipHint')}
        accessibilityRole="button"
      >
        <AppIcon name="camera-reverse-outline" size="lg" color="scrimTextPrimary" decorative />
      </AnimatedPressable>
      {flashAvailable && (
        <AnimatedPressable
          style={[styles.sideRailBtn, flash !== 'off' && { backgroundColor: colors.scrimTextTertiary }]}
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
        </AnimatedPressable>
      )}
      <AnimatedPressable
        style={styles.sideRailBtn}
        onPress={onOpenTools}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('capture.railMore')}
        accessibilityHint={t('capture.railMoreHint')}
        accessibilityRole="button"
      >
        <AppIcon name="ellipsis-vertical" size="lg" color="scrimTextPrimary" decorative />
      </AnimatedPressable>
    </View>
  );
}
