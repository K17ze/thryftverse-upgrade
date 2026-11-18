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
  ScrollView,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Emoji Slider Picker ───────────────────────────────────────────
// Instagram 2026 parity: emoji slider for intensity measurement.

type EmojiSliderPayload = Extract<CreatorLayer, { type: 'emojiSlider' }>['payload'];

const SLIDER_EMOJIS = ['😍', '🔥', '💯', '😂', '🤔', '👍', '❤️', '✨', '🎨', '🛍️'];

export const EmojiSliderPicker = React.memo(function EmojiSliderPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'emojiSlider';
  const existing = editingLayer?.type === 'emojiSlider' ? editingLayer.payload : null;

  const SLIDER_COLORS = ['#C9A46A', '#9b0202', '#215634', '#06489A', '#6B3245', '#E06666'];

  const [question, setQuestion] = useState(existing?.question ?? '');
  const [emoji, setEmoji] = useState(existing?.emoji ?? '😍');
  const [endLabel, setEndLabel] = useState(existing?.endLabel ?? '');
  const [sliderColor, setSliderColor] = useState(existing?.sliderColor ?? SLIDER_COLORS[0]);

  const handleAdd = useCallback(() => {
    if (!question.trim()) return;
    haptic.medium();
    const payload: EmojiSliderPayload = {
      question: question.trim(),
      emoji,
      endLabel: endLabel.trim(),
      sliderColor };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('emojiSlider'), 10),
        type: 'emojiSlider',
        width: 0.6,
        height: 0.1,
        payload });
    }
    onClose();
  }, [question, emoji, endLabel, sliderColor, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.emojiSlider.editTitle') : t('stickers.emojiSlider.sheetTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={styles.sliderPreviewWrap}>
          <Text style={styles.sliderPreviewQuestion}>
            {question.trim() || t('stickers.emojiSlider.previewFallback')}
          </Text>
          <View style={styles.sliderPreviewRow}>
            <Text style={styles.sliderPreviewEmoji}>{emoji}</Text>
            <View style={styles.sliderPreviewTrack}>
              <View style={[styles.sliderPreviewFill, { width: '60%', backgroundColor: sliderColor }]} />
              <View style={[styles.sliderPreviewHandle, { left: '60%', backgroundColor: sliderColor }]} />
            </View>
          </View>
          {endLabel.trim() ? (
            <Text style={styles.sliderPreviewEndLabel}>{endLabel.trim()}</Text>
          ) : null}
        </View>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.emojiSlider.questionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={question}
          onChangeText={setQuestion}
          maxLength={80}
          autoFocus
          accessibilityLabel={t('stickers.emojiSlider.questionA11y')}
          accessibilityHint={t('stickers.emojiSlider.questionHint')}
        />
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.emojiSlider.endLabelPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={endLabel}
          onChangeText={setEndLabel}
          maxLength={20}
          accessibilityLabel={t('stickers.emojiSlider.endLabelA11y')}
          accessibilityHint={t('stickers.emojiSlider.endLabelHint')}
        />
        <Text style={styles.pickerSectionLabel}>{t('stickers.emojiSlider.emojiSection')}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.styleScroll}>
          {SLIDER_EMOJIS.map((e) => (
            <AnimatedPressable
              key={e}
              onPress={() => { haptic.selection(); setEmoji(e); }}
              style={[styles.styleOption, emoji === e && styles.styleOptionActive]}
              accessibilityLabel={t('stickers.emojiSlider.emojiA11y', { emoji: e })}
              accessibilityHint={t('stickers.emojiSlider.emojiHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: emoji === e }}
              hitSlop={HitSlop.around(Control.chrome)}
            >
              <Text style={{ fontSize: TypographyV2.screenTitle.size }}>{e}</Text>
            </AnimatedPressable>
          ))}
        </ScrollView>
        <Text style={styles.pickerSectionLabel}>{t('stickers.emojiSlider.colorSection')}</Text>
        <View style={styles.colorRow}>
          {SLIDER_COLORS.map((c) => (
            <AnimatedPressable
              key={c}
              onPress={() => { haptic.selection(); setSliderColor(c); }}
              style={[styles.colorOption, { backgroundColor: c }, sliderColor === c && styles.colorOptionActive]}
              accessibilityLabel={t('stickers.emojiSlider.colorA11y', { color: c })}
              accessibilityHint={t('stickers.emojiSlider.colorHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: sliderColor === c }}
              hitSlop={HitSlop.around(Control.hit)}
            />
          ))}
        </View>
        <AnimatedPressable
          onPress={handleAdd}
          disabled={!question.trim()}
          style={[styles.saveBtn, !question.trim() && styles.saveBtnDisabled]}
          accessibilityLabel={isEditing ? t('stickers.emojiSlider.saveA11yEdit') : t('stickers.emojiSlider.saveA11yAdd')}
          accessibilityHint={t('stickers.emojiSlider.saveHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !question.trim() }}
        >
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.emojiSlider.update') : t('stickers.emojiSlider.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
