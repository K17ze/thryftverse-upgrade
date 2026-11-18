import React from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { AppSegmentControl } from '../components/ui/AppSegmentControl';
import { AppIcon } from '../components/common/AppIcon';
import { BottomSheet } from '../components/BottomSheet';
import { EmptyState } from '../components/EmptyState';
import { useToast } from '../context/ToastContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import { cancelCoOwnRecurringOrder, createCoOwnRecurringOrder, listCoOwnRecurringOrders, listCoOwnAssetsPage, type CoOwnRecurringOrder, type MarketCoOwnAsset } from '../services/marketApi';
import { formatFiatAmount } from '../utils/currency';
import { formatFullCount } from '../utils/numberFormat';
import { readerLocale } from '../utils/readerLocale';
import { Control, Radius, Space, Stroke } from '../theme/designTokens';
import { CoOwnRecurringOrderSkeleton } from '../components/coown/CoOwnSkeletons';
import { CoOwnOfflineBanner } from '../components/coown';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;
type Frequency = CoOwnRecurringOrder['frequency'];

const FREQUENCY_VALUES: readonly Frequency[] = ['weekly', 'biweekly', 'monthly'];

function formatUnitPrice(asset: MarketCoOwnAsset): string {
  return formatFiatAmount(asset.unitPriceGbp, 'GBP', 4);
}

export default function CoOwnRecurringScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const [orders, setOrders] = React.useState<CoOwnRecurringOrder[]>([]);
  const [assets, setAssets] = React.useState<MarketCoOwnAsset[]>([]);
  const [assetId, setAssetId] = React.useState('');
  const [units, setUnits] = React.useState('1');
  const [maxPrice, setMaxPrice] = React.useState('');
  const [frequency, setFrequency] = React.useState<Frequency>('weekly');
  const [busy, setBusy] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [marketQuery, setMarketQuery] = React.useState('');

  const frequencyLabel = React.useCallback(
    (value: Frequency) => String(t(`recurring.frequency.${value}`)),
    [t]
  );

  const refresh = React.useCallback(async () => {
    setBusy(true);
    try {
      const [existing, first] = await Promise.all([listCoOwnRecurringOrders(), listCoOwnAssetsPage({ limit: 200 })]);
      const all = [...first.items];
      const seen = new Set<string>(); let cursor = first.nextCursor;
      while (cursor) {
        if (seen.has(cursor)) throw new Error('Asset catalogue pagination did not advance');
        seen.add(cursor);
        const page = await listCoOwnAssetsPage({ limit: 200, cursor });
        all.push(...page.items); cursor = page.nextCursor;
      }
      setOrders(existing); setAssets(all); setAssetId((current) => current || all[0]?.id || '');
      setLoadError(null);
    } catch (error) {
      setLoadError(parseApiError(error, t('recurring.loadError')).message);
    }
    finally { setBusy(false); }
  }, [t]);
  useFocusEffect(React.useCallback(() => { void refresh(); }, [refresh]));

  const selectedAsset = React.useMemo(() => assets.find((asset) => asset.id === assetId) ?? null, [assets, assetId]);
  const filteredAssets = React.useMemo(() => {
    const query = marketQuery.trim().toLowerCase();
    if (!query) return assets;
    return assets.filter((asset) => asset.title.toLowerCase().includes(query));
  }, [assets, marketQuery]);

  const create = async () => {
    const amount = Number(units);
    if (!assetId || !Number.isInteger(amount) || amount < 1) { show(t('recurring.errorChooseMarketUnits'), 'error'); return; }
    const capGbp = maxPrice ? Number(maxPrice) : undefined;
    if (capGbp !== undefined && (!Number.isFinite(capGbp) || capGbp <= 0)) { show(t('recurring.errorPriceCap'), 'error'); return; }
    setBusy(true);
    try {
      await createCoOwnRecurringOrder({ assetId, unitsPerExecution: amount, frequency, maxPriceGbpMinor: capGbp == null ? undefined : Math.round(capGbp * 100) });
      await refresh();
      show(t('recurring.toastScheduled'), 'success');
    }
    catch (error) { show(parseApiError(error, t('recurring.toastScheduleError')).message, 'error'); }
    finally { setBusy(false); }
  };
  const cancel = async (id: string) => {
    setBusy(true);
    try { await cancelCoOwnRecurringOrder(id); await refresh(); }
    catch (error) { show(parseApiError(error, t('recurring.toastCancelError')).message, 'error'); }
    finally { setBusy(false); }
  };

  return <FlagshipScreen
    header={<FlagshipHeader title={t('recurring.title')} onBack={() => navigation.goBack()} />}
    scrollEnabled={false}
    contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
  >
    <CoOwnOfflineBanner isOffline={isOffline} />
    <ScrollView contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}>
      <View style={{ gap: Space.xs }}>
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>{t('recurring.marketLabel')}</Text>
        <Pressable
          onPress={() => { setMarketQuery(''); setPickerOpen(true); }}
          accessibilityRole="button"
          accessibilityLabel={selectedAsset ? t('recurring.marketA11y', { title: selectedAsset.title }) : t('recurring.chooseMarket')}
          style={({ pressed }) => [styles.marketField, { borderColor: colors.borderInteractive, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 }]}
        >
          <View style={styles.marketFieldBody}>
            {selectedAsset ? (
              <>
                <Text style={[styles.marketFieldTitle, { color: colors.textPrimary }]} numberOfLines={1}>{selectedAsset.title}</Text>
                <Text style={[styles.marketFieldMeta, { color: colors.textMuted }]} numberOfLines={1}>
                  {t('recurring.marketMeta', {
                    price: formatUnitPrice(selectedAsset),
                    available: formatFullCount(selectedAsset.availableUnits),
                  })}
                </Text>
              </>
            ) : (
              <Text style={[styles.marketFieldTitle, { color: colors.textMuted }]}>{t('recurring.chooseMarket')}</Text>
            )}
          </View>
          <AppIcon concept="chevron-down" size="sm" color="textMuted" decorative />
        </Pressable>
      </View>
      <AppInput label={t('recurring.unitsLabel')} value={units} onChangeText={setUnits} keyboardType="number-pad" />
      <AppInput label={t('recurring.maxPriceLabel')} value={maxPrice} onChangeText={setMaxPrice} keyboardType="decimal-pad" />
      <AppSegmentControl
        options={FREQUENCY_VALUES.map((value) => ({ label: frequencyLabel(value), value }))}
        value={frequency}
        onChange={setFrequency}
      />
      <AppButton title={t('recurring.schedule')} onPress={() => void create()} disabled={busy || !assetId} loading={busy} />
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('recurring.schedulesTitle')}</Text>
      {orders.map((order) => {
        const title = assets.find((asset) => asset.id === order.assetId)?.title ?? t('recurring.marketFallback');
        const failed = order.lastExecutionStatus === 'failed';
        const statusLabel = failed
          ? t('recurring.lastRunFailed')
          : order.active ? t('recurring.statusActive') : t('recurring.statusCancelled');
        const statusColor = failed ? colors.dangerText : order.active ? colors.textSecondary : colors.textMuted;
        const capText = order.maxPriceGbpMinor != null
          ? ` · ${String(t('recurring.priceCap', { price: formatFiatAmount(order.maxPriceGbpMinor / 100, 'GBP') }))}`
          : '';
        const metaLine = `${t('recurring.orderMeta', {
          units: String(order.unitsPerExecution),
          frequency: frequencyLabel(order.frequency),
          date: new Date(order.nextExecutionAt).toLocaleDateString(readerLocale()),
        })}${capText} · ${String(t('recurring.runs', { count: order.executionsCount }))}`;
        return (
          <View key={order.id} style={[styles.orderRow, { borderBottomColor: colors.borderSubtle }]}>
            <View style={styles.orderBody}>
              <View style={styles.orderTopLine}>
                <Text style={[styles.orderTitle, { color: colors.textPrimary }]} numberOfLines={1}>{title}</Text>
                <Text style={[styles.orderStatus, { color: statusColor }]} numberOfLines={1}>{statusLabel}</Text>
              </View>
              <Text style={[styles.orderMeta, { color: colors.textMuted }]} numberOfLines={1}>{metaLine}</Text>
            </View>
            {order.active && (
              <Pressable
                onPress={() => void cancel(order.id)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={t('recurring.cancelScheduleA11y', { title })}
                style={({ pressed }) => [styles.cancelBtn, { opacity: pressed || busy ? 0.6 : 1 }]}
              >
                <Text style={[styles.cancelLabel, { color: colors.textSecondary }]}>{t('recurring.cancelSchedule')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}
      {loadError && orders.length === 0 && !busy ? (
        <EmptyState
          icon="cloud-offline-outline"
          title={t('recurring.loadErrorTitle')}
          subtitle={loadError}
          ctaLabel={t('common:buttons.retry')}
          onCtaPress={() => void refresh()}
        />
      ) : null}
      {!busy && !loadError && orders.length === 0 && <Text style={{ color: colors.textMuted }}>{t('recurring.empty')}</Text>}
      {busy && orders.length === 0 && <CoOwnRecurringOrderSkeleton />}
    </ScrollView>

    <BottomSheet visible={pickerOpen} onDismiss={() => setPickerOpen(false)} snapPoint={0.7} scrollable={false}>
      <View style={styles.pickerContent}>
        <Text style={[styles.pickerTitle, { color: colors.textPrimary }]}>{t('recurring.chooseMarket')}</Text>
        <AppInput
          label={t('recurring.searchLabel')}
          value={marketQuery}
          onChangeText={setMarketQuery}
          placeholder={t('recurring.searchPlaceholder')}
          containerStyle={{ marginBottom: Space.sm }}
        />
        <FlatList
          data={filteredAssets}
          keyExtractor={(asset) => asset.id}
          style={styles.pickerList}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[styles.pickerEmpty, { color: colors.textMuted }]}>
              {assets.length === 0 ? t('recurring.pickerEmpty') : t('recurring.pickerNoMatch')}
            </Text>
          }
          renderItem={({ item }) => {
            const selected = item.id === assetId;
            return (
              <Pressable
                onPress={() => { setAssetId(item.id); setPickerOpen(false); }}
                accessibilityRole="button"
                accessibilityLabel={t('recurring.pickerRowA11y', {
                  title: item.title,
                  price: formatUnitPrice(item),
                  available: formatFullCount(item.availableUnits),
                })}
                accessibilityState={{ selected }}
                style={({ pressed }) => [styles.pickerRow, { borderBottomColor: colors.borderSubtle, opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={styles.pickerRowBody}>
                  <Text style={[styles.pickerRowTitle, { color: colors.textPrimary }]} numberOfLines={1}>{item.title}</Text>
                  <Text style={[styles.pickerRowMeta, { color: colors.textMuted }]} numberOfLines={1}>
                    {t('recurring.marketMeta', {
                      price: formatUnitPrice(item),
                      available: formatFullCount(item.availableUnits),
                    })}
                  </Text>
                </View>
                {selected ? <AppIcon concept="check" size="sm" color="brand" decorative /> : null}
              </Pressable>
            );
          }}
        />
      </View>
    </BottomSheet>
  </FlagshipScreen>;
}

const styles = StyleSheet.create({
  content: { padding: Space.lg, gap: Space.md },
  sectionTitle: { ...TypographyV2.sectionTitle, marginTop: Space.md },
  fieldLabel: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing,
    marginBottom: Space.xsSm,
  },
  marketField: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  marketFieldBody: { flex: 1, minWidth: 0, gap: Space.xxs },
  marketFieldTitle: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, fontFamily: TypographyV2.bodyStrong.fontFamily },
  marketFieldMeta: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily, fontVariant: ['tabular-nums'] },
  // Schedules — flat ledger rows, hairline-separated, two text lines each.
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  orderBody: { flex: 1, minWidth: 0, gap: Space.xxs },
  orderTopLine: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
  orderTitle: {
    flexShrink: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  orderStatus: {
    flexShrink: 0,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  orderMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  cancelBtn: {
    minHeight: Control.row,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.xs,
  },
  cancelLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  pickerContent: { paddingBottom: Space.lg, flex: 1 },
  pickerTitle: { fontSize: TypographyV2.sectionTitle.size, lineHeight: TypographyV2.sectionTitle.lineHeight, fontFamily: TypographyV2.sectionTitle.fontFamily, marginBottom: Space.sm },
  pickerList: { flex: 1 },
  pickerEmpty: { paddingVertical: Space.xl, textAlign: 'center', fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, fontFamily: TypographyV2.body.fontFamily },
  pickerRow: {
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pickerRowBody: { flex: 1, minWidth: 0, gap: Space.xxs },
  pickerRowTitle: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, fontFamily: TypographyV2.bodyStrong.fontFamily },
  pickerRowMeta: { fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight, fontFamily: TypographyV2.meta.fontFamily, fontVariant: ['tabular-nums'] },
});
