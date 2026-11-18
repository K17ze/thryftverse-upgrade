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
  useWindowDimensions,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { formatTimeChip } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Time Picker ───────────────────────────────────────────────────

type TimePayload = Extract<CreatorLayer, { type: 'time' }>['payload'];

export const TimePicker = React.memo(function TimePicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'time';
  const existingPayload = editingLayer?.type === 'time' ? editingLayer.payload : null;

  const [format, setFormat] = useState<'time' | 'date' | 'datetime'>(existingPayload?.format ?? 'time');
  const now = new Date();
  const previewStr = formatTimeChip(now, format);

  const handleAdd = useCallback(() => {
    const stamp = new Date();
    const payload: TimePayload = {
      displayTime: stamp.toISOString(),
      format,
      // The clock string is stored with the sticker: the pill that previews
      // below is the pill the published frame draws, whatever locale each
      // renderer happens to run in.
      label: formatTimeChip(stamp, format),
      // The time pill carries no ground of its own, so the component paints it
      // with the theme surface - and a fixed `#ffffff` on that surface is
      // 1.09:1 in the light theme. The ink comes from the surface it will sit on.
      textColor: stickerInkFor(undefined, colors) };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('time'), 10),
        type: 'time',
        width: 0.3,
        height: 0.06,
        payload });
    }
    haptic.medium();
    onClose();
  }, [format, colors, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.time.editTitle') : t('stickers.time.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        <View style={styles.stickerPreviewPill}>
          <AppIcon name="time-outline" size="sm" color="textInverse" decorative />
          <Text style={styles.stickerPreviewPillText}>{previewStr}</Text>
        </View>
        <Text style={styles.pickerSectionLabel}>{t('stickers.time.sectionLabel')}</Text>
        <View style={styles.alignmentRow}>
          {([
            { key: 'time' as const, labelKey: 'stickers.time.formatTime', icon: 'time-outline' as const },
            { key: 'date' as const, labelKey: 'stickers.time.formatDate', icon: 'calendar-outline' as const },
            { key: 'datetime' as const, labelKey: 'stickers.time.formatBoth', icon: 'calendar-number-outline' as const },
          ] as const).map((f) => {
            const formatLabel = t(f.labelKey);
            return (
            <AnimatedPressable
              key={f.key}
              onPress={() => { haptic.selection(); setFormat(f.key); }}
              style={[styles.alignmentOption, format === f.key && styles.alignmentOptionActive]}
              accessibilityLabel={t('stickers.time.formatA11y', { name: formatLabel })}
              accessibilityHint={t('stickers.time.formatHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: format === f.key }}
              hitSlop={HitSlop.around(Control.hit)}
            >
              <AppIcon name={f.icon} size="standard" color={format === f.key ? 'brand' : 'textSecondary'} decorative />
            </AnimatedPressable>
            );
          })}
        </View>
        <AnimatedPressable onPress={handleAdd} style={styles.saveBtn} accessibilityLabel={isEditing ? t('stickers.time.saveA11yEdit') : t('stickers.time.saveA11yAdd')}
        accessibilityHint={t('stickers.time.saveHint')} accessibilityRole="button">
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.time.update') : t('stickers.time.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
