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
import { Text, View, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Space, Radius, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { useCreatorFont } from './useCreatorFont';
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
      accessibilityLabel="Font chooser"
      accessibilityHint="Swipe horizontally to browse fonts"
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
  const previewStyle = resolveFontPreviewStyle(font.id, TypographyV2.body.size);
  const readiness = useCreatorFont(previewStyle.fontFamily);
  const typeface = typefaceFor(font.id) ?? font.name;
  const label = readiness.failed ? `Retry ${font.name}` : font.name;
  return (
    <Pressable onPress={readiness.failed ? readiness.retry : () => onSelect(font.id)}
      disabled={!readiness.ready && !readiness.failed}
      style={({ pressed }) => [styles.item, selected && styles.itemSelected, { opacity: pressed ? 0.7 : 1 }]}
      accessibilityLabel={readiness.failed ? `Retry loading ${font.name} in ${typeface}` : `${font.name}, ${typeface}`}
      accessibilityHint={readiness.failed ? 'Loads this font again' : 'Applies this typeface'}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !readiness.ready && !readiness.failed, busy: !readiness.ready && !readiness.failed }}
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}>
      {readiness.ready ? <Text style={[styles.itemText,
        { color: selected ? colors.brand : colors.textPrimary, fontFamily: previewStyle.fontFamily }]}
        allowFontScaling={false} numberOfLines={1}>{text.length > 6 ? `${text.slice(0, 6)}…` : text}</Text>
        : <View style={{ width: 20, height: TypographyV2.body.size, backgroundColor: colors.borderSubtle }} />}
      <Text style={[styles.itemLabel, { color: selected ? colors.brand : colors.textMuted }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function useRailStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        content: {
          paddingHorizontal: Space.md,
          paddingVertical: Space.sm,
          gap: Space.sm },
        item: {
          width: ITEM_WIDTH,
          height: ITEM_HEIGHT,
          borderRadius: Radius.md,
          borderWidth: Stroke.standard,
          borderColor: colors.borderSubtle,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: Space.xs },
        itemSelected: {
          borderWidth: Stroke.emphasis,
          borderColor: colors.brand },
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
