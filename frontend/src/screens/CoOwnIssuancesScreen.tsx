import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useStore } from '../store/useStore';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { CoOwnIssuanceListSkeleton } from '../components/coown/CoOwnSkeletons';
import { CoOwnOfflineBanner } from '../components/coown';
import { AppButton } from '../components/ui/AppButton';
import { EmptyState } from '../components/EmptyState';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import { listCoOwnAssetsPage, type MarketCoOwnAsset } from '../services/marketApi';
import { formatFiatAmount } from '../utils/currency';
import { formatFullCount } from '../utils/numberFormat';
import { Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function CoOwnIssuancesScreen() {
  const navigation = useNavigation<Nav>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const { isOffline } = useConnectivity();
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
    } catch (cause) { setError(parseApiError(cause, t('issuances.loadError')).message); }
    finally { setLoading(false); }
  }, [user?.id, t]);
  useFocusEffect(React.useCallback(() => { void load(); }, [load]));

  return <FlagshipScreen
    header={<FlagshipHeader title={t('issuances.title')} subtitle={t('issuances.subtitle')} onBack={() => navigation.goBack()} />}
    scrollEnabled={false}
    contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
  >
    <CoOwnOfflineBanner isOffline={isOffline} />
    {loading ? <CoOwnIssuanceListSkeleton /> : error ? (
      <EmptyState
        icon="cloud-offline-outline"
        title={t('issuances.loadErrorTitle')}
        subtitle={error}
        ctaLabel={t('common:buttons.retry')}
        onCtaPress={() => void load()}
      />
    ) : assets.length === 0 ? (
      <EmptyState
        icon="storefront-outline"
        title={t('issuances.emptyTitle')}
        subtitle={t('issuances.empty')}
      />
    ) : (
      <ScrollView contentContainerStyle={styles.content}>
        {assets.map((asset) => {
          const preview = asset.listingTier === 'preview';
          const delisted = asset.listingTier === 'delisted';
          // State colour follows the lifecycle: an unsigned preview warns,
          // a live listing reads positive, a delisted market recedes —
          // never green.
          const statusColor = preview ? colors.warningText : delisted ? colors.textMuted : colors.successText;
          const statusLabel = preview ? t('issuances.statusPreview') : delisted ? t('issuances.statusDelisted') : t('issuances.statusListed');
          return <View key={asset.id} style={[styles.row, { borderColor: colors.borderSubtle }]}>
            <View style={styles.details}>
              <Text style={[styles.title, { color: colors.textPrimary }]}>{asset.title}</Text>
              <Text style={{ color: colors.textSecondary }}>{t('issuances.allocationMeta', {
                allocated: formatFullCount(asset.totalUnits - asset.availableUnits),
                total: formatFullCount(asset.totalUnits),
                price: formatFiatAmount(asset.unitPriceGbp, 'GBP', 4),
              })}</Text>
              <Text style={{ color: statusColor }}>{statusLabel}</Text>
            </View>
            <AppButton
              title={preview ? t('issuances.resumeSigning') : t('issuances.viewMarket')}
              variant="secondary"
              onPress={() => navigation.navigate('AssetDetail', { assetId: asset.id })}
            />
          </View>;
        })}
      </ScrollView>
    )}
  </FlagshipScreen>;
}

const styles = StyleSheet.create({
  content: { padding: Space.lg, gap: Space.md },
  row: { paddingVertical: Space.md, borderBottomWidth: StyleSheet.hairlineWidth, gap: Space.md },
  details: { gap: Space.xs },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
});
