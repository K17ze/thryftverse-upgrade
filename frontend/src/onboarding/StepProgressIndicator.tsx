import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Radius, Space } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import type { ThemeColors } from '../theme/ThemeContext';

/**
 * Honest segmented progress for a committed multi-step first-run form
 * (SignUpScreen's email → password → handle walk).
 *
 * Reference grounding (REA 2026-12-15, TikTok_40.6.3.apk +
 * Instagram_454.0.0.54.77.apk): TikTok gates its first-run journey steps as
 * data (assets/strategy/nuj_push_permission_background.json — the push step is
 * an independent journey step chosen by a strategy filter, run/not_run), and
 * Instagram ships signup as server-driven payloads (assets/*_bundled_payload.json)
 * with no completion-claim chrome — neither paints a bar that asserts more than
 * the flow has done. The previous full-width fill bar in SignUpScreen reached
 * 100% on the final step *before the account existed* — a completion claim the
 * flow had not earned (AGENTS.md §11 truthful UI; an unknown-outcome is never
 * drawn as success, and neither is an unfinished flow drawn as finished).
 *
 * The grammar here makes the dishonest state unrepresentable: a segment is
 * `complete` only for steps actually passed, `current` for the step in front of
 * the user (visually distinct — brand at reduced opacity), and `upcoming`
 * otherwise. There is no render of any step index in which every segment reads
 * as complete, so the indicator can never claim a finished flow mid-walk.
 *
 * One encoding, no duplicate caption styling: the caption is the plain step
 * sentence ("Step 1 of 3") at meta size, sentence case — not an uppercase
 * letterspaced eyebrow restating what the segments already show.
 */

export type StepSegmentState = 'complete' | 'current' | 'upcoming';

/**
 * Pure segment-state resolution — exported so the honesty invariant is pinned
 * by tests directly, not only through a render.
 *
 * Invariant: for any `step` in [0, total), `segmentStateAt(step, step, total)`
 * is never 'complete' — the step in front of the user is never drawn as done.
 */
export function segmentStateAt(
  step: number,
  index: number,
  total: number,
): StepSegmentState {
  if (index < step) return 'complete';
  if (index === step) return 'current';
  return 'upcoming';
}

export interface StepProgressIndicatorProps {
  /** 0-based index of the step in front of the user. */
  step: number;
  /** Total steps in the walk. */
  total: number;
  /** Human caption, e.g. "Step 1 of 3" — localized by the caller. */
  label: string;
  colors: ThemeColors;
}

export function StepProgressIndicator({
  step,
  total,
  label,
  colors,
}: StepProgressIndicatorProps) {
  const segments = useMemo(
    () =>
      Array.from({ length: total }, (_, index) =>
        segmentStateAt(step, index, total),
      ),
    [step, total],
  );

  return (
    <View
      // Screen readers hear one announcement — the caption — instead of a
      // progressbar plus three silent segments plus a second caption.
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: total, now: Math.min(step + 1, total) }}
      accessibilityLabel={label}
      style={styles.wrap}
    >
      <View style={styles.segmentRow} importantForAccessibility="no-hide-descendants">
        {segments.map((state, index) => (
          <View
            key={index}
            style={[
              styles.segment,
              state === 'complete' && { backgroundColor: colors.brand },
              // Current step: the brand, dimmed — "you are here", explicitly
              // not "done". The opacity difference from `complete` is the
              // whole honesty signal; keep it.
              state === 'current' && {
                backgroundColor: colors.brand,
                opacity: 0.4,
              },
              state === 'upcoming' && { backgroundColor: colors.surfaceAlt },
            ]}
          />
        ))}
      </View>
      <Text
        style={[styles.caption, { color: colors.textMuted }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: Space.xsSm,
  },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: Radius.full,
  },
  caption: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xsSm,
  },
});