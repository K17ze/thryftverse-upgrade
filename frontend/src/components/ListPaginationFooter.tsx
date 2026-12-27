import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Radius, Space, Control, HitSlop } from '../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';

/**
 * What the last row of a paginated list is allowed to say.
 *
 * `loading` and `error` describe the *request*, not the data: more rows are on
 * the way, or the next page failed and the rows already on screen are still
 * true. `end` is a claim about the data — that the list genuinely has nothing
 * more — and only a surface whose server said so (`hasMore: false`) may use it.
 */
export type ListPaginationFooterState = 'loading' | 'error' | 'end';

export interface ListPaginationFooterLabels {
  loading: string;
  failed: string;
  retry: string;
  /** Omit it on surfaces whose list has no honest end — an inbox that says
   *  "you're all caught up" at the bottom of a scroll is decoration, not truth. */
  end?: string;
}

export interface ListPaginationFooterProps {
  state: ListPaginationFooterState;
  labels: ListPaginationFooterLabels;
  onRetry: () => void;
}

/**
 * The end-of-window row shared by every surface that pages: the For-You wall,
 * the inbox, continuation rails. One geometry, one type role, one retry control,
 * so "load more" reads and behaves the same everywhere it appears; the words
 * belong to each surface's own copy namespace and are passed in.
 */
export function ListPaginationFooter({
  state,
  labels,
  onRetry,
}: ListPaginationFooterProps) {
  const { colors } = useAppTheme();

  if (state === 'loading') {
    return (
      <View
        style={styles.row}
        accessibilityLiveRegion="polite"
        accessibilityLabel={labels.loading}
      >
        <ActivityIndicator size="small" color={colors.textMuted} />
        <Text style={metaText(colors)} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {labels.loading}
        </Text>
      </View>
    );
  }

  if (state === 'error') {
    return (
      <View style={styles.row}>
        <Text style={metaText(colors)} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {labels.failed}
        </Text>
        <Pressable
          onPress={onRetry}
          // A bordered text control names no box of its own — the compact
          // derivation is the recorded floor guarantee (round 64: the
          // hand-typed 8 was the slop the hit-area contract ratchets down).
          hitSlop={HitSlop.around(Control.iconCompact)}
          accessibilityRole="button"
          accessibilityLabel={labels.retry}
          style={({ pressed }) => [
            styles.retry,
            { borderColor: colors.border },
            pressed && { opacity: 0.6 },
          ]}
        >
          <Text
            style={{
              color: colors.textPrimary,
              fontSize: TypographyV2.meta.size,
              fontFamily: TypographyV2.meta.fontFamily,
            }}
            maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          >
            {labels.retry}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (!labels.end) return null;

  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <View style={[styles.rule, { backgroundColor: colors.border }]} />
      <Text style={metaText(colors)} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {labels.end}
      </Text>
    </View>
  );
}

function metaText(colors: ThemeColors) {
  return {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  };
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    paddingVertical: Space.lg,
    gap: Space.sm,
  },
  rule: {
    width: 40,
    height: StyleSheet.hairlineWidth,
  },
  retry: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.sm,
  },
});
