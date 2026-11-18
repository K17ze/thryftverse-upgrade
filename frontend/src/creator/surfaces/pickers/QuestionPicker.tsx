import {
  Control,
  HitSlop } from '../../../theme/designTokens';
import React,
  {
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
import { withAlpha } from '../../../utils/color';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Question Picker ───────────────────────────────────────────────
// Instagram 2026 parity: open-ended question box sticker.

type QuestionPayload = Extract<CreatorLayer, { type: 'question' }>['payload'];

export const QuestionPicker = React.memo(function QuestionPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'question';
  const existing = editingLayer?.type === 'question' ? editingLayer.payload : null;

  const QUESTION_BG_COLORS = ['#9b0202', '#215634', '#06489A', '#6B3245', '#1a1a1a', '#C9A46A'];

  const [prompt, setPrompt] = useState(existing?.prompt ?? '');
  const [placeholder, setPlaceholder] = useState(existing?.placeholder ?? '');
  const [bgColor, setBgColor] = useState(existing?.backgroundColor ?? QUESTION_BG_COLORS[0]);
  // The prompt, the placeholder and this sheet's preview all sit on the ground a
  // person picks. One measured ink serves the preview and the payload, so the
  // sheet cannot show one thing and the document another. `#C9A46A` is in the
  // row and white on it is 2.33:1.
  const ink = stickerInkFor(bgColor, colors);

  const handleAdd = useCallback(() => {
    if (!prompt.trim()) return;
    haptic.medium();
    const payload: QuestionPayload = {
      prompt: prompt.trim(),
      placeholder: placeholder.trim() || t('stickers.question.defaultPlaceholder'),
      backgroundColor: bgColor,
      textColor: ink };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('question'), 10),
        type: 'question',
        width: 0.6,
        height: 0.12,
        payload });
    }
    onClose();
  }, [prompt, placeholder, bgColor, ink, isEditing, editingLayer, onAddLayer, onClose, haptic, t]);

  return (
    <PickerShell title={isEditing ? t('stickers.question.editTitle') : t('stickers.question.sheetTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={[styles.questionPreviewWrap, { backgroundColor: bgColor }]}>
          <View style={styles.questionPreviewIconRow}>
            <AppIcon name="chatbubble-ellipses" size="sm" color={ink} decorative />
          </View>
          <Text style={[styles.questionPreviewPrompt, { color: ink }]}>
            {prompt.trim() || t('stickers.question.previewFallback')}
          </Text>
          <View style={styles.questionPreviewInputRow}>
            <Text style={[styles.questionPreviewPlaceholder, { color: withAlpha(ink, 0.72) }]}>
              {placeholder.trim() || t('stickers.question.defaultPlaceholder')}
            </Text>
            <View style={styles.questionPreviewSendDot} />
          </View>
        </View>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.question.promptPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={prompt}
          onChangeText={setPrompt}
          maxLength={100}
          autoFocus
          accessibilityLabel={t('stickers.question.promptA11y')}
          accessibilityHint={t('stickers.question.promptHint')}
        />
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.question.placeholderPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={placeholder}
          onChangeText={setPlaceholder}
          maxLength={80}
          accessibilityLabel={t('stickers.question.placeholderA11y')}
          accessibilityHint={t('stickers.question.placeholderHint')}
        />
        <Text style={styles.pickerSectionLabel}>{t('stickers.question.bgSection')}</Text>
        <View style={styles.colorRow}>
          {QUESTION_BG_COLORS.map((c) => (
            <AnimatedPressable
              key={c}
              onPress={() => { haptic.selection(); setBgColor(c); }}
              style={[styles.colorOption, { backgroundColor: c }, bgColor === c && styles.colorOptionActive]}
              accessibilityLabel={t('stickers.question.bgA11y', { color: c })}
              accessibilityHint={t('stickers.question.bgHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: bgColor === c }}
              hitSlop={HitSlop.around(Control.hit)}
            />
          ))}
        </View>
        <AnimatedPressable
          onPress={handleAdd}
          disabled={!prompt.trim()}
          style={[styles.saveBtn, !prompt.trim() && styles.saveBtnDisabled]}
          accessibilityLabel={isEditing ? t('stickers.question.saveA11yEdit') : t('stickers.question.saveA11yAdd')}
          accessibilityHint={t('stickers.question.saveHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !prompt.trim() }}
        >
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.question.update') : t('stickers.question.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
