import React, {
  useState,
  useCallback } from 'react';
import {
  View,
  Text,
  useWindowDimensions } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { AppIcon } from '../../../components/common/AppIcon';
import {
  Radius, Control, HitSlop } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { createStableId } from '../../../utils/createStableId';
import { useHaptic } from '../../../hooks/useHaptic';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { PickerShell, baseLayer, createStyles, SHAPE_COLORS } from './pickerShared';

// ── Shape Picker ───────────────────────────────────────────────────

const SHAPES: Array<{ shape: 'circle' | 'square' | 'line' | 'arrow' | 'star' | 'heart'; icon: string; labelKey: string }> = [
  { shape: 'circle', icon: 'ellipse-outline', labelKey: 'stickers.shape.shapeCircle' },
  { shape: 'square', icon: 'square-outline', labelKey: 'stickers.shape.shapeSquare' },
  { shape: 'line', icon: 'remove', labelKey: 'stickers.shape.shapeLine' },
  { shape: 'arrow', icon: 'arrow-up', labelKey: 'stickers.shape.shapeArrow' },
  { shape: 'star', icon: 'star', labelKey: 'stickers.shape.shapeStar' },
  { shape: 'heart', icon: 'heart', labelKey: 'stickers.shape.shapeHeart' },
];


export const ShapePicker = React.memo(function ShapePicker({ onClose, onAddLayer }: { onClose: () => void; onAddLayer: (layer: CreatorLayer) => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { width: screenWidth } = useWindowDimensions();
  const styles = React.useMemo(() => createStyles(colors, screenWidth), [colors, screenWidth]);
  const [activeColor, setActiveColor] = useState(SHAPE_COLORS[0]);
  const handleSelect = useCallback((shape: typeof SHAPES[0]) => {
    haptic.selection();
    onAddLayer({
      ...baseLayer(createStableId('shape'), 5),
      type: 'decorative',
      width: 0.15,
      height: 0.15,
      payload: { shape: shape.shape, color: activeColor, opacity: 1 } });
    onClose();
  }, [onAddLayer, onClose, activeColor, haptic]);

  const renderShapePreview = (shape: string) => {
    switch (shape) {
      case 'circle':
        return <View style={{ width: 32, height: 32, borderRadius: Radius.full, backgroundColor: activeColor }} />;
      case 'square':
        return <View style={{ width: 32, height: 32, borderRadius: Radius.sm, backgroundColor: activeColor }} />;
      case 'line':
        return <View style={{ width: 32, height: 4, backgroundColor: activeColor }} />;
      case 'arrow':
        return (
          <View style={{ alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 0, height: 0, borderLeftWidth: 10, borderRightWidth: 10, borderBottomWidth: 16, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: activeColor }} />
          </View>
        );
      case 'star':
        return <AppIcon concept="star" variant="filled" size="xl" color={activeColor} decorative />;
      case 'heart':
        return <AppIcon concept="heart" variant="filled" size="xl" color={activeColor} decorative />;
      default:
        return null;
    }
  };

  return (
    <PickerShell title={t('stickers.shape.addTitle')} onClose={onClose} compact>
      <View style={styles.shapeGrid}>
        {SHAPES.map((s) => {
          const shapeLabel = t(s.labelKey);
          return (
          <AnimatedPressable
            key={s.shape}
            onPress={() => handleSelect(s)}
            style={styles.shapeOption}
            accessibilityLabel={t('stickers.shape.shapeA11y', { name: shapeLabel })}
            accessibilityHint={t('stickers.shape.shapeHint')}
            accessibilityRole="button"
          >
            <View style={styles.shapePreviewBox}>
              {renderShapePreview(s.shape)}
            </View>
            <Text style={styles.shapeLabel}>{shapeLabel}</Text>
          </AnimatedPressable>
          );
        })}
      </View>
      <Text style={styles.pickerSectionLabel}>{t('stickers.shape.colorSection')}</Text>
      <View style={styles.colorRow}>
        {SHAPE_COLORS.map((c) => (
          <AnimatedPressable
            key={c}
            onPress={() => { haptic.selection(); setActiveColor(c); }}
            style={[styles.colorOption, { backgroundColor: c }, activeColor === c && styles.colorOptionActive]}
            accessibilityLabel={t('stickers.shape.colorA11y', { color: c })}
            accessibilityHint={t('stickers.shape.colorHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: activeColor === c }}
            hitSlop={HitSlop.around(Control.hit)}
          />
        ))}
      </View>
    </PickerShell>
  );
});
