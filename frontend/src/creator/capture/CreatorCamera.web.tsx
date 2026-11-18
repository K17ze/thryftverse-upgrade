import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { AppIconButton } from '../../components/common/AppIconButton';
import type { CreatorInitialMedia, CreatorEntryIntent } from '../../navigation/types';
import { Control, EditorCanvas, Radius, Space } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { CaptureViewport } from './CaptureViewport';

export interface CreatorCameraProps {
  mode: 'poster' | 'look' | 'visual-search' | 'moodboard';
  onCapture: (uri: string) => void;
  onCaptureBatch?: (captures: CreatorInitialMedia[], intent?: CreatorEntryIntent) => void;
  onGallery: () => void;
  onGalleryLongPress?: () => void;
  onClose: () => void;
  renderBottomOverlay?: () => React.ReactNode;
  renderTopRightAccessory?: () => React.ReactNode;
  onViewportChange?: (viewport: CaptureViewport | null) => void;
  /** Accepted for prop parity with the native camera — the web surface
   *  delegates acquisition to the system picker, which has its own
   *  multi-select, so these are intentionally unused. */
  initialMultiCapture?: boolean;
  maxCaptures?: number;
  /** Prop parity with the native camera — the web acquisition surface has
   *  no in-place review overlay, so this is intentionally unused. */
  reviewComposerActions?: boolean;
}

/**
 * Browser acquisition surface.
 *
 * Vision Camera is a native module and must never be imported into the web
 * bundle. Web creation starts from the system file picker instead, while the
 * native implementation keeps the full camera, effects and multi-capture UI.
 */
export default function CreatorCameraWeb({
  mode,
  onGallery,
  onGalleryLongPress,
  onClose,
  renderBottomOverlay,
  renderTopRightAccessory,
  onViewportChange,
}: CreatorCameraProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const insets = useSafeAreaInsets();

  useEffect(() => {
    onViewportChange?.(null);
    return () => onViewportChange?.(null);
  }, [onViewportChange]);

  const noun = mode === 'look' ? t('camera.nounLook')
    : mode === 'poster' ? t('camera.nounPoster')
    : mode === 'moodboard' ? t('camera.nounMoodboard')
    : t('camera.nounSearch');

  return (
    <View style={[styles.root, { backgroundColor: EditorCanvas }]}>
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, Space.sm) }]}>
        <AppIconButton
          name="close"
          size={IconSize.lg}
          color="textInverse"
          containerVariant="blur"
          onPress={onClose}
          accessibilityLabel={t('capture.webCloseA11y')}
          accessibilityHint={t('capture.webCloseHint')}
        />
        {renderTopRightAccessory ? renderTopRightAccessory() : <View style={styles.balance} />}
      </View>

      <View style={styles.content}>
        <AppIcon name="images" size={IconSize.display} color="textInverse" opticalCenter accessible={false} />
        <Text style={[styles.title, { color: colors.textInverse }]}>{t('capture.webTitle')}</Text>
        <Text style={[styles.body, { color: colors.scrimTextSecondary }]}>{t('capture.webBody', { noun })}</Text>
        <AnimatedPressable
          style={[styles.primaryAction, { backgroundColor: colors.textInverse }]}
          onPress={onGallery}
          onLongPress={onGalleryLongPress}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={t('capture.webChooseA11y')}
          accessibilityHint={t('capture.webChooseHint', { noun })}
        >
          <Text style={[styles.primaryActionLabel, { color: colors.textPrimary }]}>{t('capture.webChooseLabel')}</Text>
        </AnimatedPressable>
      </View>

      {renderBottomOverlay ? renderBottomOverlay() : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 520,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: Space.sm,
    right: Space.sm,
    zIndex: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balance: {
    width: Control.hit,
    height: Control.hit,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xl,
    paddingBottom: 128,
  },
  title: {
    marginTop: Space.lg,
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    textAlign: 'center',
  },
  body: {
    marginTop: Space.sm,
    maxWidth: 320,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
  },
  primaryAction: {
    minWidth: 184,
    minHeight: Control.row + 12,
    marginTop: Space.xl,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
});
