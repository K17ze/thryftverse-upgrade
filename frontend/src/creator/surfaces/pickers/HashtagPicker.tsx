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
import { PickerShell, baseLayer, createStyles, DEFAULT_STICKER_BG_COLOR } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Hashtag Picker ────────────────────────────────────────────────

type HashtagPayload = Extract<CreatorLayer, { type: 'hashtag' }>['payload'];

export const HashtagPicker = React.memo(function HashtagPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'hashtag';
  const existingPayload = editingLayer?.type === 'hashtag' ? editingLayer.payload : null;

  const [tag, setTag] = useState(existingPayload?.tag ?? '');

  const canSave = tag.trim().length > 0;

  const handleAdd = useCallback(() => {
    if (!canSave) return;
    const cleanTag = tag.trim().replace(/^#/, '');
    const payload: HashtagPayload = {
      tag: cleanTag,
      backgroundColor: DEFAULT_STICKER_BG_COLOR,
      // `#C9A46A` under `#ffffff` is 2.33:1, and every renderer paints the two
      // values this payload carries. The ink is chosen from the ground instead.
      textColor: stickerInkFor(DEFAULT_STICKER_BG_COLOR, colors) };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('hashtag'), 10),
        type: 'hashtag',
        width: 0.4,
        height: 0.06,
        payload });
    }
    haptic.medium();
    onClose();
  }, [tag, canSave, colors, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.hashtag.editTitle') : t('stickers.hashtag.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={styles.stickerPreviewPill}>
          <AppIcon concept="cart" size="sm" color="textInverse" decorative />
          <Text style={styles.stickerPreviewPillText}>#{tag.replace(/^#/, '') || t('stickers.hashtag.previewFallback')}</Text>
        </View>
        <Text style={styles.pickerSectionLabel}>{t('stickers.hashtag.sectionLabel')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.hashtag.inputPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={tag}
          onChangeText={setTag}
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={t('stickers.hashtag.inputA11y')}
          accessibilityHint={t('stickers.hashtag.inputHint')}
        />
        <AnimatedPressable onPress={handleAdd} style={[styles.saveBtn, !canSave && styles.saveBtnDisabled]} disabled={!canSave} accessibilityLabel={isEditing ? t('stickers.hashtag.saveA11yEdit') : t('stickers.hashtag.saveA11yAdd')}
        accessibilityHint={t('stickers.hashtag.saveHint')} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.hashtag.update') : t('stickers.hashtag.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
