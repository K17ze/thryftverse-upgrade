/**
 * LargePreviewModal — full-screen media preview on long-press.
 *
 * Extracted from MediaBrowserSheet — pure extraction, no behavior change.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
} from 'react-native';
import { Image } from 'expo-image';
import { Control, Space, Radius, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { Motion } from '../../../theme/motionTokens';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { formatDuration, type MediaAsset } from './mediaBrowserTypes';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

interface LargePreviewModalProps {
  asset: MediaAsset | null;
  onClose: () => void;
  colors: ThemeColors;
}

export function LargePreviewModal({ asset, onClose, colors }: LargePreviewModalProps) {
  const { t } = useAppTranslation('creator');
  if (!asset) return null;
  return (
    <Modal visible={!!asset} transparent animationType="fade" onRequestClose={onClose}>
      {/* The scrim is decoration and a dismiss target, not content: as an
          accessibility element it grouped its children, so the labelled Close
          button below was swallowed into an unnamed "image". */}
      <AnimatedPressable
        style={[previewStyles.backdrop, { backgroundColor: colors.mediaOverlayScrim }]}
        onPress={onClose}
        accessible={false}
        importantForAccessibility="no"
      >
        <View style={previewStyles.content}>
          <Image
            source={{ uri: asset.uri }}
            style={previewStyles.image}
            contentFit="contain"
            transition={Motion.duration.deleteDismiss}
            // Reuses the messaging media-preview a11y label — the same
            // "Media preview" announcement ChatMediaPreviewScreen gives
            // its full-screen media. No creator-namespaced equivalent
            // exists and locale keys are frozen this wave.
            accessibilityLabel={t('messaging:mediaPreview.mediaA11y')}
          />
          {asset.mediaType === 'video' && asset.durationMs != null && (
            <View style={[previewStyles.durationBadge, { backgroundColor: colors.mediaOverlayScrim }]}>
              <AppIcon name="play" size={IconSize.xs} color="textInverse" opticalCenter={true} accessible={false} />
              <Text style={[previewStyles.durationText, { color: colors.scrimTextPrimary }]}>
                {formatDuration(asset.durationMs)}
              </Text>
            </View>
          )}
        </View>
        <AnimatedPressable style={[previewStyles.closeBtn, { backgroundColor: colors.scrimTextTertiary }]} onPress={onClose} hitSlop={HitSlop.around(IconSize.hero)} accessibilityLabel={t('composer.closePreview')} accessibilityHint={t('common:accessibility.backHint')} accessibilityRole="button">
          <AppIcon name="close" size={IconSize.hero} color="textInverse" opticalCenter={true} accessible={false} />
        </AnimatedPressable>
      </AnimatedPressable>
    </Modal>
  );
}

const previewStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center' },
  content: {
    width: '100%',
    height: '80%' },
  image: {
    width: '100%',
    height: '100%' },
  durationBadge: {
    position: 'absolute',
    bottom: Space.md,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full },
  durationText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  closeBtn: {
    position: 'absolute',
    top: 50,
    right: Space.md,
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' } });
