import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Typography, Radius, Stroke, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { haptics } from '../utils/haptics';
import { FlagshipScreen, FlagshipHeader, FlagshipState, SkeletonBlock, SkeletonCircle, SkeletonTextLine } from '../components/flagship';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';
import { AppIcon } from '../components/common/AppIcon';
import { StatusIconChip } from '../components/common/StatusIconChip';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { SupportTicket } from '../store/useStore';

// The `t` returned by useAppTranslation is branded to the app's namespaces —
// typing helpers against this keeps key checking intact.
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

type TicketFilter = 'all' | 'open' | 'resolved' | 'closed';

const FILTERS: Array<{ value: TicketFilter; labelKey: string; accessibilityKey: string }> = [
  { value: 'all', labelKey: 'resolutionCentre.filterAll', accessibilityKey: 'resolutionCentre.a11yShowAll' },
  { value: 'open', labelKey: 'resolutionCentre.filterOpen', accessibilityKey: 'resolutionCentre.a11yShowOpen' },
  { value: 'resolved', labelKey: 'resolutionCentre.filterResolved', accessibilityKey: 'resolutionCentre.a11yShowResolved' },
  { value: 'closed', labelKey: 'resolutionCentre.filterClosed', accessibilityKey: 'resolutionCentre.a11yShowClosed' },
];

function getStatusConfig(colors: ThemeColors): Record<string, { labelKey: string; color: string; subtle: string; icon: string }> {
  return {
    open: { labelKey: 'resolutionCentre.statusOpen', color: colors.brand, subtle: colors.brandSubtle, icon: 'folder' },
    resolved: { labelKey: 'resolutionCentre.statusResolved', color: colors.successText, subtle: colors.successSubtle, icon: 'checkmark-circle-outline' },
    closed: { labelKey: 'resolutionCentre.statusClosed', color: colors.textMuted, subtle: colors.surfaceAlt, icon: 'close' },
  };
}

function formatRelativeDate(timestamp: number, t: AppTFunction): string {
  const now = Date.now();
  const diff = now - timestamp;
  const days = Math.floor(diff / (24 * 60 * 60 * 1000));
  if (days === 0) return t('resolutionCentre.dateToday');
  if (days === 1) return t('resolutionCentre.dateYesterday');
  if (days < 7) return t('resolutionCentre.dateDaysAgo', { days });
  if (days < 30) return t('resolutionCentre.dateWeeksAgo', { weeks: Math.floor(days / 7) });
  return t('resolutionCentre.dateMonthsAgo', { months: Math.floor(days / 30) });
}

export default function ResolutionCentreScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const { t } = useAppTranslation('settings');
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const statusConfig = useMemo(() => getStatusConfig(colors), [colors]);
  const [filter, setFilter] = useState<TicketFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const supportTickets = useStore((state) => state.supportTickets);
  const loadSupportTicketsFromApi = useStore((state) => state.loadSupportTicketsFromApi);
  const { show } = useToast();

  const loadTickets = useCallback(async () => {
    setLoadError(false);
    try {
      await loadSupportTicketsFromApi();
    } catch {
      setLoadError(true);
      // With no cached rows the full error state covers this; with rows
      // already on screen, surface the refresh failure instead of silently
      // showing stale data.
      if (useStore.getState().supportTickets.length > 0) {
        show(t('resolutionCentre.errorSubtitle'), 'error');
      }
    }
  }, [loadSupportTicketsFromApi, show, t]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      setLoading(true);
      loadTickets().finally(() => {
        if (!cancelled) setLoading(false);
      });
      return () => { cancelled = true; };
    }, [loadTickets])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadTickets();
    setRefreshing(false);
  }, [loadTickets]);

  const handleRetryLoad = useCallback(() => {
    setLoading(true);
    void loadTickets().finally(() => setLoading(false));
  }, [loadTickets]);

  const filteredTickets = filter === 'all'
    ? [...supportTickets].sort((a, b) => b.updatedAt - a.updatedAt)
    : supportTickets
        .filter((t) => t.status === filter)
        .sort((a, b) => b.updatedAt - a.updatedAt);

  const openCount = supportTickets.filter((t) => t.status === 'open').length;

  // FlashList v2 performance: memoized renderItem prevents full re-render of
  // all visible ticket rows on every parent state change.
  // (Audit §FlashList v2 / LIST_RENDERING_POLICY.md §3.1)
  const renderTicketItem = useCallback(({ item }: { item: SupportTicket; index: number }) => {
    // Never mislabel: if the backend emits a status this build doesn't
    // know, render the raw token instead of pretending it is "open".
    const statusCfg = statusConfig[item.status] ?? {
      labelKey: null,
      color: colors.textMuted,
      subtle: colors.surfaceAlt,
      icon: 'ellipse-outline' };
    const statusLabel = statusCfg.labelKey
      ? t(statusCfg.labelKey)
      : item.status.replace(/_/g, ' ');
    return (
      <View>
        <Pressable
          style={styles.ticketRow}
          onPress={() => navigation.navigate('SupportTicketDetail', { ticketId: item.id })}
          accessibilityRole="button"
          accessibilityLabel={t('resolutionCentre.a11yTicket', { topic: item.topicLabel, status: statusLabel })}
        >
          {/* Ticket-status disc — the shared chip; the row's status pill
              already tints text from the same accent, now the leading
              glyph carries the same hue on a disc. */}
          <StatusIconChip icon={statusCfg.icon} accentColor={statusCfg.color} size="lg" />
          <View style={styles.ticketInfo}>
            <Text style={styles.ticketTopic} numberOfLines={1}>{item.topicLabel}</Text>
            <Text style={styles.ticketDetails} numberOfLines={2}>{item.details}</Text>
            <View style={styles.ticketMetaRow}>
              <View style={[styles.statusPill, { backgroundColor: statusCfg.subtle }]}>
                <Text style={[styles.ticketStatus, { color: statusCfg.color }]}>{statusLabel}</Text>
              </View>
              <Text style={styles.ticketDate}>
                {t('resolutionCentre.updated', { when: formatRelativeDate(item.updatedAt, t) })}
              </Text>
            </View>
          </View>
          <AppIcon name="forward" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </Pressable>
      </View>
    );
  }, [statusConfig, navigation, styles, t]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('rows.resolutionCentre')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* Posture summary — flat canvas, no card chrome */}
      <SettingsInfoBanner
        tone="info"
        icon="headset"
        title={openCount > 0 ? t('resolutionCentre.openCount', { count: openCount }) : t('resolutionCentre.noneOpen')}
        description={t('resolutionCentre.totalCount', { count: supportTickets.length })}
      />

      {/* Filter rail */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterRailContent}
        style={styles.filterRail}
      >
        {FILTERS.map((opt) => {
          const count = opt.value === 'all'
            ? supportTickets.length
            : supportTickets.filter((t) => t.status === opt.value).length;
          const isActive = filter === opt.value;
          return (
            <Pressable
              key={opt.value}
              style={({ pressed }) => [styles.filterChip, isActive && styles.filterChipActive, pressed && { opacity: 0.7 }]}
              onPress={() => { haptics.selection(); setFilter(opt.value); }}
              hitSlop={HitSlop.around(30)}
              accessibilityRole="button"
              accessibilityLabel={t(opt.accessibilityKey)}
            >
              <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                {t(opt.labelKey)}
                {count > 0 && (
                  <Text style={styles.filterChipCount}> {count}</Text>
                )}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {loading && supportTickets.length === 0 ? (
        // EBAY-011: same-slot ticket-row skeletons reserve the list's final
        // geometry (status disc + topic/details/meta + chevron) instead of
        // the generic 3-bar shimmer block.
        <TicketRowsSkeleton />
      ) : loadError && supportTickets.length === 0 ? (
        <FlagshipState
          variant="error"
          title={t('resolutionCentre.errorTitle')}
          subtitle={t('resolutionCentre.errorSubtitle')}
          actionLabel={t('resolutionCentre.retry')}
          onAction={handleRetryLoad}
        />
      ) : filteredTickets.length === 0 ? (
        <FlagshipState
          variant="empty"
          icon="folder-open-outline"
          title={filter === 'open' ? t('resolutionCentre.emptyOpenTitle') : t('resolutionCentre.emptyTitle')}
          subtitle={filter === 'open'
            ? t('resolutionCentre.emptyOpenSubtitle')
            : t('resolutionCentre.emptySubtitle')}
        />
      ) : (
        <FlashList
          data={filteredTickets}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 20 }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <AppRefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.brand} />
          }
          // Performance: support ticket lists can grow long; FlashList v2
          // handles recycling automatically.
          renderItem={renderTicketItem}
        />
      )}
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  filterRail: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingVertical: Space.sm,
    marginBottom: Space.sm },
  filterRailContent: {
    paddingHorizontal: Space.md,
    gap: Space.sm,
    alignItems: 'center' },
  filterChip: {
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs + 3,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: colors.surface },
  filterChipActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brand },
  filterChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted },
  filterChipTextActive: {
    color: colors.textInverse,
    fontFamily: Typography.family.semibold },
  filterChipCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    opacity: 0.7 },
  listContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  ticketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  ticketInfo: {
    flex: 1,
    gap: Space.xxsXs },
  ticketTopic: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  ticketDetails: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  ticketMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.xs },
  statusPill: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full },
  ticketStatus: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  ticketDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted } });
}

// ── Ticket rows loading skeleton (EBAY-011 same-slot loading) ──
// Reserves the support list's final geometry rung for rung: the
// Space.xlXxl status disc (StatusIconChip's declared box), the topic /
// two-line details / meta-row text stack, and the trailing chevron — with
// the same listContent + ticketRow padding the live FlashList declares.
function TicketRowsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <View style={ticketSkeletonStyles.list}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={ticketSkeletonStyles.row}>
          <SkeletonCircle size={Space.xlXxl} />
          <View style={ticketSkeletonStyles.info}>
            <SkeletonTextLine width="62%" height={TypographyV2.body.lineHeight} />
            <SkeletonTextLine width="90%" height={TypographyV2.meta.lineHeight} />
            <SkeletonTextLine width="54%" height={TypographyV2.meta.lineHeight} />
            <View style={ticketSkeletonStyles.metaRow}>
              <SkeletonBlock
                width={64}
                height={TypographyV2.meta.size + Space.xxs * 2}
                radius={Radius.full}
              />
              <SkeletonTextLine width={72} height={TypographyV2.meta.lineHeight} />
            </View>
          </View>
          <SkeletonBlock width={IconSize.sm} height={IconSize.sm} radius={Radius.sm} />
        </View>
      ))}
    </View>
  );
}

const ticketSkeletonStyles = StyleSheet.create({
  // Matches FlashList listContent paddingHorizontal.
  list: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  // Matches ticketRow: flex row, gap sm, paddingHorizontal md,
  // paddingVertical smPlus.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus },
  // Matches ticketInfo: flex column, gap xxsXs; metaRow adds marginTop xs.
  info: {
    flex: 1,
    gap: Space.xxsXs },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.xs },
});
