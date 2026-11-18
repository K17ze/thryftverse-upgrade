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
import {
  Space, Control, HitSlop } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Countdown Picker ──────────────────────────────────────────────
// Instagram 2026 parity: countdown to a date/time sticker.

type CountdownPayload = Extract<CreatorLayer, { type: 'countdown' }>['payload'];

export const CountdownPicker = React.memo(function CountdownPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'countdown';
  const existing = editingLayer?.type === 'countdown' ? editingLayer.payload : null;

  const COUNTDOWN_COLORS = ['#C9A46A', '#9b0202', '#215634', '#06489A', '#6B3245', '#1a1a1a'];

  const [label, setLabel] = useState(existing?.label ?? '');
  const [endDate, setEndDate] = useState(() => {
    if (existing?.endDateTime) return new Date(existing.endDateTime);
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(18, 0, 0, 0);
    return d;
  });
  const [color, setColor] = useState(existing?.color ?? COUNTDOWN_COLORS[0]);
  // One value decides both: the ink this sheet paints and the ink the payload
  // carries are the same, so what a person sees is what the document, the draft
  // export and the published render will paint. `#C9A46A` is the first swatch
  // and white on it is 2.33:1.
  const ink = stickerInkFor(color, colors);

  const handleAdd = useCallback(() => {
    if (!label.trim()) return;
    haptic.medium();
    const payload: CountdownPayload = {
      label: label.trim(),
      endDateTime: endDate.toISOString(),
      color,
      textColor: ink };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('countdown'), 10),
        type: 'countdown',
        width: 0.5,
        height: 0.12,
        payload });
    }
    onClose();
  }, [label, endDate, color, ink, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  const formatDate = (d: Date) => {
    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    return d.toLocaleDateString('en-US', opts);
  };

  return (
    <PickerShell title={isEditing ? t('stickers.countdown.editTitle') : t('stickers.countdown.sheetTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={[styles.textPreview, { backgroundColor: color }]}>
          <Text style={{ color: ink, fontFamily: TypographyV2.bodyStrong.fontFamily, fontSize: TypographyV2.bodyStrong.size }}>
            {label.trim() || t('stickers.countdown.previewFallback')}
          </Text>
          <Text style={{ color: ink, fontFamily: TypographyV2.screenTitle.fontFamily, fontSize: TypographyV2.screenTitle.size, marginTop: Space.xs }}>
            {formatDate(endDate)}
          </Text>
        </View>
        <TextInput
          style={styles.textInput}
          placeholder={t('stickers.countdown.inputPlaceholder')}
          placeholderTextColor={colors.textMuted}
          value={label}
          onChangeText={setLabel}
          maxLength={40}
          autoFocus
          accessibilityLabel={t('stickers.countdown.inputA11y')}
          accessibilityHint={t('stickers.countdown.inputHint')}
        />
        <Text style={styles.pickerSectionLabel}>{t('stickers.countdown.sectionLabel')}</Text>
        <AnimatedPressable
          onPress={() => {
            haptic.selection();
            // Simple date adjustment: cycle through next 7 days at 6pm
            const d = new Date(endDate);
            d.setDate(d.getDate() + 1);
            if (d.getDate() === 1) d.setDate(endDate.getDate() - 6);
            setEndDate(d);
          }}
          style={styles.countdownDateBtn}
          accessibilityLabel={t('stickers.countdown.dateA11y')}
          accessibilityHint={t('stickers.countdown.dateHint')}
          accessibilityRole="button"
        >
          <AppIcon name="calendar-outline" size="standard" color="brand" decorative />
          <Text style={styles.countdownDateText}>{formatDate(endDate)}</Text>
          <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
        </AnimatedPressable>
        <Text style={styles.pickerSectionLabel}>{t('stickers.countdown.colorSection')}</Text>
        <View style={styles.colorRow}>
          {COUNTDOWN_COLORS.map((c) => (
            <AnimatedPressable
              key={c}
              onPress={() => { haptic.selection(); setColor(c); }}
              style={[styles.colorOption, { backgroundColor: c }, color === c && styles.colorOptionActive]}
              accessibilityLabel={t('stickers.countdown.colorA11y', { color: c })}
              accessibilityHint={t('stickers.countdown.colorHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: color === c }}
              hitSlop={HitSlop.around(Control.hit)}
            />
          ))}
        </View>
        <AnimatedPressable
          onPress={handleAdd}
          disabled={!label.trim()}
          style={[styles.saveBtn, !label.trim() && styles.saveBtnDisabled]}
          accessibilityLabel={isEditing ? t('stickers.countdown.saveA11yEdit') : t('stickers.countdown.saveA11yAdd')}
          accessibilityHint={t('stickers.countdown.saveHint')}
          accessibilityRole="button"
          accessibilityState={{ disabled: !label.trim() }}
        >
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.countdown.update') : t('stickers.countdown.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
