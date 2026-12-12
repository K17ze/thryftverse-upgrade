import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Space, Control } from '../../../theme/designTokens';
import { EmptyState } from '../../EmptyState';
import { CachedImage } from '../../CachedImage';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import type { SellerAnalyticsModel } from './useSellerAnalytics';
import { namespaceT } from '../../../i18n/i18n';

const tt: ReturnType<typeof namespaceT> = (key, options) => namespaceT('analytics')(`seller.${key}`, options);

export function AnalyticsListings({ model }: { model: SellerAnalyticsModel }) {
 const { styles, colors, topPerformers, handleListingSelect, formatFromFiat, needsAttention, navigation } = model;
 return (<>
            {/* ── Top Performing Pieces ── */}
            <View style={{ marginTop: Space.xl }}>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{tt('listings.topPerformers')}</Text>
                <Text style={[styles.sectionSubtitleMuted, { color: colors.textMuted }]}>
                  {tt('range.lastPeriod', { period: model.periodLabel })}
                </Text>
              </View>

              {topPerformers.length > 0 ? (
                <View>
                  {topPerformers.map((item, idx) => (
                    <Pressable
                      key={item.id}
                      style={({ pressed }) => [
                        styles.topListingRow,
                        { borderBottomColor: colors.border, minHeight: Control.hit },
                        pressed && { opacity: 0.6 },
                      ]}
                      onPress={() => handleListingSelect(item.id)}
                      accessibilityRole="button"
                      accessibilityLabel={tt('a11y.viewListingAnalytics', { title: item.title })}
                      accessibilityHint={tt('a11y.openListingAnalyticsHint')}
                    >
                      <View style={styles.topListingRankBadge}>
                        <Text style={[styles.topListingRankText, { color: colors.textMuted }]}>
                          {String(idx + 1).padStart(2, '0')}
                        </Text>
                      </View>

                      <View style={[styles.topListingThumb, { backgroundColor: colors.surfaceAlt }]}>
                        {item.imageUrl ? (
                          <CachedImage uri={item.imageUrl} style={styles.topListingThumbImage} contentFit="cover" />
                        ) : (
                          <View style={styles.topListingThumbPlaceholder} />
                        )}
                      </View>

                      <View style={styles.topListingInfo}>
                        <Text style={[styles.topListingRowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={[styles.topListingRowMeta, { color: colors.textMuted }]}>
                          {item.likes > 0
                            ? tt('listings.rowMeta', { views: item.views, saves: item.likes })
                            : tt('listings.rowMetaViewsOnly', { views: item.views })}
                        </Text>
                      </View>

                      <View style={styles.topListingRight}>
                        <Text style={[styles.topListingRowPrice, { color: colors.brand }]}>
                          {formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
                        </Text>
                        <AppIcon concept="forward" size={IconSize.xs} color="textMuted" opticalCenter accessible={false} />
                      </View>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <EmptyState
                  icon="analytics"
                  title={tt('listings.emptyTitle')}
                  subtitle={tt('listings.emptyBody')}
                />
              )}
            </View>

            {/* ── Needs Attention ── */}
            {needsAttention.length > 0 ? (
              <View style={{ marginTop: Space.xl }}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{tt('listings.velocity')}</Text>
                  <Text style={[styles.sectionSubtitleMuted, { color: colors.textMuted }]}>
                    {tt('listings.attentionSubtitle', { count: needsAttention.reduce((sum, i) => sum + i.offers, 0) })}
                  </Text>
                </View>

                <View>
                  {needsAttention.map((item) => (
                    <View
                      key={item.id}
                      style={[styles.attentionRow, { borderBottomColor: colors.border }]}
                    >
                      <Pressable
                        style={styles.attentionContentPressable}
                        onPress={() => handleListingSelect(item.id)}
                        accessibilityRole="button"
                        accessibilityLabel={tt('a11y.viewListingAnalytics', { title: item.title })}
                      >
                        <View style={[styles.attentionImageWrap, { backgroundColor: colors.surfaceAlt }]}>
                          {item.imageUrl ? (
                            <CachedImage uri={item.imageUrl} style={styles.attentionImage} contentFit="cover" />
                          ) : (
                            <View style={styles.attentionImagePlaceholder} />
                          )}
                        </View>

                        <View style={styles.attentionInfo}>
                          <Text style={[styles.attentionTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={[styles.attentionIssue, { color: colors.warningText }]}>
                            {tt('listings.rowMeta', { views: item.views, saves: item.likes })}
                          </Text>
                        </View>
                      </Pressable>

                      <Pressable
                        style={({ pressed }) => [
                          styles.adjustPriceButton,
                          { borderColor: colors.border, minHeight: Control.hit },
                          pressed && { opacity: 0.6 },
                        ]}
                        onPress={() => navigation.navigate('EditListing', { itemId: item.id, focus: 'price' })}
                        accessibilityRole="button"
                        accessibilityLabel={tt('a11y.adjustPrice', { title: item.title })}
                      >
                        <Text style={[styles.adjustPriceButtonText, { color: colors.brand }]}>{tt('actions.adjustPrice')}</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}


 </>);
}
