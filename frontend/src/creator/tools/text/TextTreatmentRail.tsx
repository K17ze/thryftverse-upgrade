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
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type TextStyle } from 'react-native';
import { Radius, Control, Space, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { treatmentCopies } from '../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorColor } from '../../color';
import { colorToRgba, TREATMENTS, type TreatmentKey } from './textEditorShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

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
  const { t } = useAppTranslation('creator');
  const scrollRef = useRef<ScrollView>(null);
  const scrollX = useRef(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [tileFrames, setTileFrames] = useState<Partial<Record<TreatmentKey, { x: number; width: number }>>>({});

  useLayoutEffect(() => {
    const frame = tileFrames[treatment];
    if (!frame || viewportWidth <= 0) return;

    const leadingEdge = scrollX.current;
    const trailingEdge = leadingEdge + viewportWidth;
    const inset = Space.sm;
    let nextOffset: number | undefined;
    if (frame.x < leadingEdge + inset) nextOffset = Math.max(0, frame.x - inset);
    else if (frame.x + frame.width > trailingEdge - inset) {
      nextOffset = Math.max(0, frame.x + frame.width - viewportWidth + inset);
    }

    if (nextOffset !== undefined) {
      scrollX.current = nextOffset;
      scrollRef.current?.scrollTo({ x: nextOffset, animated: true });
    }
  }, [treatment, tileFrames, viewportWidth]);

  const recordViewport = (event: LayoutChangeEvent) => setViewportWidth(event.nativeEvent.layout.width);
  const recordScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollX.current = event.nativeEvent.contentOffset.x;
  };

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator
      contentContainerStyle={railStyles.content}
      keyboardShouldPersistTaps="handled"
      onLayout={recordViewport}
      onScroll={recordScroll}
      scrollEventThrottle={16}
    >
    <View style={railStyles.row} accessibilityRole="radiogroup"
      accessibilityLabel={t('text.treatmentRailA11y')}>
      {TREATMENTS.map((option) => {
        const selected = treatment === option.key;
        const optionLabel = t(option.labelKey);
        return (
          <AnimatedPressable
            key={option.key}
            onPress={() => { haptic.selection(); onSelect(option.key); }}
            onLayout={(event: LayoutChangeEvent) => {
              const { x, width } = event.nativeEvent.layout;
              setTileFrames((frames) => {
                const previous = frames[option.key];
                if (previous?.x === x && previous.width === width) return frames;
                return { ...frames, [option.key]: { x, width } };
              });
            }}
            style={[
              railStyles.tile,
              {
                borderColor: selected ? colors.brand : 'transparent',
                backgroundColor: selected ? colors.surfaceAlt : 'transparent',
              },
              selected && railStyles.tileSelected,
            ]}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={t('text.treatmentA11y', { name: optionLabel })}
            accessibilityHint={selected
              ? t('text.treatmentAppliedHint')
              : t('text.treatmentApplyHint', { name: optionLabel })}
          >
            <TreatmentSwatch
              id={option.key}
              fill={fillColor}
              fontSize={SWATCH_FONT_SIZE}
            />
            <Text
              style={[railStyles.label, { color: selected ? colors.brand : colors.textMuted }]}
            >
              {optionLabel}
            </Text>
          </AnimatedPressable>
        );
      })}
    </View>
    </ScrollView>
  );
}

const railStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  content: {
    alignItems: 'center',
    paddingVertical: Space.xxs,
  },
  tile: {
    // The unselected swatch stays visually open; only selection earns chrome.
    minWidth: Control.hit + 8,
    minHeight: Control.hit + 12,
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
    textAlign: 'center',
  },
});
