/**
 * CoOwnRangeChips — the co-own chart family's range selector.
 *
 * One chip grammar for every chart in the family: 44pt target cells, the
 * active range marked by a brand underline (not a filled pill), selection
 * exposed through accessibilityState. Extracted from CoOwnCandleChart so
 * the portfolio valuation history chart renders the identical control —
 * one grammar, not two that merely resemble each other.
 *
 * The caller resolves the display text and the accessible label per range:
 * charts name their ranges differently ("5Y" for an all-time range in the
 * candle chart; a valuation history speaks its own range vocabulary), and
 * the chip row itself owns no copy.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { Control, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface CoOwnRangeChipsProps<R extends string = string> {
  ranges: readonly R[];
  activeRange: R;
  onRangeChange: (range: R) => void;
  /** Display text per chip; defaults to the raw range token. */
  displayFor?: (range: R) => string;
  /** Fully resolved accessible label per range. */
  labelFor: (range: R) => string;
  colors: { textSecondary: string; brand: string };
}

export function CoOwnRangeChips<R extends string = string>({
  ranges,
  activeRange,
  onRangeChange,
  displayFor,
  labelFor,
  colors,
}: CoOwnRangeChipsProps<R>) {
  return (
    <View style={styles.rangeRow}>
      {ranges.map((r) => {
        const isActive = r === activeRange;
        return (
          <AnimatedPressable
            key={r}
            style={styles.rangeChip}
            onPress={() => onRangeChange(r)}
            activeOpacity={0.8}
            scaleValue={0.97}
            hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
            accessibilityRole="button"
            accessibilityLabel={labelFor(r)}
            accessibilityState={{ selected: isActive }}
          >
            <Text
              style={[
                styles.rangeChipText,
                { color: colors.textSecondary },
                isActive && { color: colors.brand },
              ]}
            >
              {displayFor ? displayFor(r) : r}
            </Text>
            {isActive && <View style={[styles.rangeIndicator, { backgroundColor: colors.brand }]} />}
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rangeRow: {
    flexDirection: 'row',
    gap: Space.xs,
    flexWrap: 'wrap',
  },
  // The 44pt cell stays flat. Selection is drawn as an underline.
  rangeChip: {
    minHeight: Control.hit, // Control.hit (44): the segment cell's target box, named rather than re-typed
    minWidth: Control.hit, // same target box on the other axis: 44pt minimum, named
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeIndicator: {
    position: 'absolute',
    bottom: Space.xs,
    height: 2,
    width: 16,
    borderRadius: Radius.full, // a 2pt x 16pt selection underline: radius >= half the thickness is a fully rounded cap, and Radius.full renders the same pixels without hand-typing a corner
  },
  rangeChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
