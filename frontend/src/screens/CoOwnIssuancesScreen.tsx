import React from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { listCoOwnAssetsPage, type MarketCoOwnAsset } from '../services/marketApi';
import { formatFiatAmount } from '../utils/currency';
import { formatFullCount } from '../utils/numberFormat';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function CoOwnIssuancesScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const user = useStore((state) => state.currentUser);
  const [assets, setAssets] = React.useState<MarketCoOwnAsset[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    if (!user?.id) { setLoading(false); setAssets([]); return; }
    setLoading(true); setError('');
    try {
      const all: MarketCoOwnAsset[] = [];
      const seen = new Set<string>(); let cursor: string | undefined;
      do {
        const page = await listCoOwnAssetsPage({ issuerId: user.id, limit: 200, sort: 'newest', cursor });
        all.push(...page.items); cursor = page.nextCursor ?? undefined;
        if (cursor && seen.has(cursor)) throw new Error('Issuance pagination did not advance');
        if (cursor) seen.add(cursor);
      } while (cursor);
      setAssets(all);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load your issued markets'); }
    finally { setLoading(false); }
  }, [user?.id]);
  useFocusEffect(React.useCallback(() => { void load(); }, [load]));

  return <FlagshipScreen header={<FlagshipHeader title="My issuances" subtitle="Issued markets and unsigned previews" onBack={() => navigation.goBack()} />}>
    {loading ? <ActivityIndicator color={colors.brand} style={styles.loading} /> : error ? <View style={styles.state}><Text accessibilityRole="alert" style={{ color: colors.dangerText }}>{error}</Text><AppButton title="Retry" onPress={() => void load()} /></View> : assets.length === 0 ? <View style={styles.state}><Text style={{ color: colors.textSecondary }}>You have not issued a Co-Own market yet.</Text></View> : <ScrollView contentContainerStyle={styles.content}>
      {assets.map((asset) => {
        const preview = asset.listingTier === 'preview';
        const delisted = asset.listingTier === 'delisted';
        // State colour follows the lifecycle: an unsigned preview warns,
        // a live listing reads positive, a delisted market recedes —
        // never green.
        const statusColor = preview ? colors.warningText : delisted ? colors.textMuted : colors.successText;
        const statusLabel = preview ? 'Unsigned preview · not tradeable' : delisted ? 'Delisted' : 'Listed';
        return <View key={asset.id} style={[styles.row, { borderColor: colors.borderSubtle }]}>
          <View style={styles.details}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>{asset.title}</Text>
            <Text style={{ color: colors.textSecondary }}>{formatFullCount(asset.totalUnits - asset.availableUnits)}/{formatFullCount(asset.totalUnits)} allocated · {formatFiatAmount(asset.unitPriceGbp, 'GBP', 4)} per unit</Text>
            <Text style={{ color: statusColor }}>{statusLabel}</Text>
          </View>
          <AppButton title={preview ? 'Resume signing' : 'View market'} variant="secondary" onPress={() => navigation.navigate('AssetDetail', { assetId: asset.id })} />
        </View>;
      })}
    </ScrollView>}
  </FlagshipScreen>;
}

const styles = StyleSheet.create({ content: { padding: Space.lg, gap: Space.md }, row: { paddingVertical: Space.md, borderBottomWidth: StyleSheet.hairlineWidth, gap: Space.md }, details: { gap: Space.xs }, title: { fontSize: TypographyV2.bodyStrong.size, lineHeight: TypographyV2.bodyStrong.lineHeight, fontWeight: '700' }, loading: { marginTop: Space.xxl }, state: { padding: Space.lg, gap: Space.md } });
