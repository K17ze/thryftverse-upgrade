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
import { useToast } from '../context/ToastContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { CoOwnOfflineBanner } from '../components/coown';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import { fetchCoOwnTaxDocument, shareCoOwnTaxDocument, type CoOwnTaxDocument } from '../services/coOwnStatements';
import { formatCoOwnGbp } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import { ChromeGeometry, Control, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function CoOwnStatementsScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [taxYear, setTaxYear] = React.useState('');
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [statement, setStatement] = React.useState<CoOwnTaxDocument | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // An explicit year (the picker) supersedes the text field; the field
  // remains for a year beyond the capped list.
  const load = React.useCallback(async (year?: string) => {
    const requested = year ?? taxYear;
    if (requested && !/^\d{4}-\d{4}$/.test(requested)) {
      setFieldError(t('statements.taxYearInvalid'));
      setLoadError(null);
      return;
    }
    setFieldError(null);
    setLoading(true);
    setLoadError(null);
    try {
      setStatement(await fetchCoOwnTaxDocument(requested || undefined));
    } catch (cause) {
      setStatement(null);
      setLoadError(parseApiError(cause, t('statements.loadError')).message);
    } finally {
      setLoading(false);
    }
  }, [taxYear, t]);

  const download = React.useCallback(async () => {
    if (!statement) return;
    try {
      await shareCoOwnTaxDocument(statement);
    } catch (cause) {
      show(parseApiError(cause, t('statements.exportError')).message, 'error');
    }
  }, [statement, show, t]);

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('statements.title')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <CoOwnOfflineBanner isOffline={isOffline} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}
      >
        {/* Years with activity — the backend's real years, newest first.
            The free-text field below remains for a year beyond the capped
            list; the chips only ever name years the document would contain. */}
        {statement && statement.years && statement.years.length > 0 ? (
          <View style={styles.yearsBlock}>
            <Text style={[styles.yearsLabel, { color: colors.textMuted }]}>
              {t('statements.yearsLabel')}
              {statement.yearsTruncated ? ` · ${t('statements.yearsTruncated')}` : ''}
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
          label={t('statements.taxYearLabel')}
          value={taxYear}
          onChangeText={(value) => { setTaxYear(value); setFieldError(null); }}
          placeholder={t('statements.taxYearPlaceholder')}
          errorText={fieldError ?? undefined}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <AppButton
          title={loading ? t('statements.loading') : t('statements.load')}
          onPress={() => void load()}
          disabled={loading}
          loading={loading}
        />
        {loadError ? (
          <EmptyState
            icon="cloud-offline-outline"
            title={t('statements.loadErrorTitle')}
            subtitle={loadError}
            ctaLabel={t('common:buttons.retry')}
            onCtaPress={() => void load()}
          />
        ) : statement ? (
          <View style={styles.statement}>
            <Text style={[styles.heading, { color: colors.textPrimary }]}>{statement.taxYear}</Text>
            <Text style={[styles.period, { color: colors.textMuted }]}>
              {t('statements.period', {
                start: statement.startDate,
                end: statement.endDate,
                timezone: statement.timezone,
              })}
            </Text>
            <Summary label={t('statements.purchases')} minor={statement.summary.totalPurchasesGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
            {(statement.summary.totalPurchaseFeesGbpMinor ?? 0) > 0 ? (
              <Summary label={t('statements.purchaseFees')} minor={statement.summary.totalPurchaseFeesGbpMinor ?? 0} color={colors.textSecondary} borderColor={colors.borderSubtle} />
            ) : null}
            <Summary label={t('statements.sales')} minor={statement.summary.totalSalesGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
            {(statement.summary.totalSaleFeesGbpMinor ?? 0) > 0 ? (
              <Summary label={t('statements.saleFees')} minor={statement.summary.totalSaleFeesGbpMinor ?? 0} color={colors.textSecondary} borderColor={colors.borderSubtle} />
            ) : null}
            <Summary label={t('statements.distributions')} minor={statement.summary.totalDistributionsGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
            {(statement.summary.totalReinvestFailedGbpMinor ?? 0) > 0 ? (
              <Summary label={t('statements.reinvestFailed')} minor={statement.summary.totalReinvestFailedGbpMinor ?? 0} color={colors.dangerText} borderColor={colors.borderSubtle} />
            ) : null}
            {/* Realised P&L is a direction, so its sign carries the state
                colour — the same coownUp/coownDown pair every other P&L
                surface uses. Zero stays neutral. */}
            <Summary
              label={t('statements.realizedPnl')}
              minor={statement.summary.realizedPnlGbpMinor}
              color={colors.textPrimary}
              borderColor={colors.borderSubtle}
              valueColor={statement.summary.realizedPnlGbpMinor > 0
                ? colors.coownUp
                : statement.summary.realizedPnlGbpMinor < 0
                  ? colors.coownDown
                  : colors.textPrimary}
            />
            <AppButton title={t('statements.downloadCsv')} onPress={() => void download()} />
            <Text style={[styles.generated, { color: colors.textMuted }]}>
              {t('statements.generatedAt', {
                date: new Date(statement.generatedAt).toLocaleString(readerLocale()),
              })}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </FlagshipScreen>
  );
}

function Summary({ label, minor, color, valueColor, borderColor }: { label: string; minor: number; color: string; valueColor?: string; borderColor?: string }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.summary, borderColor ? { borderTopColor: borderColor } : null]}>
      <Text style={[styles.summaryLabel, { color }]}>{label}</Text>
      <Text style={[styles.amount, { color: valueColor ?? color }]}>{formatCoOwnGbp(minor / 100)}</Text>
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
  generated: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
