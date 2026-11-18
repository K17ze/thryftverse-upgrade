import { Control, HitSlop } from '../../../theme/designTokens';
import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles } from './pickerShared';
import { stickerInkFor } from './stickerInk';
import { withAlpha } from '../../../utils/color';

// ── Weather Picker ────────────────────────────────────────────────

type WeatherPayload = Extract<CreatorLayer, { type: 'weather' }>['payload'];

export const WeatherPicker = React.memo(function WeatherPicker({ onClose, onAddLayer, editingLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void; editingLayer?: CreatorLayer | null }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const isEditing = editingLayer?.type === 'weather';
  const existingPayload = editingLayer?.type === 'weather' ? editingLayer.payload : null;

  const [temperature, setTemperature] = useState(existingPayload?.temperature ?? 22);
  const [condition, setCondition] = useState(existingPayload?.condition ?? 'Sunny');
  const [emoji, setEmoji] = useState(existingPayload?.emoji ?? '☀️');
  const [locationName, setLocationName] = useState(existingPayload?.locationName ?? '');

  const WEATHER_OPTIONS = [
    { condition: 'Sunny', emoji: '☀️' },
    { condition: 'Partly Cloudy', emoji: '⛅' },
    { condition: 'Cloudy', emoji: '☁️' },
    { condition: 'Rainy', emoji: '🌧️' },
    { condition: 'Stormy', emoji: '⛈️' },
    { condition: 'Snowy', emoji: '❄️' },
    { condition: 'Foggy', emoji: '🌫️' },
    { condition: 'Windy', emoji: '💨' },
  ];

  const handleAdd = useCallback(() => {
    const payload: WeatherPayload = {
      temperature,
      condition,
      emoji,
      locationName: locationName.trim(),
      // The weather chip carries no ground of its own; the component paints it
      // with the theme surface, so the ink has to be the theme's ink.
      textColor: stickerInkFor(undefined, colors) };
    if (isEditing && editingLayer) {
      onAddLayer({ ...editingLayer, payload: { ...editingLayer.payload, ...payload } } as CreatorLayer);
    } else {
      onAddLayer({
        ...baseLayer(createStableId('weather'), 10),
        type: 'weather',
        width: 0.35,
        height: 0.08,
        payload });
    }
    haptic.medium();
    onClose();
  }, [temperature, condition, emoji, locationName, colors, isEditing, editingLayer, onAddLayer, onClose, haptic]);

  return (
    <PickerShell title={isEditing ? t('stickers.weather.editTitle') : t('stickers.weather.addTitle')} onClose={onClose} compact>
      <View style={styles.textPickerBody}>
        {/* Premium weather preview pill */}
        <View style={styles.weatherPreviewPill}>
          <Text style={styles.weatherPreviewEmoji}>{emoji}</Text>
          <View style={styles.weatherPreviewInfo}>
            <Text style={styles.weatherPreviewTemp}>{temperature}°</Text>
            <Text style={styles.weatherPreviewCondition}>{condition}</Text>
          </View>
          {locationName.trim().length > 0 && (
            <View style={styles.weatherPreviewLocation}>
              <AppIcon name="location-outline" size="micro" color={withAlpha(colors.textInverse, 0.72)} decorative />
              <Text style={styles.weatherPreviewLocationText} numberOfLines={1}>{locationName.trim()}</Text>
            </View>
          )}
        </View>
        <Text style={styles.pickerSectionLabel}>{t('stickers.weather.conditionSection')}</Text>
        <View style={styles.weatherGrid}>
          {WEATHER_OPTIONS.map((w) => {
            const isActive = condition === w.condition;
            return (
              <AnimatedPressable
                key={w.condition}
                onPress={() => { haptic.selection(); setCondition(w.condition); setEmoji(w.emoji); }}
                style={[
                  styles.weatherCell,
                  isActive && styles.weatherCellActive,
                ]}
                accessibilityLabel={t('stickers.weather.conditionA11y', { condition: w.condition })}
                accessibilityHint={t('stickers.weather.conditionHint')}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                hitSlop={HitSlop.around(Control.hit)}
              >
                <Text style={[styles.weatherCellEmoji, isActive && { color: colors.textInverse }]}>{w.emoji}</Text>
                <Text style={[styles.weatherCellLabel, isActive && { color: colors.textInverse }]} numberOfLines={1}>{w.condition}</Text>
              </AnimatedPressable>
            );
          })}
        </View>
        <Text style={styles.inputCardLabel}>{t('stickers.weather.tempLabel')}</Text>
        <View style={styles.inputCard}>
          <TextInput
            style={styles.inputCardText}
            placeholder="22"
            placeholderTextColor={colors.textMuted}
            value={String(temperature)}
            onChangeText={(v) => { const n = parseInt(v, 10); if (!isNaN(n)) setTemperature(n); }}
            keyboardType="numeric"
            accessibilityLabel={t('stickers.weather.tempA11y')}
            accessibilityHint={t('stickers.weather.tempHint')}
          />
          <Text style={styles.inputCardSuffix}>°C</Text>
        </View>
        <Text style={styles.inputCardLabel}>{t('stickers.weather.locationLabel')}</Text>
        <View style={styles.inputCard}>
          <AppIcon name="location-outline" size="sm" color="textMuted" decorative />
          <TextInput
            style={styles.inputCardText}
            placeholder={t('stickers.weather.locationPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={locationName}
            onChangeText={setLocationName}
            maxLength={80}
            accessibilityLabel={t('stickers.weather.locationA11y')}
            accessibilityHint={t('stickers.weather.locationHint')}
          />
        </View>
        <AnimatedPressable onPress={handleAdd} style={styles.saveBtn} accessibilityLabel={isEditing ? t('stickers.weather.saveA11yEdit') : t('stickers.weather.saveA11yAdd')}
        accessibilityHint={t('stickers.weather.saveHint')} accessibilityRole="button">
          <Text style={styles.saveBtnText}>{isEditing ? t('stickers.weather.update') : t('stickers.weather.addTitle')}</Text>
        </AnimatedPressable>
      </View>
    </PickerShell>
  );
});
