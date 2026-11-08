/**
 * CoOwnPriceAlertsScreen — manage Co-Own asset price alerts.
 *
 * A list of alerts grouped by what the user can still do with them: active ones can be paused,
 * paused ones re-enabled, triggered ones re-armed. No dashboard — just the alerts themselves.
 * Per doc 50: one dominant action per row, one destructive action (delete with confirm), server
 * truth via API.
 *
 * Every row states the alert the way it was authored. The stored alert is a GBP amount
 * (`coown_price_alerts.target_price_gbp_minor`, pence) and the evaluator measures it against a GBP
 * price mark, so the row names that denomination whenever the number it draws has been converted or
 * expressed in 1ZE for the reader's display settings; the primary amount stays in the reader's
 * currency because browsing in one's own currency is the point of having it, and the note beside it
 * says what the target actually is. The comparison basis is the evaluator's real precedence rather
 * than one half of it, and the direction words come from the same helper the creation sheet and the
 * confirmation toast use, so the list, the form and the notification cannot describe three
 * different objects.
 *
 * A triggered alert is a state, not an end: routes/coOwn.ts:900-909 clears `triggered_at` when the
 * alert is re-activated and advances `activation_seq` so the next crossing produces a new
 * notification instead of colliding with the previous activation's deduplication keys. The API the
 * screen already imports performs that. The row now offers it.
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control, Stroke, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { CoOwnActivitySkeleton } from '../components/coown/CoOwnSkeletons';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import {
  fetchCoOwnPriceAlerts,
  deleteCoOwnPriceAlert,
  toggleCoOwnPriceAlert,
  type CoOwnPriceAlert,
} from '../services/marketApi';
import { RootStackParamList } from '../navigation/types';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import { CoOwnOfflineBanner } from '../components/coown';
import { readerLocale } from '../utils/readerLocale';
import { formatFiatAmount } from '../utils/currency';
import {
  alertBasisNote,
  alertDeleteCopy,
  alertDenominationNote,
  alertDirectionPhrase,
  alertNeedsDenominationNote,
  alertRowSummary,
  PRICE_ALERT_DENOMINATION,
} from '../components/coown/priceAlertAuthoring';
import { IconSize } from '../theme/iconTokens';

type Props = NativeStackScreenProps<RootStackParamList, 'CoOwnPriceAlerts'>;

/** Which group a row is rendered in, which decides the actions it offers and what it says about itself. */
type RowState = 'active' | 'paused' | 'triggered';

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' });
}

/**
 * The line a row draws about its own history, and the same line it says out loud. Active rows state
 * when the alert was created; a paused row states that it is paused; a triggered row states the day
 * the notification went out, which is the fact the user is reading the list for.
 */
function stateLine(alert: CoOwnPriceAlert, state: RowState): string {
  if (state === 'paused') return 'Paused';
  if (state === 'triggered') {
    return alert.triggeredAt ? `Triggered ${formatDate(alert.triggeredAt)}` : 'Triggered';
  }
  return `Created ${formatDate(alert.createdAt)}`;
}

/**
 * One row in any group. The three groups differ only in what they say about the alert and which
 * controls they offer; the amount, its currency, the direction and the comparison basis are the same
 * statements, so they are written once here rather than three times in three copies of the markup.
 */
function AlertRow(props: {
  alert: CoOwnPriceAlert;
  state: RowState;
  styles: ReturnType<typeof createStyles>;
  colors: ThemeColors;
  priceText: string;
  nativePriceText: string;
  showDenomination: boolean;
  isToggling: boolean;
  onOpenAsset: () => void;
  onToggle: () => void;
  onReArm: () => void;
  onDelete: () => void;
}) {
  const {
    alert,
    state,
    styles,
    colors,
    priceText,
    nativePriceText,
    showDenomination,
    isToggling,
    onOpenAsset,
    onToggle,
    onReArm,
    onDelete,
  } = props;

  const isAbove = alert.condition === 'above';
  const isTriggered = state === 'triggered';
  const isPaused = state === 'paused';
  const badgeColor = isTriggered
    ? colors.warningText
    : isPaused
      ? colors.textMuted
      : isAbove
        ? colors.successText
        : colors.dangerText;
  const badgeBackground = isTriggered
    ? colors.warningSubtle
    : isPaused || !alert.active
      ? colors.surfaceAlt
      : isAbove
        ? colors.successSubtle
        : colors.dangerSubtle;

  return (
    <View>
      <View style={[styles.alertRow, (isPaused || isTriggered) && { opacity: isTriggered ? 0.65 : 0.6 }]}>
        <Pressable
          style={({ pressed }) => [styles.alertInfo, pressed && { opacity: 0.85 }]}
          onPress={onOpenAsset}
          accessibilityRole="button"
          accessibilityLabel={alertRowSummary(alert.condition, nativePriceText, stateLine(alert, state))}
          hitSlop={Control.glyphHitSlop}>
          <View style={[styles.conditionBadge, { backgroundColor: badgeBackground }]}>
            <AppIcon
              name={isTriggered ? 'checkmark' : isAbove ? 'arrow-up' : 'arrow-down'}
              size="sm"
              color={badgeColor}
              decorative
            />
          </View>
          <View style={styles.alertText}>
            <Text style={styles.alertCondition}>
              {alertDirectionPhrase(alert.condition)}
            </Text>
            <Text style={styles.alertPrice}>
              {priceText}
            </Text>
            {/* The alert is stored in one currency. When the reader's display settings put a
                different unit on this row, the row says which currency the target is really in and
                what it is in that currency - the same disclosure a typed Price carries in the
                reference model. */}
            {showDenomination && (
              <Text style={styles.alertDenomination}>
                {alertDenominationNote(nativePriceText)}
              </Text>
            )}
            <Text style={styles.alertDate}>{stateLine(alert, state)}</Text>
            <Text style={styles.alertBasis}>{alertBasisNote()}</Text>
          </View>
        </Pressable>

        {isTriggered ? (
          /* Re-arm: the backend clears triggered_at and advances activation_seq, so the alert
              evaluates again and its next crossing produces a new notification. */
          <Pressable
            style={({ pressed }) => [styles.reArmBtn, pressed && { opacity: 0.7 }]}
            onPress={onReArm}
            accessibilityRole="button"
            accessibilityLabel="Re-arm alert"
          >
            <Text style={[styles.reArmLabel, { color: colors.brand }]}>Re-arm</Text>
          </Pressable>
        ) : (
          /* Enable/disable toggle */
          <Pressable
            style={({ pressed }) => [styles.toggleTarget, pressed && { opacity: 0.7 }]}
            onPress={onToggle}
            disabled={isToggling}
            accessibilityRole="switch"
            accessibilityState={{ checked: alert.active, busy: isToggling }}
            accessibilityLabel={alert.active ? 'Pause alert' : 'Enable alert'}
          >
            {isToggling ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <View style={[styles.toggleTrack, { borderColor: alert.active ? colors.brand : colors.border, backgroundColor: alert.active ? colors.brandSubtle : colors.surfaceAlt }]}>
                <View style={[styles.toggleThumb, { backgroundColor: alert.active ? colors.brand : colors.textMuted, alignSelf: alert.active ? 'flex-end' : 'flex-start' }]} />
              </View>
            )}
          </Pressable>
        )}

        {/* Delete */}
        <Pressable
          style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.5 }]}
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel="Delete alert"
          hitSlop={HitSlop.around(IconSize.compact)}
        >
          <AppIcon concept="delete" size="compact" color="dangerText" decorative />
        </Pressable>
      </View>
    </View>
  );
}

export default function CoOwnPriceAlertsScreen({ navigation }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const { formatFromFiat, currencyCode, displayMode } = useFormattedPrice();

  // Browsing in one's own currency is the point of having it, so the primary amount is converted for
  // display. The alert itself is not: it is stored in pence in one currency (routes/coOwn.ts:819,
  // 106_user_settings_privacy.sql:56), so whenever the row draws a different unit the row names the
  // currency the target is in and its amount there.
  const formatAlertPrice = React.useCallback(
    (minor: number) => formatFromFiat(minor / 100, PRICE_ALERT_DENOMINATION),
    [formatFromFiat]
  );
  const formatAlertTarget = React.useCallback(
    (minor: number) => formatFiatAmount(minor / 100, PRICE_ALERT_DENOMINATION),
    []
  );
  const showDenomination = alertNeedsDenominationNote(displayMode, currencyCode);

  const [alerts, setAlerts] = React.useState<CoOwnPriceAlert[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [togglingIds, setTogglingIds] = React.useState<Set<string>>(new Set());
  const [confirmSheet, setConfirmSheet] = React.useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: 'Confirm', cancelLabel: 'Cancel', onConfirm: () => {}, variant: 'default' });

  const load = React.useCallback(async () => {
    try {
      setError(null);
      const data = await fetchCoOwnPriceAlerts();
      setAlerts(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load price alerts');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const markToggling = React.useCallback((id: string, on: boolean) => {
    setTogglingIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleToggle = React.useCallback(async (alert: CoOwnPriceAlert) => {
    if (togglingIds.has(alert.id)) return;
    const nextActive = !alert.active;
    haptic.light();
    // Optimistic update
    setAlerts((prev) =>
      prev.map((a) => (a.id === alert.id ? { ...a, active: nextActive } : a))
    );
    markToggling(alert.id, true);
    try {
      await toggleCoOwnPriceAlert(alert.id, nextActive);
      show(nextActive ? 'Alert enabled' : 'Alert paused', 'info');
    } catch {
      // Rollback
      setAlerts((prev) =>
        prev.map((a) => (a.id === alert.id ? { ...a, active: !nextActive } : a))
      );
      show('Failed to update alert. Try again.', 'error');
    } finally {
      markToggling(alert.id, false);
    }
  }, [togglingIds, haptic, show, markToggling]);

  const handleReArm = React.useCallback(async (alert: CoOwnPriceAlert) => {
    if (togglingIds.has(alert.id)) return;
    haptic.light();
    // Re-arming is what the PATCH does: active goes back to true, triggered_at clears, and
    // activation_seq advances so the next trigger is a new notification rather than a duplicate of
    // the last one. The row reflects that shape optimistically and rolls it back if the call fails.
    setAlerts((prev) =>
      prev.map((a) => (a.id === alert.id ? { ...a, active: true, triggeredAt: null } : a))
    );
    markToggling(alert.id, true);
    try {
      await toggleCoOwnPriceAlert(alert.id, true);
      haptic.success();
      show('Alert re-armed. It will notify again when the target is met.', 'success');
    } catch {
      setAlerts((prev) =>
        prev.map((a) => (a.id === alert.id ? { ...a, active: false, triggeredAt: alert.triggeredAt } : a))
      );
      show('Failed to re-arm alert. Try again.', 'error');
    } finally {
      markToggling(alert.id, false);
    }
  }, [togglingIds, haptic, show, markToggling]);

  const handleDelete = (alert: CoOwnPriceAlert) => {
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: 'Delete alert?',
      // The amount the alert is stored in, in the currency it is stored in: a confirmation about a
      // deletion should quote the contract, not whichever unit the list rendered it in.
      message: alertDeleteCopy(alert.condition, formatAlertTarget(alert.targetPriceGbpMinor)),
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      onConfirm: async () => {
        try {
          await deleteCoOwnPriceAlert(alert.id);
          haptic.success();
          show('Alert deleted', 'success');
          await load();
        } catch {
          show('Failed to delete alert', 'error');
        }
      },
      variant: 'danger',
    });
  };

  if (isLoading) {
    return (
      <FlagshipScreen
        header={<FlagshipHeader title="Price Alerts" onBack={() => navigation.goBack()} />}
        scrollEnabled={false}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <CoOwnActivitySkeleton />
        </ScrollView>
      </FlagshipScreen>
    );
  }

  const active = alerts.filter((a) => a.active && !a.triggeredAt);
  const paused = alerts.filter((a) => !a.active && !a.triggeredAt);
  const triggered = alerts.filter((a) => a.triggeredAt);

  const openAsset = (assetId: string) => {
    haptic.light();
    navigation.navigate('AssetDetail', { assetId });
  };

  const renderRows = (rows: CoOwnPriceAlert[], state: RowState) =>
    rows.map((alert) => (
      <AlertRow
        key={alert.id}
        alert={alert}
        state={state}
        styles={styles}
        colors={colors}
        priceText={formatAlertPrice(alert.targetPriceGbpMinor)}
        nativePriceText={formatAlertTarget(alert.targetPriceGbpMinor)}
        showDenomination={showDenomination}
        isToggling={togglingIds.has(alert.id)}
        onOpenAsset={() => openAsset(alert.assetId)}
        onToggle={() => void handleToggle(alert)}
        onReArm={() => void handleReArm(alert)}
        onDelete={() => handleDelete(alert)}
      />
    ));

  return (
    <FlagshipScreen
      header={<FlagshipHeader title="Price Alerts" onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
    >
      <CoOwnOfflineBanner isOffline={isOffline} />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<AppRefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); void load(); }} tintColor={colors.textSecondary} />}
        showsVerticalScrollIndicator={false}
      >
        {error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn't load alerts"
            subtitle={error}
            ctaLabel="Retry"
            onCtaPress={() => { setIsLoading(true); void load(); }}
          />
        ) : alerts.length === 0 ? (
          <EmptyState
            icon="notifications-outline"
            title="No price alerts set"
            subtitle="Create alerts from an asset's detail page to get notified when the price moves."
          />
        ) : (
          <>
            {active.length > 0 && (
              <View>
                <Text style={styles.sectionTitle}>Active</Text>
                {renderRows(active, 'active')}
              </View>
            )}

            {paused.length > 0 && (
              <View>
                <Text style={styles.sectionTitle}>Paused</Text>
                {renderRows(paused, 'paused')}
              </View>
            )}

            {triggered.length > 0 && (
              <View>
                <Text style={styles.sectionTitle}>Triggered</Text>
                {renderRows(triggered, 'triggered')}
              </View>
            )}
          </>
        )}
        <View style={{ height: Space.xxl }} />
      </ScrollView>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={confirmSheet.onConfirm}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scrollContent: { paddingHorizontal: Space.md, paddingBottom: ChromeGeometry.screenBottomInset },

    // What the alert is measured against — the evaluator's precedence, not one half of it.
    alertBasis: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs,
    },

    // Currency attribution — quieter than the amount it explains, louder than the metadata beside it.
    alertDenomination: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs,
      fontVariant: ['tabular-nums'],
    },

    // Section headers — flat, no count badge dashboard
    sectionTitle: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      color: colors.textMuted,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing,
      lineHeight: TypographyV2.label.lineHeight,
      marginTop: Space.lg,
      marginBottom: Space.sm,
      paddingHorizontal: Space.xs,
    },

    // Alert rows — flat with hairline separator, no card
    alertRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      minHeight: Control.row,
    },
    alertInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      flex: 1,
    },
    conditionBadge: {
      width: Space.xl + Space.xs,
      height: Space.xl + Space.xs,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
    },
    alertText: { flex: 1 },
    alertCondition: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: TypographyV2.label.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
    },
    alertPrice: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
      marginTop: Space.xxs,
      fontVariant: ['tabular-nums'],
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
    },
    alertDate: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
      lineHeight: TypographyV2.meta.lineHeight,
      marginTop: Space.xxs,
    },

    // Toggle
    toggleTarget: {
      padding: Space.xs,
      minHeight: Control.row,
      justifyContent: 'center',
      alignItems: 'center',
    },
    toggleTrack: {
      width: Space.xxl + Space.xs,
      height: Space.lg + Space.xs,
      borderRadius: Radius.xl,
      borderWidth: Stroke.standard,
      justifyContent: 'center',
      paddingHorizontal: Space.xxsXs,
    },
    toggleThumb: {
      width: Space.mdLg,
      height: Space.mdLg,
      borderRadius: Radius.lg,
    },

    // Re-arm — the action a triggered row offers in the slot a live row uses for its toggle.
    reArmBtn: {
      minHeight: Control.row,
      paddingHorizontal: Space.sm,
      justifyContent: 'center',
      alignItems: 'center',
    },
    reArmLabel: {
      fontSize: TypographyV2.label.size,
      fontFamily: TypographyV2.label.fontFamily,
      letterSpacing: TypographyV2.label.letterSpacing,
      lineHeight: TypographyV2.label.lineHeight,
    },

    // Delete
    deleteBtn: {
      width: Space.xlXxl,
      height: Space.xlXxl,
      justifyContent: 'center',
      alignItems: 'center',
    },
  });
}
