import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Radius, Space } from '../../theme/designTokens';

/**
 * Determinate completeness meter for the sell/edit listing forms.
 *
 * The flat-canvas analog of eBay's circular item-specifics indicator
 * (`listing_form_aspects_progress_layout` — "Improve your chances of
 * selling"): a hairline-weight track with a single fill driven by the
 * category-policy completeness score. Brand fill while fields are missing,
 * success fill once the listing can activate — the bar reads as progress,
 * not chrome, so it stays inside the §4 surface budget.
 */
export function ListingCompletenessBar({
  score,
  complete,
}: {
  /** Category-policy completeness fraction, 0–1. */
  score: number;
  /** True once every required field is present — flips the fill to success. */
  complete: boolean;
}) {
  const { colors } = useAppTheme();
  const percent = Math.round(Math.min(1, Math.max(0, score)) * 100);

  return (
    <View
      style={[styles.track, { backgroundColor: colors.border }]}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
    >
      <View
        style={[
          styles.fill,
          { width: `${percent}%`, backgroundColor: complete ? colors.successText : colors.brand },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 3,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginTop: Space.xxs },
  fill: {
    height: 3,
    borderRadius: Radius.full },
});
