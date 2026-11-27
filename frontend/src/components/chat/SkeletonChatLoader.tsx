import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { ShimmerSweepOverlay, useShimmerSweep } from '../flagship/skeleton/shimmerSweep';
import type { SharedValue } from 'react-native-reanimated';

// Deterministic bubble-width fractions so the skeleton layout does not jump
// between renders. Matches the maxWidth: '78%' constraint in MessageBubble.
const BUBBLE_FRACTIONS = [0.62, 0.44, 0.7, 0.38, 0.55, 0.48, 0.66, 0.42];

/**
 * ShimmerBar — a single skeleton block with the shared directional sweep
 * (`flagship/skeleton/shimmerSweep.tsx`, UX-polish audit P1-2). All bars in
 * one loader share a single `useShimmerSweep` clock so the whole list sweeps
 * in sync — the same cadence FlagshipState's LoadingShimmer and every
 * SkeletonBlock now use.
 */
function ShimmerBar({
  width,
  height = 14,
  style,
  color,
  progress,
}: {
  width: number | string;
  height?: number;
  style?: any;
  color: string;
  progress: SharedValue<number>;
}) {
  return (
    <View
      style={[
        { backgroundColor: color, borderRadius: Radius.sm, overflow: 'hidden' },
        { width, height },
        style,
      ]}
    >
      <ShimmerSweepOverlay progress={progress} />
    </View>
  );
}

export function SkeletonChatLoader({ count = 8 }: { count?: number }) {
  const { colors } = useAppTheme();
  const { width: screenWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { progress } = useShimmerSweep(reducedMotion);

  const barColor = colors.border;

  return (
    <View style={styles.container}>
      {/* Date-divider placeholder. The real list opens with a centered date
          separator (ChatMessageItem:dateWrap); without it the loader's first
          row lands where the divider should be and the list visibly jumps
          when data arrives. Same hairline-stroke grammar as the live divider. */}
      <View style={styles.dateWrap} pointerEvents="none" accessible={false}>
        <ShimmerBar
          width={72 + Space.smPlus * 2}
          // Derived from ChatMessageItem's datePill: meta line box + its
          // vertical padding + hairline border, so loading and live rows
          // occupy the same height instead of shifting on arrival.
          height={TypographyV2.meta.lineHeight + Space.xxs * 2 + 1}
          style={[styles.dateBar, { borderColor: colors.border }]}
          color={barColor}
          progress={progress}
        />
      </View>

      {Array.from({ length: count }).map((_, index) => {
        const isMe = index % 3 === 0;
        // Show a sender label on some non-me messages to match group-chat
        // layout where MessageBubble renders senderLabel above the bubble.
        const showSender = !isMe && index % 5 === 2;
        const bubbleWidth = screenWidth * BUBBLE_FRACTIONS[index % BUBBLE_FRACTIONS.length];

        return (
          <View
            key={index}
            style={[
              styles.row,
              isMe && styles.rowRight,
            ]}
          >
            {!isMe && (
              <View style={styles.avatar}>
                <ShimmerBar
                  width={28}
                  height={28}
                  style={{ borderRadius: Radius.full }}
                  color={colors.surfaceAlt}
                  progress={progress}
                />
              </View>
            )}

            <View style={styles.bubbleColumn}>
              {showSender && (
                <ShimmerBar
                  width={80}
                  height={TypographyV2.meta.size}
                  style={styles.senderName}
                  color={barColor}
                  progress={progress}
                />
              )}

              <View
                style={[
                  styles.bubble,
                  isMe ? styles.bubbleMe : styles.bubbleThem,
                  isMe
                    ? { backgroundColor: colors.brand }
                    : { backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle },
                ]}
              >
                <ShimmerBar
                  width="100%"
                  height={12}
                  color={isMe ? colors.onBrandSubtle : barColor}
                  progress={progress}
                />
                <ShimmerBar
                  width="60%"
                  height={12}
                  style={{ marginTop: Space.xs }}
                  color={isMe ? colors.onBrandSubtle : barColor}
                  progress={progress}
                />
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  // Mirrors ChatMessageItem's centered date separator so the skeleton's
  // first row occupies the same space as the live list's first row.
  dateWrap: {
    alignItems: 'center',
    marginVertical: Space.md,
    alignSelf: 'center' },
  dateBar: {
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent' },
  // Matches MessageBubble row: flexDirection row, alignItems flex-end, gap Space.sm.
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.sm,
    marginVertical: Space.xs },
  // Matches MessageBubble rowRight: flexDirection row-reverse.
  rowRight: {
    flexDirection: 'row-reverse' },
  // Matches MessageBubble avatar: 28x28, borderRadius full, marginBottom Space.xs.
  avatar: {
    marginBottom: Space.xs },
  // Matches MessageBubble bubbleColumn: maxWidth 78%, gap 3.
  bubbleColumn: {
    maxWidth: '78%',
    gap: Space.xs },
  // Matches MessageBubble senderName: marginLeft Space.xs, marginBottom 2.
  senderName: {
    marginLeft: Space.xs,
    marginBottom: Space.xxs },
  // Matches MessageBubble's capsule body. The tail corner is applied per
  // side so the loader's row has the same silhouette as the live bubble
  // instead of a generic rounded rectangle.
  bubble: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.sm,
    gap: Space.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent' },
  bubbleMe: {
    borderTopLeftRadius: Radius.chat,
    borderTopRightRadius: Radius.chat,
    borderBottomLeftRadius: Radius.chat,
    borderBottomRightRadius: Radius.sm },
  bubbleThem: {
    borderTopLeftRadius: Radius.chat,
    borderTopRightRadius: Radius.chat,
    borderBottomLeftRadius: Radius.sm,
    borderBottomRightRadius: Radius.chat } });
