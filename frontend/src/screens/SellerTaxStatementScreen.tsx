/**
 * SellerTaxStatementScreen — the seller's annual tax-year money statement
 * (commerce leg).
 *
 * The co-own statements screen is the grammar model and stays a separate
 * document: co-own legs never appear here. This surface reads
 * GET /users/me/tax-summary — the seller's own ledger tape over the
 * ukTaxYearPeriod London interval — and states the figures it gets, nothing
 * more. No thresholds, no advice, no fabricated number: a year with no rows
 * renders an honest empty statement, and a payout fee the backend declared
 * unknown renders no fee line at all.
 *
 * The year picker lists the years the backend states with real activity
 * (newest first); the free-text field remains for a year beyond the capped
 * list, validated against the same grammar the backend binds.
 */
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useToast } from '../context/ToastContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import { fetchSellerTaxSummary, shareSellerTaxSummaryCsv, type SellerTaxSummary } from '../services/taxSummary';
import { formatCoOwnGbp } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import { ChromeGeometry, Control, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function SellerTaxStatementScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('taxStatement');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [taxYear, setTaxYear] = React.useState('');
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [statement, setStatement] = React.useState<SellerTaxSummary | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const load = React.useCallback(async (year?: string) => {
    const requested = year ?? taxYear;
    if (requested && !/^\d{4}-\d{4}$/.test(requested)) {
      setFieldError(t('taxYearInvalid'));
      setLoadError(null);
      return;
    }
    setFieldError(null);
    setLoading(true);
    setLoadError(null);
    try {
      setStatement(await fetchSellerTaxSummary(requested || undefined));
    } catch (cause) {
      setStatement(null);
      setLoadError(parseApiError(cause, t('loadError')).message);
    } finally {
      setLoading(false);
    }
  }, [taxYear, t]);

  // The statement opens on the current tax year — the backend states which
  // one that is; the screen never guesses it from the phone's clock.
  React.useEffect(() => {
    void load('');
    // Mount-only: the picker drives subsequent loads explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const download = React.useCallback(async () => {
    if (!statement) return;
    try {
      await shareSellerTaxSummaryCsv(statement);
    } catch (cause) {
      show(parseApiError(cause, t('exportError')).message, 'error');
    }
  }, [statement, show, t]);

  const summary = statement?.summary;
  const hasActivity = summary != null && (
    summary.grossSaleProceedsGbpMinor > 0
    || summary.refundsNetGbpMinor > 0
    || summary.platformFeesGbpMinor > 0
    || summary.shippingFeesCollectedGbpMinor > 0
    || summary.shippingFeesPaidGbpMinor > 0
    || (summary.payoutFeesGbpMinor ?? 0) > 0
    || summary.payoutsPaidGbpMinor > 0
    || summary.netToWalletGbpMinor !== 0
  );

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <OfflineBanner onRetry={() => void load()} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}
      >
        {/* ── Years with activity — the backend's real years, newest first ──
            Only the years the document would actually contain. Absent years
            are absent here too; the free-text field below still accepts a
            year beyond the capped list. */}
        {statement && statement.years.length > 0 ? (
          <View style={styles.yearsBlock}>
            <Text style={[styles.yearsLabel, { color: colors.textMuted }]}>
              {t('yearsWithActivity')}
              {statement.yearsTruncated ? ` · ${t('yearsTruncated')}` : ''}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.yearsRow}
            >
              {statement.years.map((year) => {
                const selected = statement.taxYear === year;
                return (
                  <Text
                    key={year}
                    accessibilityRole="button"
                    accessibilityLabel={t('yearOption', { year })}
                    accessibilityState={{ selected }}
                    style={[
                      styles.yearChip,
                      {
                        color: selected ? colors.brand : colors.textSecondary,
                        borderColor: selected ? colors.brand : colors.border,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderRadius: Radius.md,
                      },
                    ]}
                    onPress={() => {
                      setTaxYear(year);
                      void load(year);
                    }}
                  >
                    {year}
                  </Text>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        <AppInput
          label={t('taxYearLabel')}
          value={taxYear}
          onChangeText={(value) => { setTaxYear(value); setFieldError(null); }}
          placeholder={t('taxYearPlaceholder')}
          errorText={fieldError ?? undefined}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <AppButton
          title={loading ? t('loading') : t('load')}
          onPress={() => void load()}
          disabled={loading}
          loading={loading}
        />

        {loadError ? (
          <EmptyState
            icon="cloud-offline-outline"
            title={t('loadErrorTitle')}
            subtitle={loadError}
            ctaLabel={t('common:buttons.retry')}
            onCtaPress={() => void load()}
          />
        ) : statement ? (
          <View style={styles.statement}>
            <Text style={[styles.heading, { color: colors.textPrimary }]}>{statement.taxYear}</Text>
            <Text style={[styles.period, { color: colors.textMuted }]}>
              {t('period', {
                start: statement.startDate,
                end: statement.endDate,
                timezone: statement.timezone,
              })}
            </Text>

            {hasActivity && summary ? (
              <>
                <Summary label={t('grossSaleProceeds')} minor={summary.grossSaleProceedsGbpMinor} color={colors.textPrimary} />
                {summary.refundsNetGbpMinor > 0 ? (
                  <Summary label={t('refunds')} minor={summary.refundsNetGbpMinor} color={colors.textSecondary} />
                ) : null}
                {summary.platformFeesGbpMinor > 0 ? (
                  <Summary label={t('platformFees')} minor={summary.platformFeesGbpMinor} color={colors.textSecondary} />
                ) : null}
                {summary.shippingFeesCollectedGbpMinor > 0 ? (
                  <Summary label={t('shippingFeesCollected')} minor={summary.shippingFeesCollectedGbpMinor} color={colors.textSecondary} />
                ) : null}
                {summary.shippingFeesPaidGbpMinor > 0 ? (
                  <Summary label={t('shippingFeesPaid')} minor={summary.shippingFeesPaidGbpMinor} color={colors.textSecondary} />
                ) : null}
                {/* Fail-closed: an unstated fee (null) renders no line —
                    unknown is not £0.00. A stated zero renders nothing
                    either; a zero fee is the absence of a figure worth
                    stating. */}
                {summary.payoutFeesGbpMinor !== null && summary.payoutFeesGbpMinor > 0 ? (
                  <Summary label={t('payoutFees')} minor={summary.payoutFeesGbpMinor} color={colors.textSecondary} />
                ) : null}
                {summary.payoutsPaidGbpMinor > 0 ? (
                  <Summary label={t('payoutsPaid')} minor={summary.payoutsPaidGbpMinor} color={colors.textSecondary} />
                ) : null}
                {/* The dominant figure: what the year's trading nets. */}
                <Summary
                  label={t('netToWallet')}
                  minor={summary.netToWalletGbpMinor}
                  color={colors.textPrimary}
                  strong
                  valueColor={summary.netToWalletGbpMinor < 0 ? colors.dangerText : colors.textPrimary}
                />
              </>
            ) : (
              /* Honest empty document: zero rows state themselves as one
                 line, never as a table of zeros that reads like data. */
              <Text style={[styles.emptyDocument, { color: colors.textMuted }]}>
                {t('noActivity')}
              </Text>
            )}

            <AppButton title={t('downloadCsv')} onPress={() => void download()} />
            <Text style={[styles.generated, { color: colors.textMuted }]}>
              {t('generatedAt', {
                date: new Date(statement.generatedAt).toLocaleString(readerLocale()),
              })}
            </Text>
            <Text style={[styles.disclaimer, { color: colors.textMuted }]}>
              {t('notTaxAdvice')}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </FlagshipScreen>
  );
}

function Summary({ label, minor, color, valueColor, strong }: { label: string; minor: number; color: string; valueColor?: string; strong?: boolean }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const amount = formatCoOwnGbp(minor / 100);
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${amount}`}
      style={[styles.summary, { borderTopColor: colors.borderSubtle }]}
    >
      <Text style={[styles.summaryLabel, { color }]}>{label}</Text>
      <Text style={[styles.amount, strong && styles.amountStrong, { color: valueColor ?? color }]}>
        {amount}
      </Text>
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  content: { padding: Space.lg, paddingBottom: ChromeGeometry.screenBottomInset, gap: Space.md },
  yearsBlock: { gap: Space.sm },
  yearsLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  yearsRow: { gap: Space.sm, paddingVertical: Space.xxs },
  yearChip: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'],
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    // The chip family's visible box — the same grammar the filter-chip rail
    // declares, not a number of this screen's own.
    minHeight: Control.chrome,
    textAlignVertical: 'center',
  },
  statement: { marginTop: Space.md, gap: Space.sm },
  heading: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
  },
  period: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: -Space.xsSm,
  },
  emptyDocument: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    paddingVertical: Space.sm,
  },
  summary: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Space.sm, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: Space.md },
  summaryLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  amount: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  amountStrong: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
  },
  generated: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  disclaimer: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});