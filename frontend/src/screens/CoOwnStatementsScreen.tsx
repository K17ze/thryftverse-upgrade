import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { useToast } from '../context/ToastContext';
import { fetchCoOwnTaxDocument, shareCoOwnTaxDocument, type CoOwnTaxDocument } from '../services/coOwnStatements';
import { formatCoOwnGbp } from '../utils/currency';
import { readerLocale } from '../utils/readerLocale';
import { ChromeGeometry, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function CoOwnStatementsScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const [taxYear, setTaxYear] = React.useState('');
  const [statement, setStatement] = React.useState<CoOwnTaxDocument | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    if (taxYear && !/^\d{4}-\d{4}$/.test(taxYear)) {
      setError('Enter a UK tax year such as 2025-2026');
      return;
    }
    setLoading(true);
    setError('');
    try { setStatement(await fetchCoOwnTaxDocument(taxYear || undefined)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load statement'); }
    finally { setLoading(false); }
  }, [taxYear]);

  const download = React.useCallback(async () => {
    if (!statement) return;
    try { await shareCoOwnTaxDocument(statement); }
    catch (cause) { show(cause instanceof Error ? cause.message : 'Could not export statement', 'error'); }
  }, [statement, show]);

  return (
    <FlagshipScreen header={<FlagshipHeader title="Co-Own statements" subtitle="Annual GBP activity" onBack={() => navigation.goBack()} />}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}>
        <Text style={[styles.intro, { color: colors.textSecondary }]}>UK tax years run from 6 April through 5 April. The statement includes settled trades and distributions.</Text>
        <TextInput value={taxYear} onChangeText={setTaxYear} placeholder="Tax year (optional, e.g. 2025-2026)" placeholderTextColor={colors.textMuted} autoCapitalize="none" accessibilityLabel="Tax year" style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]} />
        <AppButton title={loading ? 'Loading statement…' : 'Load statement'} onPress={() => void load()} disabled={loading} loading={loading} />
        {loading && <ActivityIndicator color={colors.brand} style={styles.spinner} />}
        {!!error && <Text accessibilityRole="alert" style={{ color: colors.dangerText }}>{error}</Text>}
        {statement && <View style={styles.statement}>
          <Text style={[styles.heading, { color: colors.textPrimary }]}>{statement.taxYear}</Text>
          <Text style={{ color: colors.textMuted }}>{statement.startDate} to {statement.endDate} (end exclusive, {statement.timezone})</Text>
          <Summary label="Purchases" minor={statement.summary.totalPurchasesGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
          {(statement.summary.totalPurchaseFeesGbpMinor ?? 0) > 0 ? (
            <Summary label="Purchase fees" minor={statement.summary.totalPurchaseFeesGbpMinor ?? 0} color={colors.textSecondary} borderColor={colors.borderSubtle} />
          ) : null}
          <Summary label="Sales" minor={statement.summary.totalSalesGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
          {(statement.summary.totalSaleFeesGbpMinor ?? 0) > 0 ? (
            <Summary label="Sale fees" minor={statement.summary.totalSaleFeesGbpMinor ?? 0} color={colors.textSecondary} borderColor={colors.borderSubtle} />
          ) : null}
          <Summary label="Distributions" minor={statement.summary.totalDistributionsGbpMinor} color={colors.textPrimary} borderColor={colors.borderSubtle} />
          {(statement.summary.totalReinvestFailedGbpMinor ?? 0) > 0 ? (
            <Summary label="Reinvest failed — retained, not credited" minor={statement.summary.totalReinvestFailedGbpMinor ?? 0} color={colors.dangerText} borderColor={colors.borderSubtle} />
          ) : null}
          {/* Realised P&L is a direction, so its sign carries the state
              colour — the same coownUp/coownDown pair every other P&L
              surface uses. Zero stays neutral. */}
          <Summary
            label="Realised P&L"
            minor={statement.summary.realizedPnlGbpMinor}
            color={colors.textPrimary}
            borderColor={colors.borderSubtle}
            valueColor={statement.summary.realizedPnlGbpMinor > 0
              ? colors.coownUp
              : statement.summary.realizedPnlGbpMinor < 0
                ? colors.coownDown
                : colors.textPrimary}
          />
          <AppButton title="Download / share CSV" onPress={() => void download()} />
          <Text style={{ color: colors.textMuted }}>Generated {new Date(statement.generatedAt).toLocaleString(readerLocale())}</Text>
        </View>}
      </ScrollView>
    </FlagshipScreen>
  );
}

function Summary({ label, minor, color, valueColor, borderColor }: { label: string; minor: number; color: string; valueColor?: string; borderColor?: string }) {
  return <View style={[styles.summary, borderColor ? { borderTopColor: borderColor } : null]}><Text style={{ color }}>{label}</Text><Text style={[styles.amount, { color: valueColor ?? color }]}>{formatCoOwnGbp(minor / 100)}</Text></View>;
}

const styles = StyleSheet.create({
  content: { padding: Space.lg, paddingBottom: ChromeGeometry.screenBottomInset, gap: Space.md },
  intro: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight },
  input: { borderWidth: Stroke.standard, borderRadius: Radius.md, padding: Space.md, fontSize: TypographyV2.body.size },
  spinner: { marginVertical: Space.md },
  statement: { marginTop: Space.md, gap: Space.sm },
  heading: { fontSize: TypographyV2.sectionTitle.size, lineHeight: TypographyV2.sectionTitle.lineHeight, fontWeight: '700' },
  summary: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Space.sm, flexDirection: 'row', justifyContent: 'space-between' },
  amount: { fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, fontVariant: ['tabular-nums'], fontWeight: '600' },
});
