/**
 * BackgroundSections — the per-type option sections of BackgroundSheet:
 * Solid (swatches + CreatorColorPicker), Gradient (preset swatches +
 * GradientEditor), Blurred (photo preview + blur slider) and Image
 * (library picker + blur slider). Extracted verbatim from
 * BackgroundSheet.tsx.
 */
import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../../../components/common/AppIcon';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { CreatorSlider } from '../../controls/CreatorSlider';
import { CreatorColorPicker, GradientEditor } from '../../color/';
import type { CreatorColor, GradientDefinition, RecentColor } from '../../color/';
import type { CreatorBackground } from '../../core/projectStore/composition';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { solidSwatches, gradientPresets } from './backgroundSheetShared';
import type { createStyles } from './backgroundSheetStyles';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Solid ───────────────────────────────────────────────────────────

interface SolidSectionProps {
  styles: ReturnType<typeof createStyles>;
  activeSolidValue: string | null;
  solidColor: CreatorColor;
  recents: RecentColor[];
  onSolidSelect: (value: string) => void;
  onSolidColorChange: (color: CreatorColor) => void;
  onSolidColorCommit: (color: CreatorColor) => void;
  onCommitRecent: (color: CreatorColor) => void;
}

export function SolidSection({
  styles,
  activeSolidValue,
  solidColor,
  recents,
  onSolidSelect,
  onSolidColorChange,
  onSolidColorCommit,
  onCommitRecent }: SolidSectionProps) {
  const { t } = useAppTranslation('creator');
  // The palette module holds content values and cannot import the translation key
  // type without coupling artwork data to i18n types, so the key is passed as a
  // string and asserted here. A wrong key fails the palette contract test, which
  // resolves every name in all thirteen locales.
  const swatches = solidSwatches((key) => t(key as never));
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.swatchRow}
      >
        {swatches.map((sw) => {
          const swatchColor = sw.value;
          const isActive = activeSolidValue === swatchColor;
          return (
            <AnimatedPressable
              key={sw.id}
              onPress={() => onSolidSelect(sw.value)}
              style={styles.swatchWrap}
              accessibilityLabel={isActive
                ? t('look.background.swatchSelectedA11y', { label: sw.label })
                : t('look.background.swatchA11y', { label: sw.label })}
              accessibilityHint={t('look.background.swatchHint')}
              accessibilityRole="button"
            >
              <View
                style={[
                  styles.swatch,
                  isActive && styles.swatchActive,
                ]}
              >
                <View style={[styles.swatchFill, { backgroundColor: swatchColor }]} />
              </View>
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      {/* Shared CreatorColorPicker — compact row with HEX, eyedropper, recents, alpha */}
      <View style={styles.colorPickerSection}>
        <CreatorColorPicker
          color={solidColor}
          onChange={onSolidColorChange}
          onCommit={onSolidColorCommit}
          mode="compact"
          recents={recents}
          onCommitRecent={onCommitRecent}
          accessibilityLabel={t('look.background.solidColorA11y')}
          accessibilityHint={t('look.background.solidColorHint')}
        />
      </View>
    </View>
  );
}

// ── Gradient ────────────────────────────────────────────────────────

interface GradientSectionProps {
  styles: ReturnType<typeof createStyles>;
  draft: CreatorBackground;
  gradientDef: GradientDefinition;
  onGradientPresetSelect: (value: string, secondaryValue: string) => void;
  onGradientChange: (g: GradientDefinition) => void;
  onGradientCommit: (g: GradientDefinition) => void;
}

export function GradientSection({
  styles,
  draft,
  gradientDef,
  onGradientPresetSelect,
  onGradientChange,
  onGradientCommit }: GradientSectionProps) {
  const { t } = useAppTranslation('creator');
  const presets = gradientPresets((key) => t(key as never));
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.swatchRow}
      >
        {presets.map((g) => {
          // A preset is "active" if the draft matches and no custom stops.
          const isActive = draft.value === g.value &&
            draft.secondaryValue === g.secondaryValue &&
            !draft.gradientStops;
          return (
            <AnimatedPressable
              key={g.id}
              onPress={() => onGradientPresetSelect(g.value, g.secondaryValue)}
              style={styles.swatchWrap}
              accessibilityLabel={isActive
                ? t('look.background.gradientSelectedA11y', { label: g.label })
                : t('look.background.gradientA11y', { label: g.label })}
              accessibilityHint={t('look.background.gradientHint')}
              accessibilityRole="button"
            >
              <View
                style={[
                  styles.swatch,
                  isActive && styles.swatchActive,
                ]}
              >
                <LinearGradient
                  colors={[g.value, g.secondaryValue]}
                  style={styles.swatchFill}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 0, y: 1 }}
                />
              </View>
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      <GradientEditor
        gradient={gradientDef}
        onChange={onGradientChange}
        onCommit={onGradientCommit}
      />
    </View>
  );
}

// ── Blurred ─────────────────────────────────────────────────────────

interface BlurSectionProps {
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  blurPreviewUri: string;
  blurRadius: number;
  onBlurRadiusChange: (radius: number) => void;
}

export function BlurSection({
  styles,
  colors,
  blurPreviewUri,
  blurRadius,
  onBlurRadiusChange }: BlurSectionProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View>
      <Text style={styles.sectionLabel}>{t('look.background.blurSectionTitle')}</Text>
      {blurPreviewUri ? (
        <View style={styles.blurPreviewWrap}>
          <Image
            source={{ uri: blurPreviewUri }}
            style={styles.blurPreview}
            contentFit="cover"
            blurRadius={blurRadius}
            cachePolicy="memory-disk"
          />
          <Text style={[styles.blurHint, { color: colors.textMuted }]}>
            {t('look.background.blurPreviewHint')}
          </Text>
        </View>
      ) : (
        <View style={[styles.blurEmpty, { borderColor: colors.border }]}>
          <Text style={[styles.blurEmptyText, { color: colors.textMuted }]}>
            {t('look.background.blurEmpty')}
          </Text>
        </View>
      )}
      <View style={styles.sliderRow}>
        <View style={styles.sliderHeader}>
          <Text style={[styles.sliderLabel, { color: colors.textPrimary }]}>
            {t('look.background.blurIntensity')}
          </Text>
          <Text style={[styles.sliderValue, { color: colors.textMuted }]}>
            {blurRadius}
          </Text>
        </View>
        <CreatorSlider
          value={blurRadius}
          min={0}
          max={50}
          step={1}
          onValueChange={onBlurRadiusChange}
          onCommit={onBlurRadiusChange}
          accessibilityLabel={t('look.background.blurIntensityA11y')}
          accessibilityHint={t('look.background.blurIntensityHint')}
        />
      </View>
    </View>
  );
}

// ── Image ───────────────────────────────────────────────────────────

interface ImageSectionProps {
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  imageUri: string | null;
  imageBlur: number;
  isPickingImage: boolean;
  onPickImage: () => void;
  onImageBlurChange: (blur: number) => void;
}

export function ImageSection({
  styles,
  colors,
  imageUri,
  imageBlur,
  isPickingImage,
  onPickImage,
  onImageBlurChange }: ImageSectionProps) {
  const { t } = useAppTranslation('creator');
  return (
    <View>
      <Text style={styles.sectionLabel}>{t('look.background.imageSectionTitle')}</Text>
      {imageUri ? (
        <View style={styles.imagePreviewWrap}>
          <Image
            source={{ uri: imageUri }}
            style={styles.imagePreview}
            contentFit="cover"
            blurRadius={imageBlur}
            cachePolicy="memory-disk"
          />
          <AnimatedPressable
            onPress={onPickImage}
            style={[styles.imageChangeBtn, { borderColor: colors.border }]}
            accessibilityLabel={t('look.background.changeImageA11y')}
            accessibilityHint={t('look.background.changeImageHint')}
          >
            <AppIcon name="swap-horizontal-outline" size="sm" color="textPrimary" decorative />
            <Text style={[styles.imageChangeBtnText, { color: colors.textPrimary }]}>
              {isPickingImage ? t('look.background.opening') : t('look.background.changeImage')}
            </Text>
          </AnimatedPressable>
        </View>
      ) : (
        <AnimatedPressable
          onPress={onPickImage}
          style={[styles.imagePickerEmpty, { borderColor: colors.border }]}
          accessibilityLabel={t('look.background.pickImageA11y')}
          accessibilityHint={t('look.background.pickImageHint')}
        >
          <Text style={[styles.imagePickerEmptyTitle, { color: colors.textPrimary }]}>
            {isPickingImage ? t('look.background.openingLibrary') : t('look.background.chooseFromLibrary')}
          </Text>
          <Text style={[styles.imagePickerEmptyHint, { color: colors.textMuted }]}>
            {t('look.background.pickImageSubhint')}
          </Text>
        </AnimatedPressable>
      )}
      {imageUri && (
        <View style={styles.sliderRow}>
          <CreatorSlider
            value={imageBlur}
            min={0}
            max={20}
            step={1}
            onValueChange={onImageBlurChange}
            onCommit={onImageBlurChange}
            label={t('look.background.blurLabel')}
            accessibilityLabel={t('look.background.imageBlurA11y')}
            accessibilityHint={t('look.background.imageBlurHint')}
          />
        </View>
      )}
    </View>
  );
}
