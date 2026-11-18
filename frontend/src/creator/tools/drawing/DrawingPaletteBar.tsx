/**
 * DrawingPaletteBar — horizontal palette bar for the drawing workspace.
 *
 * Renders the current palette's colors as a horizontally scrollable row of
 * 44pt swatches with a 4pt gap. The active color is highlighted with a ring.
 * A palette-switcher button opens a sheet listing every predefined palette
 * plus the user's persisted custom palette. A custom-color button opens the
 * shared CreatorColorPicker so the user can author and save custom colors.
 *
 * Per AGENTS.md §4, §11, §13:
 *   - 44pt minimum touch targets (swatches and buttons).
 *   - Haptics on every color / palette selection.
 *   - Truthful UI: real curated palettes, real persisted custom colors.
 *   - Reanimated press feedback via AnimatedPressable.
 *   - TypeScript strict compatible.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  type ViewStyle,
  type TextStyle } from 'react-native';
import {
  Space,
  Radius,
  FontFamily,
  Control,
  Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SheetContainer } from '../../shared/CreatorAnimations';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useHaptic } from '../../../hooks/useHaptic';
import {
  CreatorColorPicker,
  fromHexString,
  toHexString,
  normalize } from '../../color/';
import type { CreatorColor, RecentColor } from '../../color/';
import {
  getAllPalettes,
  getPalette,
  getPaletteLabelKey,
  loadCustomPalette,
  saveCustomPalette,
  type Palette,
  type PaletteName } from './DrawingPaletteSystem';
import { DrawingGradientPicker } from './DrawingGradientPicker';
import type { DrawingGradientMode } from './drawingGradient';
import { AppIcon } from '../../../components/common/AppIcon';
import { CreatorGlyph } from '../../controls/CreatorGlyph';
import { IconSize } from '../../../theme/iconTokens';

// ── Props ──────────────────────────────────────────────────────────────

export interface DrawingPaletteBarProps {
  /** Currently selected color (canonical CreatorColor). */
  color: CreatorColor;
  /** Transient change — updates the live color without a history entry. */
  onColorChange: (color: CreatorColor) => void;
  /** Commit — updates color and creates a history entry. */
  onColorCommit: (color: CreatorColor) => void;
  /** Recents list for the shared picker. */
  recents?: RecentColor[];
  /** Callback when recent is selected. */
  onCommitRecent?: (color: CreatorColor) => void;
  /** Called once per committed gradient-bar pick (metrics). */
  onGradientPickCommit?: (mode: DrawingGradientMode) => void;
  /** Accessibility label for the palette bar container. */
  accessibilityLabel?: string;
  /** Accessibility hint for the palette bar container. */
  accessibilityHint?: string;
  style?: ViewStyle;
}

const SWATCH_SIZE = Control.hit; // 44pt
const SWATCH_GAP = Space.xs; // 4pt

// ── Component ──────────────────────────────────────────────────────────

export function DrawingPaletteBar({
  color,
  onColorChange,
  onColorCommit,
  recents,
  onCommitRecent,
  onGradientPickCommit,
  accessibilityLabel,
  accessibilityHint,
  style,
}: DrawingPaletteBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [activePalette, setActivePalette] = useState<PaletteName>('default');
  const [customColors, setCustomColors] = useState<string[]>([]);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showGradientPicker, setShowGradientPicker] = useState(false);
  const [showPaletteSheet, setShowPaletteSheet] = useState(false);

  const activeHex = useMemo(() => toHexString(normalize(color)), [color]);

  // Load custom palette on mount
  useEffect(() => {
    let cancelled = false;
    loadCustomPalette()
      .then((loaded) => {
        if (!cancelled && loaded.length > 0) {
          setCustomColors(loaded);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const allPalettes = useMemo<Palette[]>(() => {
    const predefined = getAllPalettes();
    const custom: Palette = {
      name: 'custom',
      labelKey: 'drawing.paletteCustom',
      colors: customColors,
    };
    return [...predefined, custom];
  }, [customColors]);

  const activeColors = useMemo<string[]>(
    () => (activePalette === 'custom' ? customColors : getPalette(activePalette)),
    [activePalette, customColors],
  );

  const handleSelectColor = useCallback(
    (hex: string) => {
      haptic.selection();
      const parsed = fromHexString(hex);
      if (parsed) {
        onColorChange(parsed);
        onColorCommit(parsed);
      }
    },
    [haptic, onColorChange, onColorCommit],
  );

  const handleSelectPalette = useCallback(
    (name: PaletteName) => {
      haptic.selection();
      setActivePalette(name);
      setShowPaletteSheet(false);
    },
    [haptic],
  );

  // ── Custom color picker ──
  const handleColorChange = useCallback(
    (c: CreatorColor) => {
      onColorChange(c);
    },
    [onColorChange],
  );

  const handleColorCommit = useCallback(
    (c: CreatorColor) => {
      onColorCommit(c);
    },
    [onColorCommit],
  );

  const handleSaveCustomColor = useCallback(
    async (c: CreatorColor) => {
      haptic.medium();
      const hex = toHexString(normalize(c));
      if (!customColors.includes(hex)) {
        const next = [hex, ...customColors].slice(0, 24);
        setCustomColors(next);
        await saveCustomPalette(next);
      }
    },
    [customColors, haptic],
  );

  return (
    <View style={[styles.root, style]} accessibilityLabel={accessibilityLabel ?? t('drawing.paletteBarA11y')} accessibilityHint={accessibilityHint}>
      {/* Swatch row */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.swatchRow}
        accessibilityLabel={t('drawing.paletteColorsA11y')}
        accessibilityHint={t('drawing.paletteColorsHint')}
      >
        {activeColors.map((hex) => {
          const isSelected = hex.toLowerCase() === activeHex.toLowerCase();
          return (
            <AnimatedPressable
              key={hex}
              accessibilityLabel={t('drawing.colorA11y', { color: hex })}
              accessibilityHint={t('drawing.colorHint')}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => handleSelectColor(hex)}
              style={[
                styles.swatchOuter,
                isSelected ? { borderColor: colors.brand } : {},
              ]}
            >
              <View style={[styles.swatchFill, { backgroundColor: hex }]} />
            </AnimatedPressable>
          );
        })}

        {/* Custom color button — opens the shared CreatorColorPicker */}
        <AnimatedPressable
          accessibilityLabel={t('drawing.customPickerA11y')}
          accessibilityHint={t('drawing.customPickerHint')}
          accessibilityRole="button"
          accessibilityState={{ expanded: showColorPicker }}
          onPress={() => {
            setShowColorPicker((v) => !v);
            setShowGradientPicker(false);
          }}
          style={[
            styles.customColorBtn,
            {
              backgroundColor: showColorPicker ? colors.brandSubtle : colors.surfaceAlt,
              borderColor: showColorPicker ? colors.brand : colors.borderSubtle },
          ]}
        >
          {/* This bar's row contains colour swatches and three custom nouns only, no Ionicon-backed
              control, so these glyphs keep the house weight (glyphShared.ts:50). */}
          <CreatorGlyph
            name="eyedropper"
            size={IconSize.sm}
            color={showColorPicker ? colors.brand : colors.textSecondary}
          />
        </AnimatedPressable>

        {/* Palette switcher button */}
        <AnimatedPressable
          accessibilityLabel={t('drawing.switchPaletteA11y')}
          accessibilityHint={t('drawing.switchPaletteHint')}
          accessibilityRole="button"
          accessibilityState={{ expanded: showPaletteSheet }}
          onPress={() => setShowPaletteSheet(true)}
          style={[
            styles.paletteSwitchBtn,
            {
              backgroundColor: colors.surfaceAlt,
              borderColor: colors.borderSubtle },
          ]}
        >
          <CreatorGlyph
            name="palette"
            size={IconSize.sm}
            color={colors.textSecondary}
          />
          <Text style={styles.paletteSwitchLabel} numberOfLines={1}>
            {t(getPaletteLabelKey(activePalette))}
          </Text>
        </AnimatedPressable>

        {/* Gradient bars — Snap-style spectrum/bright/grayscale strips */}
        <AnimatedPressable
          accessibilityLabel={t('drawing.gradientBarsA11y')}
          accessibilityHint={t('drawing.gradientBarsHint')}
          accessibilityRole="button"
          accessibilityState={{ expanded: showGradientPicker }}
          onPress={() => {
            haptic.selection();
            setShowGradientPicker((v) => !v);
            setShowColorPicker(false);
          }}
          style={[
            styles.customColorBtn,
            {
              backgroundColor: showGradientPicker ? colors.brandSubtle : colors.surfaceAlt,
              borderColor: showGradientPicker ? colors.brand : colors.borderSubtle },
          ]}
        >
          <CreatorGlyph
            name="gradient"
            size={IconSize.sm}
            color={showGradientPicker ? colors.brand : colors.textSecondary}
          />
        </AnimatedPressable>
      </ScrollView>

      {/* Shared CreatorColorPicker — compact row */}
      {showColorPicker && (
        <View style={styles.colorPickerSection}>
          <CreatorColorPicker
            color={color}
            onChange={handleColorChange}
            onCommit={handleColorCommit}
            mode="compact"
            recents={recents}
            onCommitRecent={onCommitRecent}
            accessibilityLabel={t('drawing.customColorA11y')}
            accessibilityHint={t('drawing.customColorHint')}
          />
          {/* Save current color into the custom palette */}
          <AnimatedPressable
            accessibilityLabel={t('drawing.saveCustomA11y')}
            accessibilityHint={t('drawing.saveCustomHint')}
            accessibilityRole="button"
            onPress={() => handleSaveCustomColor(color)}
            style={styles.saveCustomBtn}
          >
            <AppIcon
              name="addCircle"
              size={IconSize.sm}
              color="brand"
              opticalCenter={true}
              accessible={false}
            />
            <Text style={styles.saveCustomText}>{t('drawing.saveCustomLabel')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Gradient bars — draggable spectrum / bright / grayscale strips */}
      {showGradientPicker && (
        <View style={styles.colorPickerSection}>
          <DrawingGradientPicker
            onColorChange={handleColorChange}
            onColorCommit={handleColorCommit}
            onPickCommit={onGradientPickCommit}
          />
        </View>
      )}

      {/* Palette switcher sheet */}
      <SheetContainer
        visible={showPaletteSheet}
        onClose={() => setShowPaletteSheet(false)}
        maxHeight={0.7}
      >
        <View style={styles.sheetContainer}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle} numberOfLines={1}>
              {t('drawing.palettesTitle')}
            </Text>
            <AnimatedPressable
              accessibilityLabel={t('drawing.closePalettesA11y')}
              accessibilityHint={t('drawing.closePalettesHint')}
              accessibilityRole="button"
              onPress={() => setShowPaletteSheet(false)}
              style={styles.sheetClose}
            >
              <AppIcon name="close" size={IconSize.md} color="textPrimary" opticalCenter={true} accessible={false} />
            </AnimatedPressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.paletteList}
          >
            {allPalettes.map((pal) => {
              const active = pal.name === activePalette;
              return (
                <AnimatedPressable
                  key={pal.name}
                  accessibilityLabel={t('drawing.paletteA11y', { name: t(pal.labelKey) })}
                  accessibilityHint={t('drawing.paletteHint')}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => handleSelectPalette(pal.name)}
                  style={styles.paletteRow}
                >
                  <Text
                    style={[styles.paletteRowLabel, active && { color: colors.brand }]}
                    numberOfLines={1}
                  >
                    {t(pal.labelKey)}
                  </Text>
                  <View style={styles.paletteRowSwatches}>
                    {pal.colors.length === 0 ? (
                      <Text style={styles.paletteRowEmpty}>{t('drawing.paletteEmpty')}</Text>
                    ) : (
                      pal.colors.slice(0, 8).map((hex) => (
                        <View
                          key={hex}
                          style={[styles.paletteRowSwatch, { backgroundColor: hex }]}
                        />
                      ))
                    )}
                  </View>
                </AnimatedPressable>
              );
            })}
          </ScrollView>
        </View>
      </SheetContainer>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      gap: Space.sm } as ViewStyle,
    swatchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SWATCH_GAP,
      paddingVertical: Space.xxs,
      paddingRight: Space.md } as ViewStyle,
    swatchOuter: {
      width: SWATCH_SIZE,
      height: SWATCH_SIZE,
      borderRadius: Radius.full,
      borderWidth: Stroke.emphasis,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
      padding: Stroke.standard } as ViewStyle,
    swatchFill: {
      width: SWATCH_SIZE - Stroke.standard * 2 - Stroke.emphasis * 2,
      height: SWATCH_SIZE - Stroke.standard * 2 - Stroke.emphasis * 2,
      borderRadius: Radius.full } as ViewStyle,
    customColorBtn: {
      width: SWATCH_SIZE,
      height: SWATCH_SIZE,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    paletteSwitchBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      height: SWATCH_SIZE,
      paddingHorizontal: Space.smMd,
      borderRadius: Radius.full,
      borderWidth: Stroke.standard,
      gap: Space.xs } as ViewStyle,
    paletteSwitchLabel: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.textSecondary } as TextStyle,
    colorPickerSection: {
      gap: Space.sm,
      paddingTop: Space.xs } as ViewStyle,
    saveCustomBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      alignSelf: 'flex-start',
      height: Control.row,
      paddingHorizontal: Space.sm } as ViewStyle,
    saveCustomText: {
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      letterSpacing: TypographyV2.meta.letterSpacing,
      color: colors.brand } as TextStyle,
    // ── Palette sheet ──
    sheetContainer: {
      flex: 1,
      paddingHorizontal: Space.md } as ViewStyle,
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm } as ViewStyle,
    sheetTitle: {
      fontFamily: FontFamily.semibold,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary } as TextStyle,
    sheetClose: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' } as ViewStyle,
    paletteList: {
      paddingVertical: Space.sm } as ViewStyle,
    // Flattened row — no inner card background; hairline separator between rows.
    paletteRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: Space.sm,
      paddingHorizontal: Space.xs,
      borderBottomWidth: Stroke.hairline,
      borderColor: colors.borderSubtle } as ViewStyle,
    paletteRowLabel: {
      flex: 1,
      fontFamily: FontFamily.medium,
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      color: colors.textPrimary } as TextStyle,
    paletteRowSwatches: {
      flexDirection: 'row',
      gap: Space.xs } as ViewStyle,
    // Preview swatch thumbnail — canvas-specific size; no design token maps to it.
    paletteRowSwatch: {
      width: 20,
      height: 20,
      borderRadius: Radius.full,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle } as ViewStyle,
    paletteRowEmpty: {
      fontFamily: FontFamily.regular,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted } as TextStyle });
}
