import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space, Radius, Stroke, Control, HitSlop } from '../../theme/designTokens';
import { EVIDENCE_TILE_SCRIM, EVIDENCE_TILE_SCRIM_FAILED } from '../../constants/colors';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { Caption } from '../ui/Text';
import type {
  SupportEvidenceErrorKind,
  SupportEvidenceFile,
} from '../../services/supportEvidence';
import { IconSize } from '../../theme/iconTokens';

export interface SupportEvidenceFileListProps {
  files: SupportEvidenceFile[];
  /** Product cap passed down so the count line can show used/total. */
  maxFiles?: number;
  canAdd: boolean;
  allowDocuments?: boolean;
  disabled?: boolean;
  onAddPhotos: () => void;
  /** When provided, a camera capture button is rendered next to gallery. */
  onTakePhoto?: () => void;
  onAddDocument?: () => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}

const ERROR_KEY: Record<SupportEvidenceErrorKind, string> = {
  too_large: 'errors.tooLarge',
  unsupported_type: 'errors.unsupportedType',
  unauthorized: 'errors.unauthorized',
  network: 'errors.network',
  server: 'errors.server',
  rejected: 'errors.rejected',
  unknown: 'errors.unknown',
};

/**
 * Per-file evidence filmstrip — the typed file list (uploading / uploaded /
 * failed + server file ids) rendered for support tickets, appeals and
 * return-case evidence. Photos render as thumbnails, PDFs as document
 * tiles; failed rows offer an honest retry and every row can be detached.
 */
export function SupportEvidenceFileList({
  files,
  maxFiles,
  canAdd,
  allowDocuments = true,
  disabled = false,
  onAddPhotos,
  onTakePhoto,
  onAddDocument,
  onRetry,
  onRemove,
}: SupportEvidenceFileListProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('supportMedia');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const firstFailure = files.find(
    (file) => file.status === 'failed' && file.error,
  );

  return (
    <View style={styles.container}>
      {files.length > 0 ? (
        <View style={styles.grid}>
          {files.map((file, index) => (
            <View key={file.id} style={styles.tileWrap}>
              {file.kind === 'document' ? (
                <View style={styles.docTile}>
                  <AppIcon
                    name="document-text-outline"
                    size="md"
                    color="textSecondary"
                    decorative
                  />
                  <Text style={styles.docName} numberOfLines={2}>
                    {file.fileName}
                  </Text>
                </View>
              ) : (
                <CachedImage
                  uri={file.publicUrl ?? file.localUri}
                  style={styles.tile}
                  contentFit="cover"
                />
              )}

              {file.status === 'uploading' ? (
                <View style={styles.stateOverlay}>
                  <ActivityIndicator size="small" color={colors.textInverse} />
                </View>
              ) : null}

              {file.status === 'failed' ? (
                <Pressable
                  style={[styles.stateOverlay, styles.failedOverlay]}
                  onPress={() => onRetry(file.id)}
                  accessibilityRole="button"
                  accessibilityLabel={t('retryA11y', { name: file.fileName })}
                >
                  <AppIcon
                    decorative
                    name="refresh-outline"
                    size="md"
                    color="textInverse"
                  />
                </Pressable>
              ) : null}

              {file.status === 'uploaded' ? (
                <View style={styles.doneBadge}>
                  <AppIcon name="checkmark" size="micro" color="textInverse" decorative />
                </View>
              ) : null}

              {file.status !== 'uploading' ? (
                <Pressable
                  style={styles.removeBtn}
                  onPress={() => onRemove(file.id)}
                  hitSlop={HitSlop.around(IconSize.lg)}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityLabel={t('removeA11y', {
                    name: file.fileName || String(index + 1),
                  })}
                >
                  <AppIcon name="close-circle" size="lg" color="dangerText" decorative />
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {firstFailure?.error ? (
        <Caption color={colors.dangerText} style={styles.errorLine}>
          {t(ERROR_KEY[firstFailure.error.kind] ?? 'errors.unknown')}
        </Caption>
      ) : null}

      {canAdd ? (
        <View style={styles.addRow}>
          <AnimatedPressable
            style={styles.addBtn}
            onPress={onAddPhotos}
            disabled={disabled}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('addPhotoA11y')}
          >
            <AppIcon name="images-outline" size="md" color="brand" decorative />
            <Text style={styles.addBtnText}>{t('addPhoto')}</Text>
          </AnimatedPressable>
          {onTakePhoto ? (
            <AnimatedPressable
              style={styles.addBtn}
              onPress={onTakePhoto}
              disabled={disabled}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('addCameraA11y')}
            >
              <AppIcon name="camera-outline" size="md" color="brand" decorative />
              <Text style={styles.addBtnText}>{t('camera')}</Text>
            </AnimatedPressable>
          ) : null}
          {allowDocuments ? (
            <AnimatedPressable
              style={styles.addBtn}
              onPress={onAddDocument}
              disabled={disabled}
              scaleValue={0.97}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('addDocumentA11y')}
            >
              <AppIcon name="document-outline" size="md" color="brand" decorative />
              <Text style={styles.addBtnText}>{t('addDocument')}</Text>
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}

      {maxFiles !== undefined && files.length > 0 ? (
        <Caption color={colors.textMuted} style={styles.countLine}>
          {t('count', { count: files.length, max: maxFiles })}
        </Caption>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      gap: Space.sm,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.sm,
    },
    tileWrap: {
      position: 'relative',
    },
    tile: {
      width: Space.xl + Space.xl + Space.sm,
      height: Space.xl + Space.xl + Space.sm,
      borderRadius: Radius.md,
    },
    docTile: {
      width: Space.xl + Space.xl + Space.sm,
      height: Space.xl + Space.xl + Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.hairline,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xxs,
      paddingHorizontal: Space.xxs,
    },
    docName: {
      fontSize: TypographyV2.meta.size - 2,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    stateOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      borderRadius: Radius.md,
      backgroundColor: EVIDENCE_TILE_SCRIM,
      alignItems: 'center',
      justifyContent: 'center',
    },
    failedOverlay: {
      backgroundColor: EVIDENCE_TILE_SCRIM_FAILED,
      // The retry target is the tile-filling scrim (72pt tile), not the glyph.
      // Declaring the Control.hit floor keeps the touch box provably >=44pt
      // without slop that would reach into the neighbouring tile.
      minWidth: Control.hit,
      minHeight: Control.hit,
    },
    doneBadge: {
      position: 'absolute',
      bottom: Space.xxs,
      right: Space.xxs,
      width: Space.md,
      height: Space.md,
      borderRadius: Radius.full,
      backgroundColor: colors.success,
      alignItems: 'center',
      justifyContent: 'center',
    },
    removeBtn: {
      position: 'absolute',
      top: -Space.xs,
      right: -Space.xs,
      minWidth: Control.hit / 2,
      minHeight: Control.hit / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderRadius: Radius.full,
    },
    errorLine: {
      lineHeight: TypographyV2.meta.lineHeight + 2,
    },
    addRow: {
      flexDirection: 'row',
      gap: Space.sm,
    },
    addBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xsSm,
      minHeight: Control.row,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      borderStyle: 'dashed',
      borderColor: colors.border,
    },
    addBtnText: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.brand,
    },
    countLine: {
      marginTop: Space.xxs,
    },
  });
}
