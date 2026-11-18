import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Location Picker ───────────────────────────────────────────────

type LocationPayload = Extract<CreatorLayer, { type: 'location' }>['payload'];

export const LocationPicker = React.memo(function LocationPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'location';
  const existingPayload = editingLayer?.type === 'location' ? editingLayer.payload : null;

  const [placeName, setPlaceName] = useState(existingPayload?.placeName ?? '');

  const canSave = placeName.trim().length > 0;

  const handleAdd = useCallback(() => {
    if (!canSave) return;
    const payload: LocationPayload = {
      placeName: placeName.trim() };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('location'), 10),
        type: 'location',
        width: 0.4,
        height: 0.06,
        payload });
    }
    haptic.medium();
    onClose();
  }, [placeName, canSave, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.location.editTitle') : t('stickers.location.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={styles.stickerPreviewPill}>
          <AppIcon name="location-outline" size="sm" color="textInverse" decorative />
          <Text style={styles.stickerPreviewPillText}>{placeName || t('stickers.location.previewFallback')}</Text>
        </View>
        <Text style={styles.pickerSectionLabel}>{t('stickers.location.sectionLabel')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.location.inputPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={placeName}
          onChangeText={setPlaceName}
          maxLength={80}
          accessibilityLabel={t('stickers.location.inputA11y')}
          accessibilityHint={t('stickers.location.inputHint')}
        />
        <AnimatedPressable onPress={handleAdd} style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]} disabled={!canSave} accessibilityLabel={isEditing ? t('stickers.location.saveA11yEdit') : t('stickers.location.saveA11yAdd')}
        accessibilityHint={t('stickers.location.saveHint')} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.location.update') : t('stickers.location.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
