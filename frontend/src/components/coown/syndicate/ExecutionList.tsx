import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../../common/AppIcon';
import { useAppTheme } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Space } from '../../../theme/designTokens';
import type { Syndicate, SyndicateExecution } from '../../../services/marketApi';

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];
import { readerLocale } from '../../../utils/readerLocale';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

const KIND_ICON: Record<SyndicateExecution['kind'], keyof typeof Ionicons.glyphMap> = {
  contribution: 'cash-outline',
  purchase: 'cart-outline',
  refund: 'refresh-outline',
  note: 'information-circle-outline',
};

/** The pool's order history — contributions, executions and milestones,
 * newest first. One line per event, actors in plain text. */
export function ExecutionList({
  syndicate,
  formatGbp,
}: {
  syndicate: Syndicate;
  formatGbp: (valueGbp: number) => string;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const entries = [...syndicate.executions].sort((a, b) => b.at.localeCompare(a.at));

  if (entries.length === 0) {
    return (
      <Text style={[styles.empty, { color: colors.textSecondary }]}>
        {t('pools.executions.empty')}
      </Text>
    );
  }

  return (
    <View>
      {entries.map((e, index) => (
        <View
          key={e.id}
          style={[styles.row, index > 0 && { borderTopColor: colors.borderSubtle }]}
        >
          {/* Bare glyph, no container: a 32px tinted circle on every event
              row is chrome around an icon that already names the event.
              Optical: the glyph sits 2px down to align with the line's
              cap height. */}
          <View style={styles.kindGlyph}>
            <AppIcon name={KIND_ICON[e.kind] ?? 'information-circle-outline'} size="xs" color="textMuted" decorative />
          </View>
          <View style={styles.body}>
            {e.kind === 'contribution' ? (
              <Text style={[styles.line, { color: colors.textSecondary }]} numberOfLines={2}>
                <Text style={[styles.actor, { color: colors.textPrimary }]}>@{e.actorUsername}</Text>
                {t('pools.executions.committed')}
                <Text style={[styles.actor, { color: colors.textPrimary }]}>
                  {e.amountGbp != null ? formatGbp(e.amountGbp) : ''}
                </Text>
              </Text>
            ) : e.kind === 'purchase' ? (
              <Text style={[styles.line, { color: colors.textSecondary }]} numberOfLines={2}>
                <Text style={[styles.actor, { color: colors.textPrimary }]}>
                  {t('pools.executions.purchase')}{e.units != null ? t('pools.executions.purchaseUnits', { units: e.units }) : ''}
                </Text>
                {e.amountGbp != null ? t('pools.executions.purchaseFor', { amount: formatGbp(e.amountGbp) }) : ''}
              </Text>
            ) : e.kind === 'refund' ? (
              <Text style={[styles.line, { color: colors.textSecondary }]} numberOfLines={2}>
                <Text style={[styles.actor, { color: colors.textPrimary }]}>
                  {t('pools.executions.refund')}{e.actorUsername ? t('pools.executions.refundTo', { user: e.actorUsername }) : ''}
                </Text>
                {e.amountGbp != null ? t('pools.executions.refundAmount', { amount: formatGbp(e.amountGbp) }) : ''}
              </Text>
            ) : (
              <Text style={[styles.line, { color: colors.textPrimary }]} numberOfLines={2}>
                {e.note}
              </Text>
            )}
            <Text style={[styles.time, { color: colors.textMuted }]}>{formatTimeAgo(e.at, t)}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

function formatTimeAgo(iso: string, t: AppTFunction): string {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - at) / 1000));
  if (seconds < 60) return t('pools.executions.time.justNow');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('pools.executions.time.minutesAgo', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('pools.executions.time.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('pools.executions.time.daysAgo', { count: days });
  return new Date(iso).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' });
}

const styles = StyleSheet.create({
  empty: {
    paddingVertical: Space.md,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.smPlus,
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Optical: glyph aligned to the first line's cap height, not the row top.
  kindGlyph: {
    paddingTop: Space.xsSm,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: Space.xxs,
  },
  line: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  actor: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  time: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
});
