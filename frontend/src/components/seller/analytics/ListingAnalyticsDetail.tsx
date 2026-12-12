import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Space, Control, HitSlop } from '../../../theme/designTokens';
import { CachedImage } from '../../CachedImage';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { openProductDetail } from '../../../platform/product/openProductDetail';
import { adjustListingPrice } from '../../../services/commerceApi';
import { ConfirmationSheet } from '../../ConfirmationSheet';
import { haptics } from '../../../utils/haptics';
import { formatDateRange, formatShortDate } from '../../../utils/dateFormat';
import { t as legacyT, getI18nLocale } from '../../../i18n';
// Side-effect import: initializes i18next so namespaced copy resolves even
// when the component renders outside the app bootstrap (tests, sheets).
import '../../../i18n/i18n';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useTaxonomy } from '../../../context/TaxonomyContext';
import { buildCategoryIndex, categoryDisplayName } from '../../../utils/categoryTree';
import type { SellerAnalyticsModel } from './useSellerAnalytics';



export function ListingAnalyticsDetail({ model }: { model: SellerAnalyticsModel }) {
  const {
    styles,
    colors,
    listingAnalytics,
    currentListingItem,
    formatFromFiat,
    navigation,
    selectedListingId,
    listingError,
    isListingLoading,
    loadListingAnalytics,
    currentUser,
  } = model;
  const { t } = useAppTranslation('analytics');
  const { categories: taxonomyCategories } = useTaxonomy();
  // The listing row stores the taxonomy id it was filed under. The seller picked a name, so that
  // is what their own analytics shows them; a row the taxonomy no longer carries shows what it
  // actually says rather than a guess.
  const categoryLabel = React.useMemo(
    () => categoryDisplayName(buildCategoryIndex(taxonomyCategories), listingAnalytics?.listing.category),
    [taxonomyCategories, listingAnalytics?.listing.category],
  );

  const [isAdjusting, setIsAdjusting] = React.useState(false);
  // Repricing a live listing is a real money mutation — it confirms first.
  const [pendingReprice, setPendingReprice] = React.useState<number | null>(null);

  const handleQuickReprice = (targetPrice: number) => {
    if (!currentUser?.id || !selectedListingId || isAdjusting) return;
    haptics.selection();
    setPendingReprice(targetPrice);
  };

  const confirmReprice = async () => {
    const targetPrice = pendingReprice;
    setPendingReprice(null);
    if (targetPrice == null || !currentUser?.id || !selectedListingId) return;
    setIsAdjusting(true);
    try {
      await adjustListingPrice(currentUser.id, selectedListingId, targetPrice);
      await loadListingAnalytics(selectedListingId);
    } catch {
      // safe fallback
    } finally {
      setIsAdjusting(false);
    }
  };

  return (
    <>
      <View style={styles.productAnalyticsContainer}>
        {/* Product Identity Hero */}
        <View style={styles.productHero}>
          <View style={styles.productHeroMedia}>
            {listingAnalytics?.listing.imageUrl ?? currentListingItem?.imageUrl ?? currentListingItem?.images?.[0] ? (
              <CachedImage
                uri={listingAnalytics?.listing.imageUrl ?? currentListingItem?.imageUrl ?? currentListingItem?.images?.[0] ?? ''}
                style={styles.productHeroImage}
                contentFit="cover"
              />
            ) : (
              <View style={[styles.productHeroImage, { backgroundColor: colors.surfaceAlt }]} />
            )}
          </View>

          <View style={styles.productHeroDetails}>
            <View style={styles.productHeroStatusRow}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor:
                      (listingAnalytics?.listing.status ?? currentListingItem?.status) === 'sold'
                        ? colors.successSubtle
                        : colors.surfaceAlt,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    {
                      color:
                        (listingAnalytics?.listing.status ?? currentListingItem?.status) === 'sold'
                          ? colors.successText
                          : colors.brand,
                    },
                  ]}
                >
                  {(listingAnalytics?.listing.status ?? currentListingItem?.status ?? t('listingDetail.status.unknown'))}
                </Text>
              </View>
              {listingAnalytics?.timeOnMarketDays != null ? (
                (() => {
                  const dom = listingAnalytics.timeOnMarketDays;
                  const isSold = Boolean(listingAnalytics.listing.soldAt);
                  if (isSold) {
                    return (
                      <Text style={[styles.marketDaysText, { color: colors.textMuted }]}>
                        {t('listingDetail.soldIn', { days: dom })}
                      </Text>
                    );
                  }
                  const badgeBg = dom < 7 ? colors.successSubtle : dom <= 14 ? colors.surfaceAlt : colors.dangerSubtle;
                  const badgeColor = dom < 7 ? colors.successText : dom <= 14 ? colors.textPrimary : colors.dangerText;
                  const badgeLabel = dom < 7 ? t('listingDetail.velocity.high', { days: dom }) : dom <= 14 ? t('listingDetail.velocity.onMarket', { days: dom }) : t('listingDetail.velocity.stale', { days: dom });
                  return (
                    <View style={[styles.velocityTag, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.velocityTagText, { color: badgeColor }]}>{badgeLabel}</Text>
                    </View>
                  );
                })()
              ) : null}
            </View>

                <Text style={[styles.productHeroTitle, { color: colors.textPrimary }]} numberOfLines={2}>
                  {listingAnalytics?.listing.title ?? currentListingItem?.title ?? t('listingDetail.fallbacks.untitled')}
                </Text>

                <Text style={[styles.productHeroPrice, { color: colors.textPrimary }]}>
                  {formatFromFiat(
                    listingAnalytics?.listing.priceGbpMinor
                      ? listingAnalytics.listing.priceGbpMinor / 100
                      : currentListingItem?.priceGbp ?? 0,
                    'GBP',
                    { displayMode: 'fiat' }
                  )}
                </Text>

                {listingAnalytics?.listing.brand || categoryLabel ? (
                  <Text style={[styles.productHeroMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {[listingAnalytics?.listing.brand, categoryLabel, listingAnalytics?.listing.condition]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Actions: Edit & Storefront */}
            <View style={styles.productActionRow}>
              <Pressable
                style={({ pressed }) => [styles.productActionLink, { minHeight: Control.hit }, pressed && { opacity: 0.6 }]}
                onPress={() => selectedListingId && navigation.navigate('EditListing', { itemId: selectedListingId })}
                accessibilityRole="button"
                accessibilityLabel={t('listingDetail.a11y.edit')}
                accessibilityHint={t('listingDetail.a11y.editHint')}
                hitSlop={HitSlop.around(Control.hit)}
              >
                <AppIcon concept="edit" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
                <Text style={[styles.productActionText, { color: colors.brand }]}>{t('listingDetail.actions.edit')}</Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.productActionLink, { minHeight: Control.hit }, pressed && { opacity: 0.6 }]}
                onPress={() =>
                  selectedListingId &&
                  openProductDetail(navigation, {
                    referenceKind: 'listing',
                    canonicalId: selectedListingId,
                    sourceSurface: 'SellerAnalytics',
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={t('listingDetail.a11y.view')}
                accessibilityHint={t('listingDetail.a11y.viewHint')}
                hitSlop={HitSlop.around(Control.hit)}
              >
                <AppIcon concept="eye" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
                <Text style={[styles.productActionText, { color: colors.brand }]}>{t('listingDetail.actions.view')}</Text>
              </Pressable>
            </View>

            {listingError ? (
              <View style={styles.listingErrorState}>
                <Text style={[styles.listingErrorText, { color: colors.dangerText }]}>
                  {t('listingDetail.error.refresh')}
                </Text>
                <Pressable
                  style={({ pressed }) => [styles.listingErrorRetry, { borderColor: colors.brand, minHeight: Control.hit }, pressed && { opacity: 0.6 }]}
                  onPress={() => {
                    if (selectedListingId) void loadListingAnalytics(selectedListingId);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('listingDetail.a11y.retry')}
                  hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                >
                  <Text style={[styles.listingErrorRetryText, { color: colors.brand }]}>{t('listingDetail.actions.retry')}</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Listing performance */}
            {isListingLoading ? (
              <View style={styles.productStatsStrip}>
                {[0, 1, 2, 3, 4].map((i) => (
                  <View key={i} style={styles.productStatItem}>
                    <View style={[styles.skeletonBlock, { width: 36, height: 12 }]} />
                    <View style={{ height: 4 }} />
                    <View style={[styles.skeletonBlock, { width: 44, height: 20 }]} />
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.productStatsStrip}>
                <View style={styles.productStatItem}>
                  <Text style={[styles.productStatLabel, { color: colors.textMuted }]}>{t('listingDetail.stats.views')}</Text>
                  <Text style={[styles.productStatValue, { color: colors.textPrimary }]}>
                    {listingAnalytics?.views ?? (listingError ? '—' : 0)}
                  </Text>
                </View>
                <View style={[styles.productStatDivider, { backgroundColor: colors.border }]} />
                <View style={styles.productStatItem}>
                  <Text style={[styles.productStatLabel, { color: colors.textMuted }]}>{t('listingDetail.stats.saves')}</Text>
                  <Text style={[styles.productStatValue, { color: colors.textPrimary }]}>
                    {listingAnalytics?.saves ?? (listingError ? '—' : 0)}
                  </Text>
                </View>
                <View style={[styles.productStatDivider, { backgroundColor: colors.border }]} />
                <View style={styles.productStatItem}>
                  <Text style={[styles.productStatLabel, { color: colors.textMuted }]}>{t('listingDetail.stats.saveRate')}</Text>
                  <Text
                    style={[
                      styles.productStatValue,
                      { color: (listingAnalytics?.saveRate ?? 0) >= 5 ? colors.brand : colors.textPrimary },
                    ]}
                  >
                    {listingAnalytics?.saveRate != null ? `${listingAnalytics.saveRate.toFixed(1)}%` : '—'}
                  </Text>
                </View>
                <View style={[styles.productStatDivider, { backgroundColor: colors.border }]} />
                <View style={styles.productStatItem}>
                  <Text style={[styles.productStatLabel, { color: colors.textMuted }]}>{t('listingDetail.stats.offers')}</Text>
                  <Text style={[styles.productStatValue, { color: colors.textPrimary }]}>
                    {listingAnalytics?.offers ?? (listingError ? '—' : 0)}
                  </Text>
                </View>
                <View style={[styles.productStatDivider, { backgroundColor: colors.border }]} />
                <View style={styles.productStatItem}>
                  <Text style={[styles.productStatLabel, { color: colors.textMuted }]}>{t('listingDetail.stats.conversion')}</Text>
                  <Text style={[styles.productStatValue, { color: colors.textPrimary }]}>
                    {listingAnalytics?.conversionRate != null ? `${listingAnalytics.conversionRate.toFixed(1)}%` : '—'}
                  </Text>
                </View>
              </View>
            )}

            {/* Purchase intent */}
            {listingAnalytics?.intentSignal === 'high_intent_price_friction' ? (
              <View style={[styles.intentCallout, { backgroundColor: colors.brandSubtle, borderColor: colors.brand }]}>
                <AppIcon concept="tag" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
                <Text style={[styles.intentCalloutText, { color: colors.textPrimary }]}>
                  {t('listingDetail.intent.high', { rate: listingAnalytics.saveRate })}
                </Text>
              </View>
            ) : listingAnalytics?.intentSignal === 'low_affinity_photo_needed' ? (
              <View style={[styles.intentCallout, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
                <AppIcon concept="camera" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.intentCalloutText, { color: colors.textPrimary }]}>
                  {t('listingDetail.intent.lowSaves')}
                </Text>
              </View>
            ) : null}

            {/* Market price spectrum */}
            {listingAnalytics?.comparables && listingAnalytics.comparables.sampleSize > 0 ? (
              (() => {
                const comps = listingAnalytics.comparables;
                const askingPrice = listingAnalytics.listing.priceGbpMinor
                  ? listingAnalytics.listing.priceGbpMinor / 100
                  : currentListingItem?.priceGbp ?? 0;
                const minP = comps.minPrice ?? askingPrice;
                const maxP = comps.maxPrice ?? askingPrice;
                const medP = comps.medianPrice ?? askingPrice;
                const span = Math.max(maxP - minP, 1);
                const posPct = Math.min(94, Math.max(6, Math.round(((askingPrice - minP) / span) * 100)));
                const medPct = Math.min(94, Math.max(6, Math.round(((medP - minP) / span) * 100)));

                // Freshness window — first/last sale dates in the comp set.
                // '' when the API sent no usable window; a single comp
                // collapses to one date rather than a degenerate range.
                const soldWindow = formatDateRange(comps.dateFrom, comps.dateTo, getI18nLocale());

                const isBelowMedian = askingPrice < medP * 0.96;
                const isAboveMedian = askingPrice > medP * 1.04;
                const posBadge = isBelowMedian
                  ? t('listingDetail.comparables.belowMedian')
                  : isAboveMedian
                  ? t('listingDetail.comparables.aboveMedian')
                  : t('listingDetail.comparables.atMedian');

                return (
                  <View style={styles.comparablesSection}>
                    <View style={styles.comparablesHeader}>
                      <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginBottom: Space.xxs }]}>
                        {t('listingDetail.comparables.title')}
                      </Text>
                      <View style={[styles.spectrumPill, { backgroundColor: isBelowMedian ? colors.successSubtle : colors.surfaceAlt }]}>
                        <Text
                          style={[
                            styles.spectrumPillText,
                            { color: isBelowMedian ? colors.successText : colors.textPrimary },
                          ]}
                        >
                          {posBadge}
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.spectrumSubtitle, { color: colors.textMuted }]}>
                      {soldWindow
                        ? legacyT('comps.verifiedSalesWindow', {
                            count: comps.sampleSize,
                            category: categoryLabel ?? t('listingDetail.comparables.thisCategory'),
                            window: soldWindow,
                          })
                        : t('listingDetail.comparables.verifiedSales', {
                            count: comps.sampleSize,
                            category: categoryLabel ?? t('listingDetail.comparables.thisCategory'),
                          })}
                    </Text>

                    {/* Horizontal Spectrum Bar with Pointer */}
                    <View style={styles.spectrumBarContainer}>
                      <View style={[styles.spectrumTrack, { backgroundColor: colors.surfaceAlt }]}>
                        <View
                          style={[
                            styles.spectrumMedianMarker,
                            { left: `${medPct}%`, backgroundColor: colors.textMuted },
                          ]}
                        />
                      </View>

                      {/* Current Asking Price Pin */}
                      <View style={[styles.spectrumPinContainer, { left: `${posPct}%` }]}>
                        <View style={[styles.spectrumPinBadge, { backgroundColor: colors.brand }]}>
                          <Text style={[styles.spectrumPinText, { color: colors.background }]}>
                            {formatFromFiat(askingPrice, undefined, { displayMode: 'fiat' })}
                          </Text>
                        </View>
                        <View style={[styles.spectrumPinPoint, { borderTopColor: colors.brand }]} />
                      </View>
                    </View>

                    {/* Value Metrics Row */}
                    <View style={styles.comparablesValuesRow}>
                      <View style={styles.compValueItem}>
                        <Text style={[styles.compValueLabel, { color: colors.textMuted }]}>{t('listingDetail.comparables.minSold')}</Text>
                        <Text style={[styles.compValueNumber, { color: colors.textPrimary }]}>
                          {formatFromFiat(minP, undefined, { displayMode: 'fiat' })}
                        </Text>
                      </View>
                      <View style={[styles.compValueItem, { alignItems: 'center' }]}>
                        <Text style={[styles.compValueLabel, { color: colors.brand }]}>{t('listingDetail.comparables.marketMedian')}</Text>
                        <Text style={[styles.compValueNumber, { color: colors.brand }]}>
                          {formatFromFiat(medP, undefined, { displayMode: 'fiat' })}
                        </Text>
                      </View>
                      <View style={[styles.compValueItem, { alignItems: 'flex-end' }]}>
                        <Text style={[styles.compValueLabel, { color: colors.textMuted }]}>{t('listingDetail.comparables.maxSold')}</Text>
                        <Text style={[styles.compValueNumber, { color: colors.textPrimary }]}>
                          {formatFromFiat(maxP, undefined, { displayMode: 'fiat' })}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })()
            ) : null}

            {/* Quick reprice */}
            {listingAnalytics && (listingAnalytics.listing.status ?? currentListingItem?.status) === 'active' ? (
              (() => {
                const askingPrice = listingAnalytics.listing.priceGbpMinor
                  ? listingAnalytics.listing.priceGbpMinor / 100
                  : currentListingItem?.priceGbp ?? 0;
                const p5 = Math.round(askingPrice * 0.95 * 100) / 100;
                const p10 = Math.round(askingPrice * 0.90 * 100) / 100;
                const medP = listingAnalytics.comparables?.medianPrice;
                const canMatchMedian = medP != null && medP > 0 && askingPrice > medP;

                return (
                  <View style={styles.quickRepriceSection}>
                    <Text style={[styles.quickRepriceTitle, { color: colors.textPrimary }]}>
                      {t('listingDetail.reprice.title')}
                    </Text>
                    <View style={styles.quickRepriceRow}>
                      <Pressable
                        style={({ pressed }) => [styles.quickRepriceButton, isAdjusting && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}
                        onPress={() => handleQuickReprice(p5)}
                        disabled={isAdjusting}
                        accessibilityRole="button"
                        accessibilityLabel={t('listingDetail.reprice.fasterA11y', { discount: '5%', price: formatFromFiat(p5, undefined, { displayMode: 'fiat' }) })}
                      >
                        <Text style={[styles.quickRepriceStrategy, { color: colors.textMuted }]}>{t('listingDetail.reprice.faster')}</Text>
                        <Text style={[styles.quickRepriceButtonText, { color: colors.brand }]}>-5%</Text>
                        <Text style={[styles.quickRepriceSubtext, { color: colors.textMuted }]}>
                          {formatFromFiat(p5, undefined, { displayMode: 'fiat' })}
                        </Text>
                      </Pressable>

                      <Pressable
                        style={({ pressed }) => [styles.quickRepriceButton, isAdjusting && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}
                        onPress={() => handleQuickReprice(p10)}
                        disabled={isAdjusting}
                        accessibilityRole="button"
                        accessibilityLabel={t('listingDetail.reprice.aggressiveA11y', { discount: '10%', price: formatFromFiat(p10, undefined, { displayMode: 'fiat' }) })}
                      >
                        <Text style={[styles.quickRepriceStrategy, { color: colors.textMuted }]}>{t('listingDetail.reprice.aggressive')}</Text>
                        <Text style={[styles.quickRepriceButtonText, { color: colors.brand }]}>-10%</Text>
                        <Text style={[styles.quickRepriceSubtext, { color: colors.textMuted }]}>
                          {formatFromFiat(p10, undefined, { displayMode: 'fiat' })}
                        </Text>
                      </Pressable>

                      {canMatchMedian ? (
                        <Pressable
                          style={({ pressed }) => [styles.quickRepriceButton, isAdjusting && { opacity: 0.5 }, pressed && { opacity: 0.7 }]}
                          onPress={() => handleQuickReprice(medP)}
                          disabled={isAdjusting}
                          accessibilityRole="button"
                          accessibilityLabel={t('listingDetail.reprice.matchA11y', { price: formatFromFiat(medP, undefined, { displayMode: 'fiat' }) })}
                        >
                          <Text style={[styles.quickRepriceStrategy, { color: colors.successText }]}>{t('listingDetail.reprice.sellNow')}</Text>
                          <Text style={[styles.quickRepriceButtonText, { color: colors.successText }]}>{t('listingDetail.reprice.match')}</Text>
                          <Text style={[styles.quickRepriceSubtext, { color: colors.textMuted }]}>
                            {formatFromFiat(medP, undefined, { displayMode: 'fiat' })}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                );
              })()
            ) : null}

            {/* Price History Ledger */}
            {listingAnalytics?.priceHistory && listingAnalytics.priceHistory.length > 0 ? (
              <View style={styles.priceHistorySection}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('listingDetail.priceHistory.title')}</Text>
                <View style={styles.priceHistoryList}>
                  {listingAnalytics.priceHistory.map((event, idx) => {
                    const isReduction = event.newPrice < event.previousPrice;
                    return (
                      <View key={idx} style={styles.priceHistoryRow}>
                        <AppIcon
                          name={isReduction ? 'trending-down' : 'trending-up'}
                          size={IconSize.sm}
                          color={isReduction ? 'successText' : 'textMuted'}
                          opticalCenter
                          accessible={false}
                        />
                        <Text style={[styles.priceHistoryText, { color: colors.textPrimary }]}>
                          {formatFromFiat(event.previousPrice, 'GBP', { displayMode: 'fiat' })} → {formatFromFiat(event.newPrice, 'GBP', { displayMode: 'fiat' })}
                        </Text>
                        <Text style={[styles.priceHistoryDate, { color: colors.textMuted }]}>
                          {formatShortDate(event.changedAt)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>

      <ConfirmationSheet
        visible={pendingReprice != null}
        onDismiss={() => setPendingReprice(null)}
        title={t('listingDetail.confirm.title')}
        message={
          pendingReprice != null
            ? t('listingDetail.confirm.message', { price: formatFromFiat(pendingReprice, undefined, { displayMode: 'fiat' }) })
            : undefined
        }
        confirmLabel={t('listingDetail.confirm.updatePrice')}
        onConfirm={() => void confirmReprice()}
        variant="default"
      />
 </>);
}
