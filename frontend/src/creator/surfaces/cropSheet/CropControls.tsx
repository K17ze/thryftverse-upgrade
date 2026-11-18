/**
 * CropControls — ratio chips + tool row + straighten slider for
 * CreatorCropSheet. Extracted verbatim from the sheet's JSX; handlers are
 * passed in as props, theme/haptics are pulled from the same hooks.
 */
import React, { useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph, IONICONS_MATCH_STROKE } from '../../controls/CreatorGlyph';
import { IconGrammar, HitSlop, Control } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { CreatorSlider } from '../../controls';
import { ASPECT_PRESETS, SAFE_ZONES, type CropDestination } from './cropSheetShared';
import { cropSheetStyles as styles } from './cropSheetStyles';
import { IconSize } from '../../../theme/iconTokens';

// ─── Crop controls: ratio chips + tool row + straighten slider ──────────────
export function CropControls({
  selectedRatio,
  applyRatio,
  rotation,
  onRotate,
  flippedH,
  flippedV,
  onFlipH,
  onFlipV,
  straighten,
  onStraightenChange,
  onStraightenDragState,
  onStraightenReset,
  destination,
  safeZonesOn,
  onToggleSafeZones }: {
  selectedRatio: number | null;
  applyRatio: (ratio: number | null) => void;
  rotation: number;
  onRotate: () => void;
  flippedH: boolean;
  flippedV: boolean;
  onFlipH: () => void;
  onFlipV: () => void;
  straighten: number;
  onStraightenChange: (value: number) => void;
  onStraightenDragState: (dragging: boolean) => void;
  onStraightenReset: () => void;
  destination?: CropDestination;
  safeZonesOn: boolean;
  onToggleSafeZones: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const [straightenTool, setStraightenTool] = useState(false);

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.ratioRow}
      >
        {ASPECT_PRESETS.map((preset) => {
          const active = selectedRatio === preset.ratio;
          const presetLabel = preset.labelKey ? t(preset.labelKey) : preset.label;
          return (
            <AnimatedPressable
              key={preset.label}
              onPress={() => applyRatio(preset.ratio)}
              style={[
                styles.ratioChip,
                active
                  ? { backgroundColor: colors.surfaceElevated }
                  : { backgroundColor: 'transparent' },
              ]}
              accessibilityLabel={t('crop.aspectRatioA11y', { label: presetLabel })}
              accessibilityHint={t('crop.aspectHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[
                styles.ratioText,
                { color: active ? colors.textPrimary : colors.scrimTextSecondary },
              ]}>
                {presetLabel}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      <View style={styles.toolRow}>
        <AnimatedPressable
          onPress={onRotate}
          style={styles.toolBtn}
          accessibilityLabel={t('crop.rotateA11y', { degrees: rotation })}
          accessibilityHint={t('crop.rotateHint')}
          accessibilityRole="button"
          hitSlop={HitSlop.around(Control.hit)}
        >
          <CreatorGlyph
            name="rotate"
            size={IconGrammar.standard}
            color={rotation % 360 !== 0 ? colors.brand : colors.textPrimary}
            strokeWidth={IONICONS_MATCH_STROKE}
            selected={rotation % 360 !== 0}
          />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onFlipH}
          style={styles.toolBtn}
          accessibilityLabel={t('crop.flipHorizontal')}
          accessibilityHint={t('crop.flipHHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: flippedH }}
          hitSlop={HitSlop.around(Control.hit)}
        >
          <AppIcon
            name="swap-horizontal-outline"
            size={IconGrammar.standard}
            color={flippedH ? 'brand' : 'textPrimary'}
            opticalCenter={true}
            accessible={false}
          />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onFlipV}
          style={styles.toolBtn}
          accessibilityLabel={t('crop.flipVertical')}
          accessibilityHint={t('crop.flipVHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: flippedV }}
          hitSlop={HitSlop.around(Control.hit)}
        >
          <AppIcon
            name="swap-vertical-outline"
            size={IconGrammar.standard}
            color={flippedV ? 'brand' : 'textPrimary'}
            opticalCenter={true}
            accessible={false}
          />
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => { haptic.selection(); setStraightenTool((v) => !v); }}
          style={styles.toolBtn}
          accessibilityLabel={t('crop.straighten')}
          accessibilityHint={t('crop.straightenHint')}
          accessibilityRole="button"
          accessibilityState={{ selected: straightenTool || straighten !== 0 }}
          hitSlop={HitSlop.around(Control.hit)}
        >
          <CreatorGlyph
            name="adjust"
            size={IconGrammar.standard}
            color={straightenTool || straighten !== 0 ? colors.brand : colors.textPrimary}
            strokeWidth={IONICONS_MATCH_STROKE}
            selected={straightenTool || straighten !== 0}
          />
        </AnimatedPressable>
        {destination && (
          <AnimatedPressable
            onPress={() => { haptic.selection(); onToggleSafeZones(); }}
            style={styles.toolBtn}
            accessibilityLabel={t('crop.safeZonesA11y', {
              state: safeZonesOn ? t('crop.safeZonesOn') : t('crop.safeZonesOff'),
              target: t(SAFE_ZONES[destination].labelKey) })}
            accessibilityHint={t('crop.safeZonesHint')}
            accessibilityRole="button"
            accessibilityState={{ selected: safeZonesOn }}
            hitSlop={HitSlop.around(Control.hit)}
          >
            <CreatorGlyph
              name="safe-zone"
              size={IconGrammar.standard}
              color={safeZonesOn ? colors.brand : colors.textPrimary}
              strokeWidth={IONICONS_MATCH_STROKE}
              selected={safeZonesOn}
            />
          </AnimatedPressable>
        )}
      </View>

      {(straightenTool || straighten !== 0) && (
        <View style={styles.straightenRow}>
          <View style={styles.straightenSlider}>
            <CreatorSlider
              value={straighten}
              min={-30}
              max={30}
              step={0.5}
              neutral={0}
              onValueChange={onStraightenChange}
              onDragStateChange={onStraightenDragState}
              hapticAtNeutral={true}
              showNeutralTick={true}
              accessibilityLabel={t('crop.straighten')}
              accessibilityHint={t('crop.straightenSliderHint')}
            />
          </View>
          <Text style={[styles.straightenReadout, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
            {straighten.toFixed(1)}°
          </Text>
          <AnimatedPressable
            onPress={onStraightenReset}
            disabled={straighten === 0}
            style={[styles.straightenReset, { opacity: straighten === 0 ? 0.35 : 1 }]}
            accessibilityLabel={t('crop.straightenResetA11y')}
            accessibilityHint={t('crop.straightenResetHint')}
            accessibilityRole="button"
            hitSlop={HitSlop.around(IconSize.compact)}
          >
            <CreatorGlyph name="undo" size={IconSize.compact} color={colors.textPrimary} strokeWidth={IONICONS_MATCH_STROKE} />
          </AnimatedPressable>
        </View>
      )}
    </>
  );
}
