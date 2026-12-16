import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  FlatList } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AppIcon } from '../components/common/AppIcon';
import { ChromeGeometry, Space, Radius, LetterSpacing, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { CachedImage } from '../components/CachedImage';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useStore } from '../store/useStore';
import { useHaptic } from '../hooks/useHaptic';
import {
  fetchSellerVerificationDemands,
  type SellerVerificationDemand } from '../services/marketApi';
import { parseApiError } from '../lib/apiClient';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { readerLocale } from '../utils/readerLocale';
import {
  coOwnDemandStatusLabel,
  coOwnDemandTypeLabel } from '../utils/coOwnVerification';

const STATUS_ICONS: Record<string, React.ComponentProps<typeof Ionicons>['name']> = {
  pending: 'hourglass-outline',
  responded: 'document-text-outline',
  compliant: 'checkmark-circle',
  failed: 'close-circle',
  expired: 'time-outline',
  withdrawn: 'remove-circle-outline' };

function getStatusColor(status: string, colors: ThemeColors): string {
  switch (status) {
    case 'pending': return colors.warningText;
    case 'responded': return colors.brand;
    case 'compliant': return colors.successText;
    case 'failed': return colors.dangerText;
    case 'expired':
    case 'withdrawn':
    default: return colors.textMuted;
  }
}

export default function SellerVerificationScreen() {
  const navigation = useNavigation<any>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const currentUser = useStore((s) => s.currentUser);
  const haptic = useHaptic();

  const [demands, setDemands] = useState<SellerVerificationDemand[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b).
  // `error` is the LOAD channel: the demands read has never succeeded for this
  // identity, so nothing is on screen and the full-screen state is the honest
  // surface. `refreshError` is the REFRESH channel: last-good demands are on
  // screen and a later read failed — they stay, and the failure rides the
  // inline SyncRetryBanner instead of swapping a populated list for "your
  // verification requests are gone" over one network blip.
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  // Whether the demands read has ever succeeded for the current identity. An
  // empty list is a legitimate result, so the state cannot answer this — the
  // ledger lives here. Reset on every non-silent load: a fresh identity's
  // first read is not "last-good data" for the previous identity's demands.
  const hasLoadedRef = React.useRef(false);

  const loadDemands = useCallback(async (silent = false) => {
    if (!currentUser?.id) {
      setIsLoading(false);
      return;
    }
    if (!silent) {
      setIsLoading(true);
      // Non-silent = this identity's first read (mount / identity change) or
      // an explicit retry from the error state. The demands in state are the
      // previous identity's — the "has ever loaded" ledger resets so a failed
      // read here surfaces as the load channel, never as a refresh failure
      // over someone else's requests.
      hasLoadedRef.current = false;
    }
    setError(null);
    // A new attempt supersedes the previous failure: the inline notice
    // describes the last attempt, and this one is in flight.
    setRefreshError(null);
    try {
      const result = await fetchSellerVerificationDemands(currentUser.id);
      // The read succeeded: these demands are now last-good data, so a later
      // failed refetch is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      setDemands(result.demands);
    } catch (err) {
      const parsed = parseApiError(err);
      // With last-good demands on screen a failed refetch is a REFRESH
      // failure: the retained list stays and the failure rides the inline
      // notice. The full-screen state is reserved for the load channel — a
      // read that never succeeded, so nothing is on screen to keep.
      if (hasLoadedRef.current) {
        setRefreshError(parsed.message);
        return;
      }
      setError(parsed.message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    void loadDemands();
  }, [loadDemands]);

  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    void loadDemands(true);
  }, [loadDemands]);

  const pendingCount = demands.filter((d) => d.status === 'pending').length;
  const pendingDemands = demands.filter((d) => d.status === 'pending');
  const otherDemands = demands.filter((d) => d.status !== 'pending');

  const handleDemandPress = useCallback((demand: SellerVerificationDemand) => {
    haptic.light();
    if (demand.status === 'pending') {
      navigation.navigate('VerificationResponse', {
        assetId: demand.assetId,
        demandId: demand.id });
    } else {
      navigation.navigate('AssetDetail', { assetId: demand.assetId });
    }
  }, [navigation, haptic]);

  const renderDemand = useCallback((demand: SellerVerificationDemand, isLast: boolean) => {
    const statusIcon = STATUS_ICONS[demand.status] ?? STATUS_ICONS.withdrawn;
    const statusColor = getStatusColor(demand.status, colors);
    const deadline = new Date(demand.deadline);
    const now = new Date();
    const isOverdue = demand.status === 'pending' && deadline < now;
    const daysLeft = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    /* The badge, its accessible name and the row's accessible name have to say
     * the same thing. The raw server enum was being read to the person as
     * "compliant", and an overdue request was still announced as "pending". */
    const statusWord = isOverdue ? t('verification.overdue') : coOwnDemandStatusLabel(t, demand.status);

    return (
      <View key={demand.id} style={!isLast && styles.demandSeparator}>
        <Pressable
          style={({ pressed }) => [
            styles.demandCard,
            pressed && { opacity: 0.7 },
          ]}
          onPress={() => handleDemandPress(demand)}
          accessibilityRole="button"
          accessibilityLabel={t('verification.demandA11y', {
            type: coOwnDemandTypeLabel(t, demand.demandType),
            status: statusWord })}
        >
          {/* Asset thumbnail + title */}
          <View style={styles.demandHeader}>
            {demand.assetImageUrl ? (
              <CachedImage
                uri={demand.assetImageUrl}
                style={styles.assetThumb}
                contentFit="cover"
                accessible={false}
              />
            ) : (
              <View style={[styles.assetThumb, { backgroundColor: colors.surfaceAlt }]}>
                <AppIcon concept="image" size="compact" color="textMuted" decorative />
              </View>
            )}
            <View style={styles.assetInfo}>
              <Text style={[styles.assetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {demand.assetTitle}
              </Text>
              <Text style={[styles.demandType, { color: colors.textSecondary }]}>
                {coOwnDemandTypeLabel(t, demand.demandType)}
              </Text>
            </View>
            <AppIcon concept="chevron-right" size="compact" color="textMuted" decorative />
          </View>

          {/* Status row */}
          <View style={styles.demandStatusRow}>
            <View
              style={styles.statusBadge}
              accessibilityRole="text"
              accessibilityLabel={t('verification.statusA11y', { status: statusWord })}
            >
              <AppIcon
                name={statusIcon}
                size="xs"
                color={isOverdue ? 'dangerText' : statusColor}
                decorative
              />
              <Text
                style={[
                  styles.statusText,
                  { color: isOverdue ? colors.dangerText : statusColor },
                ]}
              >
                {statusWord}
              </Text>
            </View>

            {demand.status === 'pending' && !isOverdue && (
              <Text style={[styles.deadlineText, { color: colors.textMuted }]}>
                {daysLeft <= 0 ? t('verification.deadlineToday') : t('verification.daysLeft', { count: daysLeft })}
              </Text>
            )}
            {demand.status === 'responded' && demand.respondedAt && (
              <Text style={[styles.deadlineText, { color: colors.textMuted }]}>
                {t('verification.respondedOn', {
                  date: new Date(demand.respondedAt).toLocaleDateString(readerLocale(), { month: 'short', day: 'numeric' }) })}
              </Text>
            )}
            {/* A compliant demand needs no second label: the badge above already
                says it, and restating it in muted text is a heading that adds
                nothing. A failed one does — the consequence is not the status. */}
            {demand.status === 'failed' && (
              <Text style={[styles.deadlineText, { color: colors.dangerText }]}>
                {t('verification.recourseTriggered')}
              </Text>
            )}
          </View>

          {/* Action prompt for pending demands */}
          {demand.status === 'pending' && (
            <View style={[styles.actionPrompt, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon
                name={isOverdue ? 'warning-outline' : 'arrow-forward-circle-outline'}
                size="sm"
                color={isOverdue ? 'dangerText' : 'brand'}
                decorative
              />
              <Text
                style={[
                  styles.actionPromptText,
                  { color: isOverdue ? colors.dangerText : colors.textPrimary },
                ]}
              >
                {isOverdue
                  ? t('verification.actionOverdue')
                  : t('verification.actionPrompt')}
              </Text>
            </View>
          )}
        </Pressable>
      </View>
    );
  }, [colors, styles, handleDemandPress, t]);

  // ── States ──
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState variant="loading" title={t('verification.loading')} />
      </FlagshipScreen>
    );
  }

  // Load channel only: loadDemands sets `error` when the demands read has
  // never succeeded for this identity, so nothing is on screen and the
  // full-screen state is the honest surface. A failed refresh keeps the list
  // below and rides the inline notice instead.
  if (error) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('verification.title')} onBack={() => navigation.goBack()} />}>
        <FlagshipState
          variant="error"
          title={t('verification.loadFailed')}
          subtitle={error}
          actionLabel={t('common:buttons.retry')}
          onAction={() => void loadDemands()}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('verification.title')} onBack={() => navigation.goBack()} />}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textMuted}
          />
        }
      >
        {/* ── Status band — one notice at a time ──
            A failed background refresh never replaces the populated list: the
            retained demands stay and the inline notice names the failure
            (loadDemands' refreshError channel — the useWalletData split). */}
        {refreshError !== null ? (
          <SyncRetryBanner
            message={refreshError}
            onRetry={() => void loadDemands(true)}
            retryLabel={t('common:buttons.retry')}
            telemetryContext="seller_verification_demands"
            containerStyle={styles.refreshNotice}
          />
        ) : null}

        {/* Summary banner */}
        {demands.length > 0 && (
          <View style={[styles.summaryBanner, { backgroundColor: colors.surface }]}>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNumber, { color: pendingCount > 0 ? colors.warningText : colors.textPrimary }]}>
                {pendingCount}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                {t('verification.summaryPending', { count: pendingCount })}
              </Text>
            </View>
            <View style={[styles.summaryDivider, { backgroundColor: colors.borderSubtle }]} />
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNumber, { color: colors.textPrimary }]}>
                {demands.length}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>
                {t('verification.summaryTotal')}
              </Text>
            </View>
          </View>
        )}

        {/* Empty state */}
        {demands.length === 0 ? (
          <FlagshipState
            variant="empty"
            title={t('verification.emptyTitle')}
            subtitle={t('verification.emptyBody')}
            icon="checkmark-circle-outline"
          />
        ) : (
          <>
            {/* Pending demands section */}
            {pendingDemands.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                  {t('verification.sectionAction')}
                </Text>
                <FlatList
                  data={pendingDemands}
                  keyExtractor={(item) => String(item.id)}
                  renderItem={({ item, index }) => renderDemand(item, index === pendingDemands.length - 1)}
                  scrollEnabled={false}
                />
              </View>
            )}

            {/* History section */}
            {otherDemands.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                  {t('verification.sectionHistory')}
                </Text>
                <FlatList
                  data={otherDemands}
                  keyExtractor={(item) => String(item.id)}
                  renderItem={({ item, index }) => renderDemand(item, index === otherDemands.length - 1)}
                  scrollEnabled={false}
                />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    // Inline refresh notice (WalletScreen's status-band geometry): the scroll
    // content is already inset to Space.md, so the notice only needs its
    // breathing room below.
    refreshNotice: {
      marginBottom: Space.md },
    summaryBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: Space.md,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.lg,
      marginBottom: Space.md,
      gap: Space.lg },
    summaryItem: {
      alignItems: 'center' },
    summaryNumber: {
      fontSize: TypographyV2.priceHero.size,
      fontFamily: TypographyV2.priceHero.fontFamily,
      lineHeight: TypographyV2.priceHero.lineHeight },
    summaryLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.wide + 0.08,
      marginTop: Space.xxs },
    summaryDivider: {
      width: Stroke.standard,
      height: Space.xl },
    section: {
      marginBottom: Space.lg },
    sectionTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: LetterSpacing.wide + 0.18,
      marginBottom: Space.sm,
      marginLeft: Space.xxs },
    demandCard: {
      paddingVertical: Space.md,
      paddingHorizontal: Space.md },
    demandSeparator: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.borderSubtle },
    demandHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    assetThumb: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.md },
    assetInfo: {
      flex: 1,
      gap: Space.xxs },
    assetTitle: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      lineHeight: TypographyV2.bodyStrong.lineHeight },
    demandType: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    demandStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: Space.sm,
      marginLeft: Control.hit + Space.sm },
    statusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    statusText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      textTransform: 'capitalize' },
    deadlineText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    actionPrompt: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.sm,
      marginLeft: Control.hit + Space.sm,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.md },
    actionPromptText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily } });
}
