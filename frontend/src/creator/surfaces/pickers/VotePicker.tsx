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
import { Typography, Space, Control, HitSlop } from '../../../theme/designTokens';
import { AppIcon } from '../../../components/common/AppIcon';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import { withAlpha } from '../../../utils/color';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';

// ── Vote Picker ────────────────────────────────────────────────────

export const VotePicker = React.memo(function VotePicker({ onClose, onAddLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [timerMs, setTimerMs] = useState<number | null>(null);

  const TIMER_OPTIONS = [
    { labelKey: 'stickers.vote.timerNone', value: null as number | null },
    { labelKey: 'stickers.vote.timer1h', value: 3600000 },
    { labelKey: 'stickers.vote.timer6h', value: 21600000 },
    { labelKey: 'stickers.vote.timer24h', value: 86400000 },
    { labelKey: 'stickers.vote.timer3d', value: 259200000 },
  ];

  const canSave = question.trim().length > 0 && options.filter(o => o.trim().length > 0).length >= 2;

  const updateOption = (index: number, value: string) => {
    setOptions(prev => prev.map((o, i) => i === index ? value : o));
  };

  const addOption = () => {
    if (options.length < 4) {
      setOptions(prev => [...prev, '']);
      haptic.selection();
    }
  };

  const removeOption = (index: number) => {
    if (options.length > 2) {
      setOptions(prev => prev.filter((_, i) => i !== index));
      haptic.warning();
    }
  };

  const handleAdd = useCallback(() => {
    if (!canSave) return;
    haptic.medium();
    const validOptions = options
      .map(o => o.trim())
      .filter(o => o.length > 0)
      .map(label => ({ id: createStableId('opt'), label }));
    onAddLayer({
      ...baseLayer(createStableId('vote'), 10),
      type: 'vote',
      width: 0.5,
      height: 0.2,
      payload: {
        question: question.trim(),
        options: validOptions,
        ...(timerMs ? { timerMs } : {}) } });
    onClose();
  }, [question, options, timerMs, canSave, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={t('stickers.vote.sheetTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        {/* Live preview — mini vote sticker */}
        <View style={styles.votePreviewWrap}>
          <Text style={styles.votePreviewQuestion} numberOfLines={2}>
            {question.trim() || t('stickers.vote.previewFallback')}
          </Text>
          <View style={[styles.votePreviewOptions, { flexWrap: 'wrap' }]}>
            {options.filter(o => o.trim().length > 0).length > 0 ? (
              options.map((opt, i) => (
                opt.trim() ? (
                  <View key={i} style={[styles.votePreviewOption, { backgroundColor: withAlpha(colors.brand, 0.13), borderColor: withAlpha(colors.brand, 0.33) }]}>
                    <Text style={styles.votePreviewOptionText} numberOfLines={1}>{opt.trim()}</Text>
                  </View>
                ) : null
              ))
            ) : (
              <>
                <View style={[styles.votePreviewOption, { backgroundColor: withAlpha(colors.brand, 0.13), borderColor: withAlpha(colors.brand, 0.33) }]}>
                  <Text style={styles.votePreviewOptionText} numberOfLines={1}>{t('stickers.vote.optionName', { index: 1 })}</Text>
                </View>
                <View style={[styles.votePreviewOption, { backgroundColor: withAlpha(colors.brand, 0.13), borderColor: withAlpha(colors.brand, 0.33) }]}>
                  <Text style={styles.votePreviewOptionText} numberOfLines={1}>{t('stickers.vote.optionName', { index: 2 })}</Text>
                </View>
              </>
            )}
          </View>
          {timerMs && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: Space.xs, marginTop: Space.sm, alignSelf: 'center' }}>
              <AppIcon name="timer-outline" size="micro" color="textSecondary" decorative />
              <Text style={{ fontFamily: Typography.family.medium, fontSize: TypographyV2.meta.size, color: colors.textSecondary }}>
                {timerMs >= 86400000 ? `${Math.floor(timerMs / 86400000)}d` : timerMs >= 3600000 ? `${Math.floor(timerMs / 3600000)}h` : `${Math.floor(timerMs / 60000)}m`}
              </Text>
            </View>
          )}
        </View>
        <Text style={styles.sectionLabel}>{t('stickers.vote.questionSection')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.vote.questionPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={question}
          onChangeText={setQuestion}
          maxLength={100}
          autoFocus
          accessibilityLabel={t('stickers.vote.questionA11y')}
          accessibilityHint={t('stickers.vote.questionHint')}
        />
        {options.map((opt, i) => (
          <View key={i}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={styles.sectionLabel}>{t('stickers.vote.optionSection', { index: i + 1 })}</Text>
              {options.length > 2 && (
                <AnimatedPressable onPress={() => removeOption(i)} hitSlop={HitSlop.around(Control.iconCompact)} accessibilityLabel={t('stickers.vote.removeA11y', { index: i + 1 })}
                accessibilityHint={t('stickers.vote.removeHint')} accessibilityRole="button"
>
                  <AppIcon name="close-circle" size="standard" color="dangerText" decorative />
                </AnimatedPressable>
              )}
            </View>
            <TextInput
              style={styles.textInput}
              placeholder={t('stickers.vote.optionName', { index: i + 1 })}
              placeholderTextColor={colors.textMuted}
              value={opt}
              onChangeText={(v) => updateOption(i, v)}
              maxLength={50}
              accessibilityLabel={t('stickers.vote.optionA11y', { index: i + 1 })}
              accessibilityHint={t('stickers.vote.optionHint')}
            />
          </View>
        ))}
        {options.length < 4 && (
          <AnimatedPressable
            onPress={addOption}
            style={styles.addOptionBtn}
            accessibilityLabel={t('stickers.vote.addOptionA11y')}
            accessibilityHint={t('stickers.vote.addOptionHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(Control.hit)}
          >
            <AppIcon name="add-circle-outline" size="standard" color="brand" decorative />
            <Text style={styles.addOptionBtnText}>{t('stickers.vote.addOptionLabel', { count: options.length, max: 4 })}</Text>
          </AnimatedPressable>
        )}
        {/* Timer selection */}
        <Text style={styles.sectionLabel}>{t('stickers.vote.timerSection')}</Text>
        <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={styles.styleScroll}>
          {TIMER_OPTIONS.map((timer) => {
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
                accessibilityLabel={t('stickers.vote.timerA11y', { label: timerLabel })}
                accessibilityHint={t('stickers.vote.timerHint')}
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
        <AnimatedPressable onPress={handleAdd} style={styles.saveBtn} disabled={!canSave} accessibilityLabel={t('stickers.vote.saveA11yAdd')}
        accessibilityHint={t('stickers.vote.saveHint')} accessibilityRole="button" accessibilityState={{ disabled: !canSave }}>
          <Text style={styles.saveBtnText}>{t('stickers.vote.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
