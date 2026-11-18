import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import { HitSlop, Control } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { IconSize } from '../../../theme/iconTokens';

// ── Quiz Picker ───────────────────────────────────────────────────
// Instagram 2026 parity: multiple-choice quiz with correct answer.

type QuizPayload = Extract<CreatorLayer, { type: 'quiz' }>['payload'];

const QUIZ_EMOJIS = ['🎯', '🔥', '💡', '❓', '✅', '⭐', '🎨', '👍'];

export const QuizPicker = React.memo(function QuizPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'quiz';
  const existing = editingLayer?.type === 'quiz' ? editingLayer.payload : null;

  const [question, setQuestion] = useState(existing?.question ?? '');
  const [options, setOptions] = useState<string[]>(existing?.options?.map((o) => o.label) ?? ['', '']);
  const [correctIdx, setCorrectIdx] = useState<number>(() => {
    if (existing?.correctOptionId && existing?.options) {
      return existing.options.findIndex((o) => o.id === existing.correctOptionId);
    }
    return 0;
  });
  const [emoji, setEmoji] = useState(existing?.emoji ?? '🎯');
  const [timerMs, setTimerMs] = useState<number | null>(existing?.timerMs ?? null);

  const QUIZ_TIMER_OPTIONS = [
    { labelKey: 'stickers.quiz.timerNone', value: null as number | null },
    { labelKey: 'stickers.quiz.timer15s', value: 15000 },
    { labelKey: 'stickers.quiz.timer30s', value: 30000 },
    { labelKey: 'stickers.quiz.timer1m', value: 60000 },
    { labelKey: 'stickers.quiz.timer5m', value: 300000 },
  ];

  const handleAdd = useCallback(() => {
    if (!question.trim() || options.filter(o => o.trim()).length < 2) return;
    haptic.light();
    const cleanOptions = options.filter(o => o.trim()).slice(0, 4);
    const optionObjs = cleanOptions.map((label, i) => ({ id: `opt_${i}_${Date.now()}`, label: label.trim() }));
    const payload: QuizPayload = {
      question: question.trim(),
      options: optionObjs,
      correctOptionId: optionObjs[correctIdx]?.id ?? optionObjs[0].id,
      emoji,
      ...(timerMs ? { timerMs } : {}) };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('quiz'), 10),
        type: 'quiz',
        width: 0.7,
        height: 0.25,
        payload });
    }
    onClose();
  }, [question, options, correctIdx, emoji, timerMs, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.quiz.editTitle') : t('stickers.quiz.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        {/* Live preview — mini quiz sticker */}
        <View style={styles.quizPreviewWrap}>
          <View style={styles.quizPreviewHeader}>
            <Text style={styles.quizPreviewEmoji}>{emoji}</Text>
            <Text style={styles.quizPreviewQuestion} numberOfLines={2}>
              {question.trim() || t('stickers.quiz.previewFallback')}
            </Text>
          </View>
          {options.filter(o => o.trim()).slice(0, 4).map((opt, i) => (
            <View key={i} style={[styles.quizPreviewOption, correctIdx === i && styles.quizPreviewOptionCorrect]}>
              <Text style={styles.quizPreviewOptionText} numberOfLines={1}>{opt.trim()}</Text>
              {correctIdx === i && (
                <AppIcon name="checkmark-circle" size="sm" color="successText" decorative />
              )}
            </View>
          ))}
          {options.filter(o => o.trim()).length === 0 && (
            <View style={styles.quizPreviewOption}>
              <Text style={[styles.quizPreviewOptionText, { opacity: 0.5 }]}>{t('stickers.quiz.previewEmptyOptions')}</Text>
            </View>
          )}
        </View>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.quiz.questionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={question}
          onChangeText={setQuestion}
          maxLength={100}
          autoFocus
          accessibilityLabel={t('stickers.quiz.questionA11y')}
          accessibilityHint={t('stickers.quiz.questionHint')}
        />
        <Text style={styles.pickerSectionLabel}>{t('stickers.quiz.optionsSection')}</Text>
        {options.map((opt, i) => (
          <View key={i} style={styles.quizOptionRow}>
            <AnimatedPressable
              onPress={() => { haptic.selection(); setCorrectIdx(i); }}
              style={[styles.quizCorrectDot, correctIdx === i && { backgroundColor: colors.success }]}
              accessibilityLabel={t('stickers.quiz.markCorrectA11y', { index: i + 1 })}
              accessibilityHint={t('stickers.quiz.markCorrectHint')}
              accessibilityRole="button"
              // quizCorrectDot draws a 28pt box; derive the remainder up to 48.
              hitSlop={HitSlop.around(IconSize.xl)}
            >
              {correctIdx === i && <AppIcon concept="check" size="sm" color="scrimTextPrimary" decorative />}
            </AnimatedPressable>
            <TextInput
              style={[styles.textInput, { flex: 1, minHeight: Control.hit }]}
              placeholder={t('stickers.quiz.optionPlaceholder', { index: i + 1 })}
              placeholderTextColor={colors.textMuted}
              value={opt}
              onChangeText={(v) => setOptions(prev => prev.map((o, idx) => idx === i ? v : o))}
              maxLength={50}
              accessibilityLabel={t('stickers.quiz.optionA11y', { index: i + 1 })}
              accessibilityHint={t('stickers.quiz.optionHint')}
            />
            {options.length > 2 && (
              <AnimatedPressable
                onPress={() => {
                  haptic.warning();
                  setOptions(prev => prev.filter((_, idx) => idx !== i));
                  if (correctIdx >= i && correctIdx > 0) setCorrectIdx(correctIdx - 1);
                }}
                style={styles.quizRemoveBtn}
                accessibilityLabel={t('stickers.quiz.removeA11y', { index: i + 1 })}
                accessibilityHint={t('stickers.quiz.removeHint')}
                accessibilityRole="button"
                hitSlop={HitSlop.around(Control.chrome)}
              >
                <AppIcon name="close-circle" size="standard" color="dangerText" decorative />
              </AnimatedPressable>
            )}
          </View>
        ))}
        {options.length < 4 && (
          <AnimatedPressable
            onPress={() => { haptic.selection(); setOptions(prev => [...prev, '']); }}
            style={styles.quizAddOptionBtn}
            accessibilityLabel={t('stickers.quiz.addOptionA11y')}
            accessibilityHint={t('stickers.quiz.addOptionHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.chrome)}
          >
            <AppIcon name="add-circle-outline" size="standard" color="brand" decorative />
            <Text style={styles.quizAddOptionText}>{t('stickers.quiz.addOptionLabel')}</Text>
          </AnimatedPressable>
        )}
        <Text style={styles.pickerSectionLabel}>{t('stickers.quiz.emojiSection')}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.styleScroll}>
          {QUIZ_EMOJIS.map((e) => (
            <AnimatedPressable
              key={e}
              onPress={() => { haptic.selection(); setEmoji(e); }}
              style={[styles.styleOption, emoji === e && styles.styleOptionActive]}
              accessibilityLabel={t('stickers.quiz.emojiA11y', { emoji: e })}
              accessibilityHint={t('stickers.quiz.emojiHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: emoji === e }}
              hitSlop={HitSlop.around(Control.chrome)}
            >
              <Text style={{ fontSize: TypographyV2.screenTitle.size }}>{e}</Text>
            </AnimatedPressable>
          ))}
        </ScrollView>
        {/* Timer selection */}
        <Text style={styles.pickerSectionLabel}>{t('stickers.quiz.timerSection')}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.styleScroll}>
          {QUIZ_TIMER_OPTIONS.map((timer) => {
            const isActive = timerMs === timer.value;
            const timerLabel = t(timer.labelKey);
            return (
              <AnimatedPressable
                key={timer.labelKey}
                onPress={() => { haptic.selection(); setTimerMs(timer.value); }}
                style={[
                  styles.timerChip,
                  isActive && { backgroundColor: colors.brand, borderColor: colors.brand },
                ]}
                accessibilityLabel={t('stickers.quiz.timerA11y', { label: timerLabel })}
                accessibilityHint={t('stickers.quiz.timerHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                hitSlop={HitSlop.around(Control.hit)}
              >
                <Text style={[styles.timerChipText, isActive && { color: colors.textInverse }]}>
                  {timerLabel}
                </Text>
              </AnimatedPressable>
            );
          })}
        </ScrollView>
        <AnimatedPressable
          onPress={handleAdd}
          disabled={!question.trim() || options.filter(o => o.trim()).length < 2}
          style={styles.saveBtn}
          accessibilityLabel={isEditing ? t('stickers.quiz.saveA11yEdit') : t('stickers.quiz.saveA11yAdd')}
          accessibilityHint={t('stickers.quiz.saveHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !question.trim() || options.filter(o => o.trim()).length < 2 }}
        >
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.quiz.update') : t('stickers.quiz.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
