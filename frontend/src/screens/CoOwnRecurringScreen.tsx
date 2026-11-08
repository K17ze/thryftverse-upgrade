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
import { useToast } from '../context/ToastContext';
import { cancelCoOwnRecurringOrder, createCoOwnRecurringOrder, listCoOwnRecurringOrders, listCoOwnAssetsPage, type CoOwnRecurringOrder, type MarketCoOwnAsset } from '../services/marketApi';
import { formatFiatAmount } from '../utils/currency';
import { formatFullCount } from '../utils/numberFormat';
import { readerLocale } from '../utils/readerLocale';
import { Control, Radius, Space, Stroke } from '../theme/designTokens';
import { CoOwnRecurringOrderSkeleton } from '../components/coown/CoOwnSkeletons';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;
const FREQUENCIES = [{ value: 'weekly', label: 'Weekly' }, { value: 'biweekly', label: 'Every 2 weeks' }, { value: 'monthly', label: 'Monthly' }] as const;
const FREQUENCY_LABELS: Record<CoOwnRecurringOrder['frequency'], string> = {
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
};

function formatUnitPrice(asset: MarketCoOwnAsset): string {
  return formatFiatAmount(asset.unitPriceGbp, 'GBP', 4);
}

export default function CoOwnRecurringScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const [orders, setOrders] = React.useState<CoOwnRecurringOrder[]>([]);
  const [assets, setAssets] = React.useState<MarketCoOwnAsset[]>([]);
  const [assetId, setAssetId] = React.useState('');
  const [units, setUnits] = React.useState('1');
  const [maxPrice, setMaxPrice] = React.useState('');
  const [frequency, setFrequency] = React.useState<CoOwnRecurringOrder['frequency']>('weekly');
  const [busy, setBusy] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [marketQuery, setMarketQuery] = React.useState('');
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
    } catch (error) { show(error instanceof Error ? error.message : 'Could not load recurring orders', 'error'); }
    finally { setBusy(false); }
  }, [show]);
  useFocusEffect(React.useCallback(() => { void refresh(); }, [refresh]));

  const selectedAsset = React.useMemo(() => assets.find((asset) => asset.id === assetId) ?? null, [assets, assetId]);
  const filteredAssets = React.useMemo(() => {
    const query = marketQuery.trim().toLowerCase();
    if (!query) return assets;
    return assets.filter((asset) => asset.title.toLowerCase().includes(query));
  }, [assets, marketQuery]);

  const create = async () => {
    const amount = Number(units);
    if (!assetId || !Number.isInteger(amount) || amount < 1) { show('Choose a market and a whole number of units', 'error'); return; }
    const capGbp = maxPrice ? Number(maxPrice) : undefined;
    if (capGbp !== undefined && (!Number.isFinite(capGbp) || capGbp <= 0)) { show('Enter a valid GBP price cap', 'error'); return; }
    setBusy(true);
    try { await createCoOwnRecurringOrder({ assetId, unitsPerExecution: amount, frequency, maxPriceGbpMinor: capGbp == null ? undefined : Math.round(capGbp * 100) }); await refresh(); show('Recurring order scheduled', 'success'); }
    catch (error) { show(error instanceof Error ? error.message : 'Could not schedule order', 'error'); }
    finally { setBusy(false); }
  };
  const cancel = async (id: string) => {
    setBusy(true);
    try { await cancelCoOwnRecurringOrder(id); await refresh(); }
    catch (error) { show(error instanceof Error ? error.message : 'Could not cancel schedule', 'error'); }
    finally { setBusy(false); }
  };

  return <FlagshipScreen header={<FlagshipHeader title="Recurring orders" subtitle="Scheduled co-own buys" onBack={() => navigation.goBack()} />}>
    <ScrollView contentContainerStyle={[styles.content, { backgroundColor: colors.background }]}>
      <Text style={{ color: colors.textSecondary }}>A scheduled buy runs at its next date when the market and your available balance meet the order rules. Each run is capped by current Co-Own policy.</Text>
      <View style={{ gap: Space.xs }}>
        <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Market</Text>
        <Pressable
          onPress={() => { setMarketQuery(''); setPickerOpen(true); }}
          accessibilityRole="button"
          accessibilityLabel={selectedAsset ? `Market: ${selectedAsset.title}` : 'Choose a market'}
          style={({ pressed }) => [styles.marketField, { borderColor: colors.borderInteractive, backgroundColor: colors.surface, opacity: pressed ? 0.85 : 1 }]}
        >
          <View style={styles.marketFieldBody}>
            {selectedAsset ? (
              <>
                <Text style={[styles.marketFieldTitle, { color: colors.textPrimary }]} numberOfLines={1}>{selectedAsset.title}</Text>
                <Text style={[styles.marketFieldMeta, { color: colors.textMuted }]} numberOfLines={1}>
                  {formatUnitPrice(selectedAsset)} · {formatFullCount(selectedAsset.availableUnits)} available
                </Text>
              </>
            ) : (
              <Text style={[styles.marketFieldTitle, { color: colors.textMuted }]}>Choose a market</Text>
            )}
          </View>
          <AppIcon concept="chevron-down" size="sm" color="textMuted" decorative />
        </Pressable>
      </View>
      <AppInput label="Units per execution" value={units} onChangeText={setUnits} keyboardType="number-pad" />
      <AppInput label="Maximum unit price (GBP, optional)" value={maxPrice} onChangeText={setMaxPrice} keyboardType="decimal-pad" />
      <AppSegmentControl options={FREQUENCIES.map((item) => ({ label: item.label, value: item.value }))} value={frequency} onChange={(value) => setFrequency(value as CoOwnRecurringOrder['frequency'])} />
      <AppButton title="Schedule buy" onPress={() => void create()} disabled={busy || !assetId} loading={busy} />
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Your schedules</Text>
      {orders.map((order) => <View key={order.id} style={[styles.order, { borderColor: colors.border }]}>
        <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{assets.find((asset) => asset.id === order.assetId)?.title ?? order.assetId}</Text>
        <Text style={{ color: colors.textSecondary }}>{order.unitsPerExecution} units · {FREQUENCY_LABELS[order.frequency] ?? order.frequency} · next {new Date(order.nextExecutionAt).toLocaleDateString(readerLocale())}</Text>
        <Text style={{ color: colors.textMuted }}>{formatFullCount(order.executionsCount)} submitted · {order.active ? 'Active' : 'Cancelled'}</Text>
        {order.lastExecutionStatus && <Text style={{ color: order.lastExecutionStatus === 'failed' ? colors.dangerText : colors.textSecondary }}>Last run {order.lastExecutionStatus}{order.lastExecutionAt ? ` · ${new Date(order.lastExecutionAt).toLocaleString(readerLocale())}` : ''}</Text>}
        {order.lastExecutionError && <Text accessibilityRole="alert" style={{ color: colors.dangerText }}>{order.lastExecutionError}</Text>}
        {order.lastOrderId && <Text selectable style={{ color: colors.textMuted }}>Order receipt: {order.lastOrderId}</Text>}
        {order.active && <AppButton title="Cancel schedule" variant="secondary" onPress={() => void cancel(order.id)} disabled={busy} />}
      </View>)}
      {!busy && orders.length === 0 && <Text style={{ color: colors.textMuted }}>No recurring orders yet.</Text>}
      {busy && orders.length === 0 && <CoOwnRecurringOrderSkeleton />}
    </ScrollView>

    <BottomSheet visible={pickerOpen} onDismiss={() => setPickerOpen(false)} snapPoint={0.7} scrollable={false}>
      <View style={styles.pickerContent}>
        <Text style={[styles.pickerTitle, { color: colors.textPrimary }]}>Choose a market</Text>
        <AppInput
          label="Search markets"
          value={marketQuery}
          onChangeText={setMarketQuery}
          placeholder="Search by title"
          containerStyle={{ marginBottom: Space.sm }}
        />
        <FlatList
          data={filteredAssets}
          keyExtractor={(asset) => asset.id}
          style={styles.pickerList}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={[styles.pickerEmpty, { color: colors.textMuted }]}>
              {assets.length === 0 ? 'No markets available' : 'No markets match your search'}
            </Text>
          }
          renderItem={({ item }) => {
            const selected = item.id === assetId;
            return (
              <Pressable
                onPress={() => { setAssetId(item.id); setPickerOpen(false); }}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${formatUnitPrice(item)} per unit, ${formatFullCount(item.availableUnits)} available`}
                accessibilityState={{ selected }}
                style={({ pressed }) => [styles.pickerRow, { borderBottomColor: colors.borderSubtle, opacity: pressed ? 0.7 : 1 }]}
              >
                <View style={styles.pickerRowBody}>
                  <Text style={[styles.pickerRowTitle, { color: colors.textPrimary }]} numberOfLines={1}>{item.title}</Text>
                  <Text style={[styles.pickerRowMeta, { color: colors.textMuted }]} numberOfLines={1}>
                    {formatUnitPrice(item)} · {formatFullCount(item.availableUnits)} available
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
  sectionTitle: { ...TypographyV2.sectionTitle, marginTop: Space.md, fontWeight: '700' },
  fieldLabel: { fontSize: TypographyV2.label.size, lineHeight: TypographyV2.label.lineHeight, fontFamily: TypographyV2.label.fontFamily, letterSpacing: TypographyV2.label.letterSpacing, textTransform: 'uppercase' },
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
  order: { borderWidth: Stroke.standard, borderRadius: Radius.lg, padding: Space.md, gap: Space.sm },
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
