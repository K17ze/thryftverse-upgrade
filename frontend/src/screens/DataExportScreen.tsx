import React, { useMemo, useCallback } from 'react';
import {
  View,
  StyleSheet,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { File, Paths } from 'expo-file-system';
import Share from 'react-native-share';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space } from '../theme/designTokens';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useHaptic } from '../hooks/useHaptic';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { parseApiError } from '../lib/apiClient';
import {
  requestDataExport,
  requestAsyncDataExport,
  fetchDataExportRequestStatus,
  type DataExportResult,
} from '../services/accountApi';
import { AppButton } from '../components/ui/AppButton';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { SettingsSection } from '../components/settings/SettingsSection';
import { SettingsRow } from '../components/settings/SettingsRow';
import { SettingsInfoBanner } from '../components/settings/SettingsInfoBanner';

type Props = NativeStackScreenProps<RootStackParamList, 'DataExport'>;

/**
 * Async export flow state machine — mirrors the real DSAR pipeline:
 *
 *   request  → POST /users/me/export/async  → gdpr_requests row 'processing'
 *   poll     → GET  /users/me/export/:id    → status + signed downloadUrl
 *   ready    → status 'completed' with a live downloadUrl (never shown for
 *              an expired or missing link)
 *   expired  → link TTL elapsed — user must request a fresh export
 *
 * The screen polls for a bounded window; when the worker has not finished
 * it surfaces an honest "still processing — check back" state with a
 * manual status check instead of an indefinite spinner or a fake ready.
 */
type ExportFlow =
  | 'idle'
  | 'requesting'
  | 'processing'
  | 'ready'
  | 'expired'
  | 'error';

const POLL_INTERVAL_MS = 4_000;
const POLL_MAX_ATTEMPTS = 15; // ~60s of polling before surfacing manual check

/**
 * What the export contains. The labels and their explanations are catalogue keys, not strings owned by
 * this file: this screen renders them in the reader's language, and a screen that carries its own copy
 * is a screen only one language can use. The icons stay here because they are this screen's layout.
 */
const DATA_CATEGORIES: { icon: React.ComponentProps<typeof Ionicons>['name']; titleKey: string; detailKey: string }[] = [
  { icon: 'person-outline', titleKey: 'dataExport.includes.profile.title', detailKey: 'dataExport.includes.profile.detail' },
  { icon: 'bag-handle-outline', titleKey: 'dataExport.includes.listings.title', detailKey: 'dataExport.includes.listings.detail' },
  { icon: 'bag-outline', titleKey: 'dataExport.includes.orders.title', detailKey: 'dataExport.includes.orders.detail' },
  { icon: 'chatbubble-outline', titleKey: 'dataExport.includes.messages.title', detailKey: 'dataExport.includes.messages.detail' },
  { icon: 'wallet-outline', titleKey: 'dataExport.includes.wallet.title', detailKey: 'dataExport.includes.wallet.detail' },
  { icon: 'star-outline', titleKey: 'dataExport.includes.reviews.title', detailKey: 'dataExport.includes.reviews.detail' },
  { icon: 'location-outline', titleKey: 'dataExport.includes.addresses.title', detailKey: 'dataExport.includes.addresses.detail' },
  { icon: 'card-outline', titleKey: 'dataExport.includes.paymentMethods.title', detailKey: 'dataExport.includes.paymentMethods.detail' },
];

export default function DataExportScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const currentUser = useStore((state) => state.currentUser);
  const { show } = useToast();
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { t: ts } = useAppTranslation('settings');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // ── Async request→link flow ──
  const [flow, setFlow] = React.useState<ExportFlow>('idle');
  const [requestId, setRequestId] = React.useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = React.useState<string | null>(null);
  const [expiresAt, setExpiresAt] = React.useState<string | null>(null);
  const [pollExhausted, setPollExhausted] = React.useState(false);
  const [flowError, setFlowError] = React.useState<string | null>(null);
  const [isOpeningLink, setIsOpeningLink] = React.useState(false);
  const pollTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollAttemptsRef = React.useRef(0);
  const mountedRef = React.useRef(true);

  // ── Instant inline export (sync endpoint → real JSON file → share) ──
  const [instantLoading, setInstantLoading] = React.useState(false);
  const [instantResult, setInstantResult] = React.useState<DataExportResult | null>(null);
  const [isDownloading, setIsDownloading] = React.useState(false);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const applyStatus = useCallback(
    (status: string, url: string | null, expiry: string | null) => {
      if (status === 'completed' && url) {
        stopPolling();
        setDownloadUrl(url);
        setExpiresAt(expiry);
        setFlow('ready');
        haptic.medium();
        return true;
      }
      if (status === 'expired' || (status === 'completed' && !url)) {
        // Completed row without a URL means the signed link already lapsed —
        // honest 'expired', never a dead "download ready" claim.
        stopPolling();
        setDownloadUrl(null);
        setFlow('expired');
        return true;
      }
      if (status === 'failed' || status === 'rejected' || status === 'cancelled') {
        stopPolling();
        setFlowError(ts('dataExport.failedBody'));
        setFlow('error');
        return true;
      }
      return false;
    },
    [haptic, stopPolling, ts],
  );

  const pollStatus = useCallback(
    async (id: string) => {
      pollAttemptsRef.current += 1;
      try {
        const result = await fetchDataExportRequestStatus(id);
        if (!mountedRef.current) return;
        if (applyStatus(result.status, result.downloadUrl, result.expiresAt)) {
          return;
        }
      } catch {
        if (!mountedRef.current) return;
        // A transient poll failure is not the export failing — keep polling
        // within the bounded window, then surface the manual check.
      }
      if (!mountedRef.current) return;
      if (pollAttemptsRef.current >= POLL_MAX_ATTEMPTS) {
        setPollExhausted(true);
        return;
      }
      pollTimerRef.current = setTimeout(() => void pollStatus(id), POLL_INTERVAL_MS);
    },
    [applyStatus],
  );

  const handleRequestExport = useCallback(async () => {
    if (!currentUser?.id) {
      show(ts('dataExport.signInRequired'), 'error');
      return;
    }
    stopPolling();
    setFlow('requesting');
    setFlowError(null);
    setPollExhausted(false);
    setDownloadUrl(null);
    setExpiresAt(null);
    try {
      const result = await requestAsyncDataExport();
      if (!mountedRef.current) return;
      setRequestId(result.requestId);
      pollAttemptsRef.current = 0;
      setFlow('processing');
      // The worker usually completes in seconds; start polling shortly after
      // the request lands rather than hammering the status endpoint.
      pollTimerRef.current = setTimeout(() => void pollStatus(result.requestId), POLL_INTERVAL_MS);
    } catch (error) {
      if (!mountedRef.current) return;
      const parsed = parseApiError(error, ts('dataExport.requestFailed'));
      setFlowError(parsed.message);
      setFlow('error');
      haptic.light();
    }
  }, [currentUser?.id, show, ts, haptic, stopPolling, pollStatus]);

  const handleCheckStatus = useCallback(async () => {
    if (!requestId) return;
    setPollExhausted(false);
    try {
      const result = await fetchDataExportRequestStatus(requestId);
      if (!mountedRef.current) return;
      if (!applyStatus(result.status, result.downloadUrl, result.expiresAt)) {
        // Still processing — resume the bounded poll loop.
        pollAttemptsRef.current = 0;
        pollTimerRef.current = setTimeout(() => void pollStatus(requestId), POLL_INTERVAL_MS);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      const parsed = parseApiError(error, ts('dataExport.statusCheckFailed'));
      show(parsed.message, 'error');
      setPollExhausted(true);
    }
  }, [requestId, applyStatus, pollStatus, show, ts]);

  const handleOpenDownload = useCallback(async () => {
    if (!downloadUrl) return;
    setIsOpeningLink(true);
    try {
      const canOpen = await Linking.canOpenURL(downloadUrl);
      if (!canOpen) {
        show(ts('dataExport.linkUnavailable'), 'error');
        return;
      }
      await Linking.openURL(downloadUrl);
      haptic.medium();
    } catch {
      show(ts('dataExport.linkUnavailable'), 'error');
    } finally {
      if (mountedRef.current) setIsOpeningLink(false);
    }
  }, [downloadUrl, show, ts, haptic]);

  // ── Instant inline export — secondary path, real payload → file → share ──
  const handleInstantExport = useCallback(async () => {
    if (!currentUser?.id) {
      show(ts('dataExport.signInRequired'), 'error');
      return;
    }
    setInstantLoading(true);
    try {
      const result = await requestDataExport();
      if (!mountedRef.current) return;
      setInstantResult(result);
      haptic.medium();
    } catch (error) {
      const parsed = parseApiError(error, ts('dataExport.requestFailed'));
      show(parsed.message, 'error');
      haptic.light();
    } finally {
      if (mountedRef.current) setInstantLoading(false);
    }
  }, [currentUser?.id, show, ts, haptic]);

  const handleDownloadInstant = useCallback(async () => {
    if (!instantResult?.exportPayload) {
      return;
    }
    setIsDownloading(true);
    try {
      const fileName = `thryftverse-export-${instantResult.requestId}.json`;
      const file = new File(Paths.cache, fileName);
      file.write(JSON.stringify(instantResult.exportPayload, null, 2));
      await Share.open({
        url: file.uri,
        failOnCancel: false,
        type: 'application/json',
        title: ts('dataExport.shareTitle'),
      });
      haptic.medium();
    } catch (error) {
      const parsed = parseApiError(error, ts('dataExport.saveFailed'));
      show(parsed.message, 'error');
      haptic.light();
    } finally {
      if (mountedRef.current) setIsDownloading(false);
    }
  }, [instantResult, show, ts, haptic]);

  const exportedCategories = useMemo(() => {
    if (!instantResult?.categories) {
      return [];
    }
    return instantResult.categories.filter((c) => c.count > 0);
  }, [instantResult?.categories]);

  const expiresLabel = useMemo(() => {
    if (!expiresAt) return null;
    const date = new Date(expiresAt);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleString();
  }, [expiresAt]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={ts('dataExport.title')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      {/* ── What's included — flat rows, no card wrapper ── */}
      {flow === 'idle' || flow === 'requesting' || flow === 'error' ? (
        <SettingsSection
          title={ts('dataExport.includedTitle')}
          description={ts('dataExport.includedDescription')}
        >
          {DATA_CATEGORIES.map((category, i) => (
            <SettingsRow
              key={category.titleKey}
              icon={category.icon}
              title={ts(category.titleKey)}
              subtitle={ts(category.detailKey)}
              isFirst={i === 0}
              isLast={i === DATA_CATEGORIES.length - 1}
            />
          ))}
        </SettingsSection>
      ) : null}

      {/* ── Flow states ── */}
      {flow === 'requesting' || flow === 'processing' ? (
        <>
          <FlagshipState
            variant="loading"
            title={ts('dataExport.processingTitle')}
            subtitle={
              pollExhausted
                ? ts('dataExport.processingStaleSubtitle')
                : ts('dataExport.processingSubtitle')
            }
          />
          {requestId ? (
            <SettingsSection title={ts('dataExport.requestSummaryTitle')}>
              <SettingsRow
                title={ts('dataExport.requestIdLabel')}
                subtitle={requestId}
                isFirst
                isLast
              />
            </SettingsSection>
          ) : null}
          {pollExhausted ? (
            <SettingsInfoBanner
              tone="info"
              icon="info"
              title={ts('dataExport.stillProcessingTitle')}
              description={ts('dataExport.stillProcessingBody')}
            />
          ) : null}
        </>
      ) : null}

      {/* Ready — the link is real: it exists only because the status
          endpoint returned 'completed' with a live signed URL. */}
      {flow === 'ready' && downloadUrl ? (
        <>
          <SettingsInfoBanner
            tone="success"
            icon="checkmark-circle"
            title={ts('dataExport.readyTitle')}
            description={
              expiresLabel
                ? ts('dataExport.readyExpires', { time: expiresLabel })
                : ts('dataExport.readyBody')
            }
          />
          <SettingsSection title={ts('dataExport.requestSummaryTitle')}>
            <SettingsRow
              title={ts('dataExport.requestIdLabel')}
              subtitle={requestId ?? ''}
              isFirst
              isLast
            />
          </SettingsSection>
        </>
      ) : null}

      {/* Expired — the signed URL lapsed. Honest: never offer the dead link. */}
      {flow === 'expired' ? (
        <SettingsInfoBanner
          tone="warning"
          icon="alert-circle-outline"
          title={ts('dataExport.expiredTitle')}
          description={ts('dataExport.expiredBody')}
        />
      ) : null}

      {/* Error — request or worker failure surfaced verbatim */}
      {flow === 'error' ? (
        <SettingsInfoBanner
          tone="error"
          icon="alert-circle-outline"
          title={ts('dataExport.failedTitle')}
          description={flowError ?? ts('dataExport.failedBody')}
        />
      ) : null}

      {/* ── Instant export summary (secondary path result) ── */}
      {instantResult ? (
        <SettingsSection
          title={ts('dataExport.instantSummaryTitle')}
          description={ts('dataExport.instantSummaryRecords', { count: instantResult.estimatedRecords })}
        >
          <SettingsRow
            title={ts('dataExport.requestIdLabel')}
            subtitle={instantResult.requestId}
            isFirst
            isLast={exportedCategories.length === 0}
          />
          {exportedCategories.map((category, i) => (
            <SettingsRow
              key={category.key}
              title={ts(category.labelKey)}
              value={String(category.count)}
              isFirst={false}
              isLast={i === exportedCategories.length - 1}
            />
          ))}
        </SettingsSection>
      ) : null}

      {/* ── Actions ── */}
        <View style={[styles.actionSection, { paddingBottom: insets.bottom + Space.lg }]}>
          {flow === 'ready' && downloadUrl ? (
            <>
              <AppButton
                title={isOpeningLink ? ts('dataExport.openingLink') : ts('dataExport.openLink')}
                variant="primary"
                size="lg"
                onPress={handleOpenDownload}
                loading={isOpeningLink}
                disabled={isOpeningLink}
                hapticFeedback="medium"
                accessibilityLabel={ts('dataExport.openLinkA11y')}
                style={styles.fullWidth}
              />
              <AppButton
                title={ts('dataExport.requestNew')}
                variant="secondary"
                size="md"
                onPress={handleRequestExport}
                hapticFeedback="medium"
                style={styles.fullWidth}
              />
              <AppButton
                title={ts('common:buttons.done')}
                variant="ghost"
                size="md"
                onPress={() => navigation.goBack()}
                hapticFeedback="light"
                style={styles.fullWidth}
              />
            </>
          ) : flow === 'error' ? (
            <>
              <AppButton
                title={ts('common:buttons.retry')}
                variant="primary"
                size="lg"
                onPress={handleRequestExport}
                hapticFeedback="medium"
                style={styles.fullWidth}
              />
              <AppButton
                title={ts('common:buttons.done')}
                variant="ghost"
                size="md"
                onPress={() => navigation.goBack()}
                hapticFeedback="light"
                style={styles.fullWidth}
              />
            </>
          ) : flow === 'expired' ? (
            <AppButton
              title={ts('dataExport.requestNew')}
              variant="primary"
              size="lg"
              onPress={handleRequestExport}
              hapticFeedback="medium"
              style={styles.fullWidth}
            />
          ) : flow === 'processing' ? (
            pollExhausted ? (
              <>
                <AppButton
                  title={ts('dataExport.checkStatus')}
                  variant="primary"
                  size="lg"
                  onPress={handleCheckStatus}
                  hapticFeedback="medium"
                  style={styles.fullWidth}
                />
                <AppButton
                  title={ts('common:buttons.done')}
                  variant="ghost"
                  size="md"
                  onPress={() => navigation.goBack()}
                  hapticFeedback="light"
                  style={styles.fullWidth}
                />
              </>
            ) : (
              <AppButton
                title={ts('dataExport.processingTitle')}
                variant="secondary"
                size="lg"
                disabled
                style={styles.fullWidth}
              />
            )
          ) : flow === 'requesting' ? (
            <AppButton
              title={ts('dataExport.requesting')}
              variant="secondary"
              size="lg"
              disabled
              style={styles.fullWidth}
            />
          ) : (
            <>
              <AppButton
                title={ts('dataExport.requestExport')}
                variant="primary"
                size="lg"
                onPress={handleRequestExport}
                hapticFeedback="medium"
                accessibilityLabel={ts('dataExport.requestExportA11y')}
                style={styles.fullWidth}
              />
              {instantResult ? (
                <AppButton
                  title={isDownloading ? ts('common:mediaUpload.preparing') : ts('dataExport.downloadJson')}
                  variant="secondary"
                  size="lg"
                  onPress={handleDownloadInstant}
                  loading={isDownloading}
                  disabled={isDownloading}
                  hapticFeedback="medium"
                  style={styles.fullWidth}
                />
              ) : (
                <AppButton
                  title={instantLoading ? ts('dataExport.instantGenerating') : ts('dataExport.instantExport')}
                  variant="secondary"
                  size="lg"
                  onPress={handleInstantExport}
                  loading={instantLoading}
                  disabled={instantLoading}
                  hapticFeedback="medium"
                  accessibilityLabel={ts('dataExport.instantExportA11y')}
                  style={styles.fullWidth}
                />
              )}
            </>
          )}
        </View>
    </FlagshipScreen>
  );
}

function createStyles(_colors: ThemeColors) {
  return StyleSheet.create({
    actionSection: {
      gap: Space.sm,
      marginTop: Space.sm,
    },
    fullWidth: {
      width: '100%',
    },
  });
}
