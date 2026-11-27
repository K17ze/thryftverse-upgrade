/**
 * CoOwnMarketStatusStrip — the single source of truth for market
 * microstructure state on AssetDetail + Trade.
 *
 * One row, height ExchangeLayout.statusStripHeight. Dot from MARKET_COLORS,
 * label, countdown (factual, not gamified), disclosure version chip.
 * States are distinguishable by shape + label + dot, not colour alone.
 *
 * See docs/coown/flagship-exchange-upgrade/04 §A1 + 03 §2.4.
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { ExchangeLayout, HitSlop, LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { MARKET_COLORS, type CoOwnMarketMode } from '../../constants/colors';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { MARKET_MODE_KEYS } from './marketSessionState';

export interface CoOwnMarketStatusStripProps {
  mode: CoOwnMarketMode;
  sessionLabel: string;
  countdownSeconds?: number | null;
  haltReason?: string;
  nextSessionAt?: string;
  disclosureVersion?: string;
  onOpenRights?: () => void;
  /** Whether market data is stale (dataAgeSeconds > stalenessThresholdSeconds). */
  dataStale?: boolean;
  /** Age label for stale data (e.g. "3m ago"). */
  dataStaleAgeLabel?: string;
}

/** Format countdown seconds as "Hh Mm" or "Mm Ss" — factual, not gamified. */
function formatCountdown(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

/** Venue mode labels resolve through the shared market-session vocabulary
 *  (`coOwn.market.mode*`). This strip is documented as the canonical market
 *  state row, so it names the modes the same way every other market surface
 *  is meant to — one vocabulary, not a private map that can drift from it. */

export function CoOwnMarketStatusStrip({
  mode,
  sessionLabel,
  countdownSeconds,
  haltReason,
  nextSessionAt,
  disclosureVersion,
  onOpenRights,
  dataStale,
  dataStaleAgeLabel,
}: CoOwnMarketStatusStripProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const marketColor = MARKET_COLORS[mode === 'call_auction' ? 'auction' : mode];
  const modeLabel = t(MARKET_MODE_KEYS[mode]);
  const [remaining, setRemaining] = useState(countdownSeconds ?? null);

  // Tick countdown once per second — factual, no pulse animation.
  useEffect(() => {
    if (countdownSeconds == null || countdownSeconds <= 0) {
      setRemaining(null);
      return;
    }
    setRemaining(countdownSeconds);
    const interval = setInterval(() => {
      setRemaining((prev) => {
        if (prev == null || prev <= 1) {
          clearInterval(interval);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [countdownSeconds]);

  // Build the subtitle based on mode
  let subtitle = sessionLabel;
  if (mode === 'halted' && haltReason) {
    subtitle = haltReason;
  } else if (mode === 'closed' && nextSessionAt) {
    subtitle = t('market.nextSessionAt', { date: nextSessionAt });
  }

  // Diamond shape for auction/rfq, circle for others
  const isDiamond = marketColor.shape === 'diamond';

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surface, borderBottomColor: colors.border },
      ]}
      accessibilityRole="header"
      accessibilityLabel={
        remaining != null
          ? t('market.statusCountdownA11y', { mode: modeLabel, detail: subtitle, countdown: formatCountdown(remaining) })
          : t('market.statusA11y', { mode: modeLabel, detail: subtitle })
      }
      accessibilityLiveRegion="polite"
    >
      {/* Status dot — shape differentiator for accessibility */}
      <View
        style={[
          styles.dot,
          isDiamond ? styles.dotDiamond : styles.dotCircle,
          { backgroundColor: marketColor.dot },
        ]}
      />

      {/* Mode label */}
      <Text style={[styles.modeLabel, { color: colors.textPrimary }]}>
        {modeLabel}
      </Text>

      {/* Separator */}
      <Text style={[styles.separator, { color: colors.textMuted }]}>·</Text>

      {/* Session info */}
      <Text
        style={[styles.sessionLabel, { color: colors.textSecondary }]}
        numberOfLines={1}
      >
        {subtitle}
      </Text>

      {/* Countdown — factual, right-aligned */}
      {remaining != null && remaining > 0 && (
        <Text style={[styles.countdown, { color: colors.textSecondary }]}>
          {formatCountdown(remaining)}
        </Text>
      )}

      {/* Disclosure version chip — tap to open rights sheet */}
      {disclosureVersion && (
        <PressableChip
          label={disclosureVersion}
          onPress={onOpenRights}
          colors={colors}
        />
      )}

      {/* Data stale badge — shown when dataAgeSeconds > stalenessThresholdSeconds */}
      {dataStale && (
        <View
          style={[styles.staleBadge, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}
          accessibilityLabel={
            dataStaleAgeLabel
              ? t('market.dataStaleA11y', { age: dataStaleAgeLabel })
              : t('market.dataStaleBadge')
          }
        >
          <AppIcon concept="pending" size="micro" color="warningText" decorative />
          <Text style={[styles.staleBadgeText, { color: colors.warningText }]} numberOfLines={1}>
            {dataStaleAgeLabel
              ? t('market.dataStaleBadgeWithAge', { age: dataStaleAgeLabel })
              : t('market.dataStaleBadge')}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Small tappable chip for the disclosure version. */
function PressableChip({
  label,
  onPress,
  colors,
}: {
  label: string;
  onPress?: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  if (!onPress) {
    return (
      <View style={[styles.chip, { backgroundColor: colors.surfaceAlt }]}>
        <Text style={[styles.chipText, { color: colors.textMuted }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    );
  }

  return (
    <Pressable
      style={[styles.chip, { backgroundColor: colors.surfaceAlt }]}
      accessibilityRole="button"
      accessibilityLabel={`Rights version ${label}. Tap to view.`}
      onPress={onPress}
      hitSlop={HitSlop.around(10)}
    >
      <Text style={[styles.chipText, { color: colors.textSecondary }]} numberOfLines={1}>
        {label}
      </Text>
      <AppIcon concept="chevron-right" size="micro" color="textMuted" decorative />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    height: ExchangeLayout.statusStripHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    gap: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dot: {
    width: 8,
    height: 8,
  },
  dotCircle: {
    borderRadius: Radius.sm,
  },
  dotDiamond: {
    transform: [{ rotate: '45deg' }],
  },
  modeLabel: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
  },
  separator: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  staleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  staleBadgeText: {
    fontSize: TypographyV2.meta.size - 1,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  sessionLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  countdown: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  chipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});

export default CoOwnMarketStatusStrip;
