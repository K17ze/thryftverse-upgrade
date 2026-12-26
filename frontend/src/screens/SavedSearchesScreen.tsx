import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  Pressable,
  Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useSavedSearchAlerts } from '../hooks/useSavedSearchAlerts';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { Control, HitSlop, LetterSpacing, Radius, Space, Stroke, Typography } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { hasUnsupportedNativeSavedSearchFilters } from '../utils/savedSearchIdentity';
import { useOfflineQueue } from '../lib/offlineQueue';

type Props = NativeStackScreenProps<RootStackParamList, 'SavedSearches'>;

type FilterTab = 'all' | 'new';

type TranslateFn = ReturnType<typeof useAppTranslation>['t'];

function relativeTime(isoTs: string | undefined, t: TranslateFn): string | null {
  if (!isoTs) return null;
  const diffMs = Date.now() - new Date(isoTs).getTime();
  if (Number.isNaN(diffMs)) return null;
  const mins = Math.max(1, Math.floor(diffMs / (60 * 1000)));
  if (mins < 60) return t('searches.timeMinutesAgo', { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('searches.timeHoursAgo', { count: hours });
  return t('searches.timeDaysAgo', { count: Math.floor(hours / 24) });
}

export default function SavedSearchesScreen({ navigation }: Props) {
  const { colors, isDark } = useAppTheme();
  const { show: showToast } = useToast();
  const { t } = useAppTranslation('closet');
  const savedSearches = useStore((s) => s.savedSearches);
  const removeSavedSearch = useStore((s) => s.removeSavedSearch);
  const toggleSavedSearchAlerts = useStore((s) => s.toggleSavedSearchAlerts);
  const toggleSavedSearchPin = useStore((s) => s.toggleSavedSearchPin);
  const markAllSavedSearchesSeen = useStore((s) => s.markAllSavedSearchesSeen);
  const updateSavedSearchMeta = useStore((s) => s.updateSavedSearchMeta);
  const hydrateSavedSearches = useStore((s) => s.hydrateSavedSearches);
  const addSavedSearch = useStore((s) => s.addSavedSearch);
  const savedWriteIds = useOfflineQueue((s) => {
    const ownerId = s.activeOwnerId;
    return s.queue
      .filter((entry) => entry.ownerId === ownerId && entry.url.includes('/users/me/saved-searches'))
      .map((entry) => entry.id)
      .sort()
      .join(',');
  });
  const savedWriteIdsRef = React.useRef(savedWriteIds);
  const alertResults = useSavedSearchAlerts();
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [hydrating, setHydrating] = useState(false);

  // Reconcile the local cache with the server table on mount — saved
  // searches are persisted server-side so the matcher can push alerts.
  // Gate the empty state on the first reconciliation: without this the
  // "No saved searches yet" empty state flashes for every cold start before
  // the server list lands (§14 — loading is its own state, not absent data).
  React.useEffect(() => {
    let mounted = true;
    if (useStore.getState().savedSearches.length === 0) setHydrating(true);
    hydrateSavedSearches()
      .catch(() => undefined)
      .finally(() => { if (mounted) setHydrating(false); });
    return () => { mounted = false; };
  }, [hydrateSavedSearches]);

  // The generic queue does not expose per-request completion callbacks. Its
  // persisted, account-owned request list is the delivery signal: when a
  // saved-search write leaves that list, refresh the canonical server rows.
  // Queue removal alone never marks a search confirmed.
  React.useEffect(() => {
    const previous = savedWriteIdsRef.current.split(',').filter(Boolean);
    const current = savedWriteIds.split(',').filter(Boolean);
    savedWriteIdsRef.current = savedWriteIds;
    if (previous.some((id) => !current.includes(id))) {
      void hydrateSavedSearches().catch(() => undefined);
    }
  }, [savedWriteIds, hydrateSavedSearches]);

  // Build a map of searchId → newMatches count
  const newMatchesMap = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const result of alertResults) {
      if (result.newMatches > 0) {
        map.set(result.searchId, result.newMatches);
      }
    }
    return map;
  }, [alertResults]);

  const totalNewMatches = React.useMemo(() => {
    let total = 0;
    for (const count of newMatchesMap.values()) total += count;
    return total;
  }, [newMatchesMap]);

  const filteredSearches = useMemo(() => {
    if (activeTab === 'new') {
      return savedSearches.filter((s) => (newMatchesMap.get(s.id) ?? 0) > 0);
    }
    return savedSearches;
  }, [activeTab, savedSearches, newMatchesMap]);
  // Migration 432 (eBay PinSearchMutation grammar, OBSERVED via REA): pinned
  // searches lead. The hydrated server list already orders this way; the
  // local stable sort keeps the order right across an optimistic pin toggle
  // (same-group order is preserved, so nothing reshuffles on a pin).
  const orderedSearches = useMemo(
    () => [...filteredSearches].sort(
      (a, b) => Number(b.isPinned ?? false) - Number(a.isPinned ?? false),
    ),
    [filteredSearches],
  );

  const handleMarkAllSeen = () => {
    markAllSavedSearchesSeen();
  };

  // Re-run a saved search — replay the ENTIRE stored filter set (brands,
  // sizes, condition, sort, price bounds, category), not just the query.
  // Fields absent from the saved search are reset so stale browse filters
  // from another surface can't contaminate the replay.
  const handleSearchPress = (search: (typeof savedSearches)[number]) => {
    if (hasUnsupportedNativeSavedSearchFilters(search.filters)) {
      Alert.alert(t('searches.unsupportedFiltersTitle'), t('searches.unsupportedFiltersBody'));
      return;
    }
    // Opening the search IS checking it (Depop DEP-053: the highlight dot on
    // the saved-search affordance clears once the search is viewed). Stamp
    // lastCheckedAt so its "N new" badge drops — the count was evaluated
    // against the old baseline and is now stale by definition.
    updateSavedSearchMeta(search.id, {
      lastCheckedAt: new Date().toISOString(),
      lastMatchCount: 0,
    });
    const categoryId = search.filters.category ?? 'search';
    const initialFilters: NonNullable<RootStackParamList['Browse']['initialFilters']> = {
      query: search.query,
      brands: search.filters.brands ?? [],
      sizes: search.filters.sizes ?? [],
      condition: search.filters.condition ?? 'Any',
      sort: search.filters.sort ?? 'Recommended',
      priceMin: search.filters.minPrice ?? (typeof search.filters.priceMin === 'number' ? search.filters.priceMin : null),
      priceMax: search.filters.maxPrice ?? (typeof search.filters.priceMax === 'number' ? search.filters.priceMax : null),
      // Facets the stored search carried. Replaying a search without them would
      // show a wider result set than the one the buyer saved (and than the server
      // alerts on), so they are restored here and reset when absent.
      openToOffers: search.filters.openToOffers === true,
      freeDelivery: search.filters.freeDelivery === true,
      minSellerRating:
        typeof search.filters.minSellerRating === 'number'
          ? search.filters.minSellerRating
          : null,
    };
    navigation.navigate('Browse', {
      categoryId,
      title: search.query || t('searches.filteredSearch', { defaultValue: 'Filtered search' }),
      searchQuery: search.query,
      initialFilters,
    });
  };

  const handleDiscoverSellers = () => {
    navigation.navigate('UnifiedDiscovery');
  };

  // The store actions roll back optimistic state and reject on server
  // failure — surface that so the toggle doesn't silently snap back.
  const handleToggleAlerts = (id: string) => {
    toggleSavedSearchAlerts(id).catch(() =>
      Alert.alert(t('searches.updateFailedTitle'), t('searches.updateFailedBody'))
    );
  };

  // Pin/unpin — same rollback-on-failure grammar as the alerts toggle: the
  // store restores the server's pin state and rejects, so the icon can never
  // silently snap back without the buyer being told.
  const handleTogglePin = (id: string) => {
    toggleSavedSearchPin(id).catch(() =>
      Alert.alert(t('searches.pinFailedTitle'), t('searches.updateFailedBody'))
    );
  };

  const handleRetrySave = async (search: (typeof savedSearches)[number]) => {
    if (search.pendingAction === 'delete') {
      try {
        const result = await removeSavedSearch(search.id);
        if (result.status === 'confirmed') showToast(t('searches.deleted'), 'success');
        else if (result.status === 'queued') showToast(t('searches.removeQueued', { defaultValue: 'Removal is saved on this device; it is not confirmed yet.' }), 'info');
        else showToast(t('searches.removeUnknown', { defaultValue: 'Could not confirm whether this search was removed.' }), 'info');
      } catch {
        showToast(t('searches.removeFailedBody'), 'error');
      }
      return;
    }
    const result = await addSavedSearch({
      query: search.query,
      filters: search.filters,
      alertsEnabled: search.alertsEnabled,
    });
    if (result.status === 'confirmed') showToast(t('searches.syncConfirmed', { defaultValue: 'Saved to your account.' }), 'success');
    else if (result.status === 'queued') showToast(t('searches.syncQueued', { defaultValue: 'Sync pending. We’ll retry when you reconnect.' }), 'info');
    else if (result.status === 'unknown') showToast(t('searches.syncUnknown', { defaultValue: 'Could not confirm the result. Check this list again shortly.' }), 'info');
    else showToast(t('searches.syncFailed', { defaultValue: 'Could not sync this search. Try again.' }), 'error');
  };

  // Depop destructive grammar: deleting a saved search asks first
  // ("Are you sure you want to delete this saved search?",
  // saved_search_delete_description), then confirms ("Saved search
  // deleted", saved_search_deleted). A one-tap trash icon with no
  // confirmation loses an alert pipeline the user deliberately built.
  const handleRemoveSearch = (id: string) => {
    Alert.alert(
      t('searches.deleteTitle'),
      t('searches.deleteBody'),
      [
        { text: t('common:buttons.cancel'), style: 'cancel' },
        {
          text: t('common:buttons.delete'),
          style: 'destructive',
          onPress: () => {
            removeSavedSearch(id)
              .then((result) => {
                if (result.status === 'confirmed') showToast(t('searches.deleted'), 'success');
                else if (result.status === 'queued') showToast(t('searches.removeQueued', { defaultValue: 'Removal is saved on this device; it is not confirmed yet.' }), 'info');
                else showToast(t('searches.removeUnknown', { defaultValue: 'Could not confirm whether this search was removed.' }), 'info');
              })
              .catch(() =>
                Alert.alert(t('searches.removeFailedTitle'), t('searches.removeFailedBody'))
              );
          },
        },
      ]
    );
  };

  const styles = useMemo(() => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    tabRow: {
      flexDirection: 'row',
      gap: Space.sm,
      marginBottom: Space.sm },
    tab: {
      flex: 1,
      paddingVertical: Space.xs + 1,
      paddingHorizontal: Space.smMd,
      borderRadius: Radius.lg,
      backgroundColor: colors.surface,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      alignItems: 'center' },
    tabActive: {
      backgroundColor: colors.brandSubtle,
      borderColor: colors.brand },
    tabText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    tabTextActive: {
      color: colors.brand,
      fontFamily: Typography.family.semibold },
    noNewWrap: {
      alignItems: 'center',
      gap: Space.xsSm,
      paddingVertical: Space.xl + Space.xl - 8 },
    noNewText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      textAlign: 'center' },
    listWrap: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm },
    sectionHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      marginBottom: Space.md,
 },
    searchCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.smMd,
      paddingHorizontal: Space.smPlus,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border },
    searchMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd },
    searchIconWrapInactive: {
      opacity: 0.6 },
    searchTextWrap: {
      flex: 1,
      gap: Space.xxsXs },
    searchQuery: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      flexShrink: 1 },
    searchQueryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm },
    newBadge: {
      backgroundColor: colors.brandSubtle,
      borderRadius: Radius.lg,
      paddingHorizontal: Space.xs + 3,
      paddingVertical: Space.xxs,
      flexShrink: 0 },
    newBadgeText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand,
 },
    newMatchesBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      backgroundColor: colors.brandSubtle,
      borderRadius: Radius.lg,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.xsSm,
      marginBottom: Space.smPlus },
    newMatchesText: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.brand },
    searchMeta: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    searchActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    actionBtn: {
      width: Space.xl + Space.xs + 4,
      height: Space.xl + Space.xs + 4,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    skeletonIcon: {
      width: Space.lg,
      height: Space.lg,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      marginTop: Space.xxs },
    skeletonLine: {
      height: TypographyV2.bodyStrong.size,
      width: '52%',
      borderRadius: Radius.sm,
      backgroundColor: colors.surfaceAlt },
    skeletonLineShort: {
      height: TypographyV2.meta.size,
      width: '34%' } }), [colors]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />

      {/* Header */}
      <ScreenHeader
        title={t('searches.title')}
        backIcon="arrow-back"
        onBack={() => navigation.goBack()}
        rightAction={
          totalNewMatches > 0 ? (
            <AnimatedPressable
              onPress={handleMarkAllSeen}
              accessibilityLabel={t('searches.markAllSeenA11y')}
              accessibilityRole="button"
            >
              <AppIcon name="checkmark-done" size="md" color="brand" decorative />
            </AnimatedPressable>
          ) : undefined
        }
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: Space.xlXxl, flexGrow: 1 }}
      >
        {savedSearches.length === 0 && hydrating ? (
          <View
            style={styles.listWrap}
            accessibilityLabel={t('searches.loadingA11y')}
            accessibilityRole="progressbar"
          >
            {Array.from({ length: 4 }).map((_, i) => (
              <View key={`saved-search-skel-${i}`} style={styles.searchCard}>
                <View style={styles.skeletonIcon} />
                <View style={styles.searchTextWrap}>
                  <View style={styles.skeletonLine} />
                  <View style={[styles.skeletonLine, styles.skeletonLineShort]} />
                </View>
              </View>
            ))}
          </View>
        ) : savedSearches.length === 0 ? (
          <EmptyState
            icon="bookmark-outline"
            title={t('searches.emptyTitle')}
            subtitle={t('searches.emptySubtitle')}
            ctaLabel={t('searches.emptyCta')}
            onCtaPress={handleDiscoverSellers}
          />
        ) : (
          <View style={styles.listWrap}>
            {/* Filter tabs */}
            <View style={styles.tabRow}>
              <AnimatedPressable
                style={[styles.tab, activeTab === 'all' && styles.tabActive]}
                onPress={() => setActiveTab('all')}
                accessibilityLabel={t('searches.tabAllA11y')}
                accessibilityRole="button"
              >
                <Text style={[styles.tabText, activeTab === 'all' && styles.tabTextActive]}>
                  {t('searches.tabAll', { count: savedSearches.length })}
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                style={[styles.tab, activeTab === 'new' && styles.tabActive]}
                onPress={() => setActiveTab('new')}
                accessibilityLabel={t('searches.tabNewA11y')}
                accessibilityRole="button"
              >
                <Text style={[styles.tabText, activeTab === 'new' && styles.tabTextActive]}>
                  {t('searches.tabNew', { count: totalNewMatches })}
                </Text>
              </AnimatedPressable>
            </View>

            <Text style={styles.sectionHint}>
              {t('searches.countHint', {
                count: filteredSearches.length,
                alerts: savedSearches.filter((s) => s.alertsEnabled && s.syncStatus === 'confirmed').length })}
            </Text>

            {totalNewMatches > 0 && (
              <View style={styles.newMatchesBanner}>
                <AppIcon concept="flag" variant="filled" size="sm" color="brand" decorative />
                <Text style={styles.newMatchesText}>
                  {t('searches.newMatchesBanner', { count: totalNewMatches })}
                </Text>
              </View>
            )}

            {filteredSearches.length === 0 ? (
              <View style={styles.noNewWrap}>
                <AppIcon name="protection" variant="filled" size="xl" color="textMuted" decorative />
                <Text style={styles.noNewText}>{t('searches.allCaughtUp')}</Text>
              </View>
            ) : orderedSearches.map((search) => {
              const newCount = newMatchesMap.get(search.id) ?? 0;
              const searchLabel = search.query || t('searches.filteredSearch', { defaultValue: 'Filtered search' });
              const checkedLabel = relativeTime(search.lastCheckedAt, t);
              // Rows persisted before syncStatus was introduced have not yet
              // been reconciled against the server, so their delivery state
              // is unknown rather than silently hidden.
              const syncStatus = search.syncStatus ?? 'unknown';
              const syncLabel = syncStatus === 'confirmed'
                ? null
                : t(search.pendingAction === 'delete'
                  ? `searches.syncStatus.delete.${syncStatus}`
                  : `searches.syncStatus.${syncStatus}`, {
                  defaultValue: syncStatus === 'queued' ? 'Sync pending' :
                    syncStatus === 'unknown' ? 'Result not confirmed' :
                      syncStatus === 'failed' ? 'Not synced' : 'Syncing',
                });
              return (
                <View key={search.id} style={styles.searchCard}>
                  <Pressable
                    style={styles.searchMain}
                    onPress={() => handleSearchPress(search)}
                    hitSlop={HitSlop.around(Control.chrome)}
                    accessibilityLabel={
                      newCount > 0
                        ? t('searches.openSearchNewA11y', { query: searchLabel, count: newCount })
                        : t('searches.openSearchA11y', { query: searchLabel })
                    }
                    accessibilityRole="button"
                  >
                    <AppIcon
                      name={search.syncStatus === 'confirmed' && search.alertsEnabled ? 'flag' : 'bookmark-outline'}
                      size="md"
                      color={search.syncStatus === 'confirmed' && search.alertsEnabled ? 'brand' : 'textMuted'}
                      style={!(search.syncStatus === 'confirmed' && search.alertsEnabled) && styles.searchIconWrapInactive}
                      decorative
                    />
                    <View style={styles.searchTextWrap}>
                      <View style={styles.searchQueryRow}>
                        <Text style={styles.searchQuery} numberOfLines={1}>{searchLabel}</Text>
                        {newCount > 0 && (
                          <View style={styles.newBadge}>
                            <Text style={styles.newBadgeText}>{t('searches.newBadge', { count: newCount })}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.searchMeta}>
                        {search.syncStatus === 'confirmed'
                          ? search.alertsEnabled ? t('searches.alertsOn') : t('searches.alertsOff')
                          : search.pendingAction === 'delete'
                            ? t('searches.removalPending', { defaultValue: 'Removal pending' })
                            : search.alertsEnabled ? t('searches.alertsPending', { defaultValue: 'Alerts pending sync' }) : t('searches.alertsOff')}
                        {search.filters.brands.length > 0 && ` · ${search.filters.brands.join(', ')}`}
                        {search.filters.sizes.length > 0 && ` · ${search.filters.sizes.join(', ')}`}
                        {search.filters.condition !== 'Any' && ` · ${search.filters.condition}`}
                        {checkedLabel && ` · ${t('searches.checked', { time: checkedLabel })}`}
                        {syncLabel && ` · ${syncLabel}`}
                      </Text>
                    </View>
                  </Pressable>

                  <View style={styles.searchActions}>
                    {syncLabel && (
                      <AnimatedPressable
                        style={styles.actionBtn}
                        onPress={() => { void handleRetrySave(search); }}
                        accessibilityLabel={t('searches.retrySyncA11y', { defaultValue: 'Retry syncing {{query}}', query: searchLabel })}
                        accessibilityRole="button"
                      >
                        <AppIcon name="refresh-outline" size="md" color="textMuted" decorative />
                      </AnimatedPressable>
                    )}
                    <AnimatedPressable
                      style={styles.actionBtn}
                      onPress={() => handleTogglePin(search.id)}
                      disabled={search.syncStatus !== 'confirmed'}
                      accessibilityState={{ disabled: search.syncStatus !== 'confirmed', selected: search.isPinned === true }}
                      accessibilityLabel={search.isPinned === true ? t('searches.unpinA11y') : t('searches.pinA11y')}
                      accessibilityRole="button"
                    >
                      {/* Raw glyph pair (not a concept): the registry's `pin`
                          noun is 'pin-outline'/'pin' and its authored description
                          is conversation-pinning — this is the same glyph reached
                          by name, the way the refresh/checkmark glyphs in this
                          row are. Filled = pinned (S1: icon/state change only). */}
                      <AppIcon
                        name={search.isPinned === true ? 'pin' : 'pin-outline'}
                        size="md"
                        color={search.isPinned === true ? 'brand' : 'textMuted'}
                        decorative
                      />
                    </AnimatedPressable>
                    <AnimatedPressable
                      style={styles.actionBtn}
                      onPress={() => handleToggleAlerts(search.id)}
                      disabled={search.syncStatus !== 'confirmed'}
                      accessibilityState={{ disabled: search.syncStatus !== 'confirmed' }}
                      accessibilityLabel={search.syncStatus !== 'confirmed'
                        ? t('searches.alertsUnavailableA11y', { defaultValue: 'Match alerts are unavailable until this search syncs' })
                        : search.alertsEnabled ? t('searches.turnOffAlertsA11y') : t('searches.turnOnAlertsA11y')}
                      accessibilityRole="button"
                    >
                      <AppIcon
                        concept="flag"
                        focused={search.alertsEnabled}
                        size="md"
                        color={search.alertsEnabled ? 'brand' : 'textMuted'}
                        decorative
                      />
                    </AnimatedPressable>
                    <AnimatedPressable
                      style={styles.actionBtn}
                      onPress={() => handleRemoveSearch(search.id)}
                      accessibilityLabel={t('searches.removeA11y')}
                      accessibilityRole="button"
                    >
                      <AppIcon concept="delete" size="compact" color="dangerText" decorative />
                    </AnimatedPressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
