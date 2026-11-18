/**
 * CropTopBar — close · undo · reset (dirty) · done header row for
 * CreatorCropSheet. Extracted verbatim from the sheet's JSX; handlers are
 * passed in as props, theme/labels are pulled from the same contexts.
 */
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { cropSheetStyles as styles } from './cropSheetStyles';

interface CropTopBarProps {
  onClose: () => void;
  onUndo: () => void;
  canUndo: boolean;
  isDirty: boolean;
  onResetAll: () => void;
  onDone: () => void;
  isProcessing: boolean;
  imageLoadFailed: boolean;
}

export function CropTopBar({
  onClose,
  onUndo,
  canUndo,
  isDirty,
  onResetAll,
  onDone,
  isProcessing,
  imageLoadFailed }: CropTopBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  /** Processing or a failed load — either way this surface cannot commit a crop. */
  const blocked = isProcessing || imageLoadFailed;

  return (
    <View style={styles.topBar}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <AnimatedPressable
          onPress={onClose}
          style={styles.topBtn}
          accessibilityLabel={t('crop.closeA11y')}
          accessibilityHint={t('crop.closeHint')}
          accessibilityRole="button"
        >
          <AppIcon name="close" size={IconSize.standard} color="textPrimary" opticalCenter={true} accessible={false} />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onUndo}
          disabled={!canUndo}
          style={[styles.topBtn, { opacity: canUndo ? 1 : 0.35 }]}
          accessibilityLabel={t('crop.undoA11y')}
          accessibilityHint={t('crop.undoHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canUndo }}
        >
          <CreatorGlyph name="undo" size={IconSize.standard} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
        </AnimatedPressable>
      </View>

      {isDirty ? (
        <AnimatedPressable
          onPress={onResetAll}
          style={styles.resetBtn}
          accessibilityLabel={t('crop.resetA11y')}
          accessibilityHint={t('crop.resetHint')}
          accessibilityRole="button"
        >
          <Text style={[styles.resetText, { color: colors.textSecondary }]}>
            {t('crop.reset')}
          </Text>
        </AnimatedPressable>
      ) : (
        <View style={styles.resetBtn} />
      )}

      <AnimatedPressable
        onPress={onDone}
        // One condition, three consequences. The button used to be disabled for
        // `imageLoadFailed` while still drawn at full opacity and announced as
        // enabled, so a failed load left the only commit action inert with no
        // explanation.
        disabled={blocked}
        style={[styles.doneBtn, { backgroundColor: colors.brand, opacity: blocked ? 0.5 : 1 }]}
        accessibilityLabel={t('crop.applyA11y')}
        accessibilityHint={imageLoadFailed
          ? t('crop.applyUnavailableHint')
          : t('crop.applyHint')}
        accessibilityRole="button"
        accessibilityState={{ disabled: blocked }}
      >
        {isProcessing
          ? <ActivityIndicator size="small" color={colors.textInverse} />
          : (
            <Text style={[styles.doneText, { color: colors.textInverse }]}>
              {t('crop.done')}
            </Text>
          )}
      </AnimatedPressable>
    </View>
  );
}
