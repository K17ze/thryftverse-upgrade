import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius, LetterSpacing } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

type AuctionState = 'live' | 'upcoming' | 'ended' | 'cancelled' | 'settled';

interface Props {
  state: AuctionState;
  compact?: boolean;
}

function getConfig(colors: ReturnType<typeof useAppTheme>['colors']): Record<AuctionState, { label: string; bg: string; fg: string; dot?: boolean; icon?: keyof typeof Ionicons.glyphMap }> {
  // The tint is painted from the *fill* role; the word is painted from the
  // readable *Text* role. `danger`/`success` are fills — as label ink they
  // measure 2.07:1 and 2.04:1 on their own tints in dark mode, and in light
  // mode `dangerText` equals `danger`, so the fill was only ever safe there by
  // coincidence (color.md CO-1/CO-3). The tint keeps the fill token.
  return {
    live: { label: 'LIVE', bg: colors.dangerSubtle, fg: colors.dangerText, dot: true },
    upcoming: { label: 'UPCOMING', bg: colors.borderSubtle, fg: colors.textSecondary, icon: 'time-outline' },
    // Every terminal state carries its own silhouette — ended/cancelled/
    // settled must not be distinguishable by tint and word alone.
    ended: { label: 'ENDED', bg: colors.borderSubtle, fg: colors.textMuted, icon: 'stop-circle-outline' },
    cancelled: { label: 'CANCELLED', bg: colors.dangerSubtle, fg: colors.dangerText, icon: 'close-circle-outline' },
    settled: { label: 'SETTLED', bg: colors.successSubtle, fg: colors.successText, icon: 'checkmark-circle-outline' },
  };
}

export function AuctionStateBadge({ state, compact }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const CONFIG = getConfig(colors);
  const cfg = CONFIG[state] ?? CONFIG.ended;
  const size = compact ? IconSize.sm : IconSize.md;
  return (
    <View
      style={[styles.badge, { backgroundColor: cfg.bg, paddingHorizontal: compact ? Space.sm : Space.md }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Auction status: ${cfg.label}`}
    >
      {cfg.dot && <View style={[styles.dot, { width: compact ? 5 : 6, height: compact ? 5 : 6 }]} />}
      {cfg.icon && <AppIcon name={cfg.icon} size={size} color={cfg.fg} decorative />}
      <Text style={[styles.label, { color: cfg.fg, fontSize: TypographyV2.meta.size }]}>{cfg.label}</Text>
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
  },
  dot: {
    borderRadius: Radius.full,
    backgroundColor: colors.danger,
  },
  label: {
    // The state word is uppercase by design ("LIVE", "ENDED") — uppercase
    // chrome gets the measured caps band, not a hand-typed px value.
    fontFamily: TypographyV2.display.fontFamily,
    letterSpacing: LetterSpacing.caps,
  },
});
