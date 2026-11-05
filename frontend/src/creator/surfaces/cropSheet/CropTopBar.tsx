/**
 * CropTopBar — close · undo · reset (dirty) · done header row for
 * CreatorCropSheet. Extracted verbatim from the sheet's JSX; handlers are
 * passed in as props, theme/labels are pulled from the same contexts.
 */
import React from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { PressScale } from '../../shared/CreatorAnimations';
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
        <PressScale
          onPress={onClose}
          style={styles.topBtn}
          accessibilityLabel="Close crop"
          accessibilityHint="Closes without cropping"
          accessibilityRole="button"
        >
          <AppIcon name="close" size={22} color="textPrimary" opticalCenter={true} accessible={false} />
        </PressScale>
        <PressScale
          onPress={onUndo}
          disabled={!canUndo}
          style={[styles.topBtn, { opacity: canUndo ? 1 : 0.35 }]}
          accessibilityLabel="Undo last edit"
          accessibilityHint="Restores the previous crop, rotation, flip, straighten and framing"
          accessibilityRole="button"
          accessibilityState={{ disabled: !canUndo }}
        >
          <CreatorGlyph name="undo" size={22} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
        </PressScale>
      </View>

      {isDirty ? (
        <PressScale
          onPress={onResetAll}
          style={styles.resetBtn}
          accessibilityLabel="Reset all edits"
          accessibilityHint="Restores the original photo, ratio, angle, flips and focal point"
          accessibilityRole="button"
        >
          <Text style={[styles.resetText, { color: colors.textSecondary }]}>
            {t('crop.reset')}
          </Text>
        </PressScale>
      ) : (
        <View style={styles.resetBtn} />
      )}

      <PressScale
        onPress={onDone}
        // One condition, three consequences. The button used to be disabled for
        // `imageLoadFailed` while still drawn at full opacity and announced as
        // enabled, so a failed load left the only commit action inert with no
        // explanation.
        disabled={blocked}
        style={[styles.doneBtn, { backgroundColor: colors.brand, opacity: blocked ? 0.5 : 1 }]}
        accessibilityLabel="Apply crop"
        accessibilityHint={imageLoadFailed
          ? 'Unavailable: the photo could not be loaded'
          : 'Applies the crop'}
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
      </PressScale>
    </View>
  );
}
