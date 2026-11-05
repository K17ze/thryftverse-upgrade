/**
 * TextTreatmentRail — the composed-glyph treatment picker for the text
 * editor sheet.
 *
 * Every tile is a REAL preview: the swatch draws "Aa" through the same
 * shared evaluator (`treatmentCopies` in thryft-media-export) the canvas
 * underlay, the sheet preview, the Skia exporter and the server renderer
 * all consume — a tile never promises an effect the renderers cannot
 * paint (the transition-island rule: no chrome without an engine).
 */
import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet, type TextStyle } from 'react-native';
import { Radius, Control, Space, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { treatmentCopies } from '../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorColor } from '../../color';
import { colorToRgba, TREATMENTS, type TreatmentKey } from './textEditorShared';
import { useHaptic } from '../../../hooks/useHaptic';

/** The size the swatch letters draw at; copy geometry scales off it. */
const SWATCH_FONT_SIZE = 22;
const SWATCH_TEXT = 'Aa';

export interface TextTreatmentRailProps {
  treatment: TreatmentKey;
  onSelect: (key: TreatmentKey) => void;
  /** Fill the swatches tint from — the colour the user actually picked. */
  fillColor: CreatorColor;
  colors: ThemeColors;
}

function TreatmentSwatch({ id, fill, fontSize }: {
  id: TreatmentKey;
  fill: CreatorColor;
  fontSize: number;
}) {
  const base: TextStyle = {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontSize,
    includeFontPadding: false,
    textAlign: 'center' };
  const copies = useMemo(() => (id === 'none' ? [] : treatmentCopies(id, fill, fontSize)),
    [id, fill, fontSize]);
  return (
    <View style={railStyles.swatchBox}>
      {copies.map((copy, i) => (
        <Text
          key={i}
          style={[base, {
            position: 'absolute',
            left: 0, right: 0, top: 0,
            color: 'transparent',
            textShadowColor: colorToRgba(copy.color),
            textShadowOffset: { width: copy.dx, height: copy.dy },
            textShadowRadius: copy.blur }]}
          accessible={false}
        >
          {SWATCH_TEXT}
        </Text>
      ))}
      <Text style={[base, { color: colorToRgba(fill) }]}>{SWATCH_TEXT}</Text>
    </View>
  );
}

export function TextTreatmentRail({ treatment, onSelect, fillColor, colors }: TextTreatmentRailProps) {
  const haptic = useHaptic();
  return (
    <View style={railStyles.row} accessibilityRole="radiogroup"
      accessibilityLabel="Text effect">
      {TREATMENTS.map((option) => {
        const selected = treatment === option.key;
        return (
          <Pressable
            key={option.key}
            onPress={() => { haptic.selection(); onSelect(option.key); }}
            style={[
              railStyles.tile,
              {
                borderColor: selected ? colors.brand : colors.borderSubtle,
                backgroundColor: colors.surfaceAlt,
              },
              selected && railStyles.tileSelected,
            ]}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`Text effect ${option.label}`}
            accessibilityHint={selected
              ? 'This effect is applied'
              : `Applies the ${option.label} text effect`}
          >
            <TreatmentSwatch
              id={option.key}
              fill={fillColor}
              fontSize={SWATCH_FONT_SIZE}
            />
            <Text
              style={[railStyles.label, { color: selected ? colors.brand : colors.textMuted }]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const railStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  tile: {
    // The tile is both chrome and hit target — Control.hit is the floor.
    minWidth: Control.hit + 12,
    minHeight: Control.hit + 20,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileSelected: {
    borderWidth: Stroke.emphasis,
  },
  swatchBox: {
    minHeight: SWATCH_FONT_SIZE * 1.4,
    minWidth: SWATCH_FONT_SIZE * 2.2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  label: {
    ...TypographyV2.caption,
      marginTop: Space.xxs,
  },
});
