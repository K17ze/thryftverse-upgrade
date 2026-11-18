/**
 * FontChooserRail — horizontal rail of font presets.
 *
 * Extracted from CreatorAssetPicker's TextPicker style selector (spec
 * 07_MEDIA_TOOLCHAIN). Each item renders the user's ACTUAL text in the
 * preset font so the user can preview their content in each typeface
 * before committing.
 *
 * Visual spec:
 *   - Horizontal ScrollView
 *   - Each item: 64pt wide, centered text
 *   - Selected: 2pt brand border (Stroke.emphasis)
 *   - Light haptic on select
 */
import React, { useCallback } from 'react';
import { Text, View, StyleSheet, ScrollView } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { Space, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { useCreatorFont } from '../../canvas/useCreatorFont';
import { resolveFontPreviewStyle, typefaceFor, type FontArchetype } from './FontRegistry';

export interface FontChooserRailProps {
  /** The user's current text. Rendered in each font. Falls back to "Aa" when empty. */
  text: string;
  fonts: FontArchetype[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const ITEM_WIDTH = 64;
const ITEM_HEIGHT = 72;

export function FontChooserRail({
  text,
  fonts,
  selectedId,
  onSelect }: FontChooserRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const styles = useRailStyles(colors);

  const handleSelect = useCallback(
    (id: string) => {
      haptic.selection();
      onSelect(id);
    },
    [haptic, onSelect],
  );

  const displayText = text.trim().length > 0 ? text.trim() : 'Aa';

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      accessibilityRole="list"
      accessibilityLabel={t('text.fontChooserA11y')}
      accessibilityHint={t('text.fontChooserHint')}
    >
      {fonts.map((font) => <FontChoice key={font.id} font={font} text={displayText}
        selected={selectedId === font.id} onSelect={handleSelect} colors={colors} styles={styles} />)}
    </ScrollView>
  );
}

function FontChoice({ font, text, selected, onSelect, colors, styles }: {
  font: FontArchetype; text: string; selected: boolean; onSelect: (id: string) => void;
  colors: ThemeColors; styles: ReturnType<typeof useRailStyles>;
}) {
  const { t } = useAppTranslation('creator');
  const previewStyle = resolveFontPreviewStyle(font.id, TypographyV2.body.size);
  const readiness = useCreatorFont(previewStyle.fontFamily);
  const typeface = typefaceFor(font.id) ?? font.name;
  const label = readiness.failed ? t('text.fontRetryLabel', { name: font.name }) : font.name;
  return (
    <AnimatedPressable onPress={readiness.failed ? readiness.retry : () => onSelect(font.id)}
      disabled={!readiness.ready && !readiness.failed}
      style={[styles.item, selected && styles.itemSelected]}
      accessibilityLabel={readiness.failed
        ? t('text.fontRetryA11y', { name: font.name, typeface })
        : t('text.fontItemA11y', { name: font.name, typeface })}
      accessibilityHint={readiness.failed ? t('text.fontRetryHint') : t('text.fontApplyHint')}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !readiness.ready && !readiness.failed, busy: !readiness.ready && !readiness.failed }}
      >
      {readiness.ready ? <Text style={[styles.itemText,
        { color: selected ? colors.brand : colors.textPrimary, fontFamily: previewStyle.fontFamily }]}
        allowFontScaling={false} numberOfLines={1}>{text.length > 6 ? `${text.slice(0, 6)}…` : text}</Text>
        : <View style={{ width: 20, height: TypographyV2.body.size, backgroundColor: colors.borderSubtle }} />}
      <Text style={[styles.itemLabel, { color: selected ? colors.brand : colors.textMuted }]} numberOfLines={1}>{label}</Text>
    </AnimatedPressable>
  );
}

function useRailStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        content: {
          paddingHorizontal: Space.md,
          paddingTop: Space.xs,
          paddingBottom: Space.sm,
          gap: Space.md },
        item: {
          width: ITEM_WIDTH,
          height: ITEM_HEIGHT,
          borderBottomWidth: Stroke.standard,
          borderBottomColor: 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: Space.xs,
          paddingBottom: Space.xs },
        itemSelected: {
          borderBottomWidth: Stroke.emphasis,
          borderBottomColor: colors.brand },
        itemText: {
          fontSize: TypographyV2.body.size,
          textAlign: 'center' },
        itemLabel: {
          fontSize: TypographyV2.meta.size,
          marginTop: Space.xxs,
          letterSpacing: 0.15 } }),
    [colors],
  );
}
