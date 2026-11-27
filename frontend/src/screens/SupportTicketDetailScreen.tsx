import React, { useMemo, useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { LetterSpacing, Radius, RowGeometry, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { useHaptic } from '../hooks/useHaptic';
import { AppStatusPill } from '../components/ui/AppStatusPill';
import { Meta, BodyEmphasis, Caption } from '../components/ui/Text';
import { CommerceOrder, getOrder } from '../services/commerceApi';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { formatFullDate } from '../utils/dateFormat';
import { useSupportTicketDetail } from '../hooks/support/useSupportTicketDetail';
import { orderSupportTopicLabelKey } from '../utils/orderSupportTopicCopy';

type Props = NativeStackScreenProps<RootStackParamList, 'SupportTicketDetail'>;

const STATUS_CONFIG: Record<string, { labelKey: string; tone: 'pending' | 'success' | 'neutral' | 'shipped' | 'paid' | 'delivered' }> = {
  open: { labelKey: 'state.open', tone: 'pending' },
  resolved: { labelKey: 'state.resolved', tone: 'success' },
  closed: { labelKey: 'state.closed', tone: 'neutral' } };

// Created and last-updated dates go through utils/dateFormat.ts. This screen had its own copy of the
// format with 'en-GB' written into it, which is one language's date applied to a ticket opened anywhere.


export default function SupportTicketDetailScreen({ navigation, route }: Props) {
  const { ticketId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();

  const { ticket, loading, loadError, updatingStatus, retry, changeStatus } = useSupportTicketDetail(ticketId);
  const [order, setOrder] = useState<CommerceOrder | null>(null);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  useEffect(() => {
    setOrder(null);
    if (!ticket?.orderId) return;
    let cancelled = false;
    const fetchOrder = async () => {
      try {
        const fetched = await getOrder(ticket.orderId);
        if (!cancelled) setOrder(fetched);
      } catch {
        // Order context unavailable
      }
    };
    void fetchOrder();
    return () => { cancelled = true; };
  }, [ticket?.orderId]);

  const config = ticket ? STATUS_CONFIG[ticket.status] : null;

  const handleClose = useCallback(() => {
    if (!ticket) return;
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: t('ticket.closeTitle'),
      message: t('ticket.closeBody'),
      confirmLabel: t('ticket.closeConfirm'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          const changed = await changeStatus('closed');
          if (!changed) return;
          show(t('ticket.closedToast'), 'info');
        } catch {
          show(t('ticket.closeError'), 'error');
        }
      } });
  }, [ticket, haptic, changeStatus, show, setConfirmSheet, t]);

  const handleReopen = useCallback(async () => {
    if (!ticket) return;
    haptic.medium();
    try {
      const changed = await changeStatus('open');
      if (!changed) return;
      show(t('ticket.reopenedToast'), 'success');
    } catch {
      show(t('ticket.reopenError'), 'error');
    }
  }, [ticket, haptic, changeStatus, show, t]);

  if (loading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.ticket')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState variant="loading" />
      </FlagshipScreen>
    );
  }

  if (loadError) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.ticket')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState
          variant="error"
          title={t('help.loadError')}
          actionLabel={t('help.retry')}
          onAction={() => { void retry(); }}
        />
      </FlagshipScreen>
    );
  }

  if (!ticket) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.ticket')} onBack={() => navigation.goBack()} />}
      >
        <View style={styles.center}>
          <AppIcon concept="help" size="display" color="textMuted" decorative />
          <Text style={styles.emptyTitle}>{t('ticket.notFound')}</Text>
          <Text style={styles.emptySub}>{t('ticket.notFoundSub')}</Text>
        </View>
      </FlagshipScreen>
    );
  }

  const createdDate = formatFullDate(ticket.createdAt);
  const topicLabelKey = orderSupportTopicLabelKey(ticket.topicId);
  const updatedDate = formatFullDate(ticket.updatedAt);

  const evidenceUrls = ticket.evidenceMediaUrls ?? [];

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('header.ticket')} onBack={() => navigation.goBack()} />}
      contentStyle={{ gap: Space.lg }}
    >
        {/* Order context — flat section, no card chrome */}
        {order && (
          <View style={styles.orderContextCard}>
            <View style={styles.orderContextRow}>
              {order.listingImageUrl && (
                <CachedImage
                  uri={getListingCoverUri([order.listingImageUrl], '')}
                  style={styles.orderContextThumb}
                  contentFit="cover"
                />
              )}
              <View style={styles.orderContextInfo}>
                <Text style={styles.orderContextTitle} numberOfLines={2}>{order.listingTitle}</Text>
                <Text style={styles.orderContextMeta}>
                  {t('ticket.orderId', { id: ticket.orderId.slice(-8).toUpperCase() })}
                </Text>
                <Text style={styles.orderContextStatus}>{order.status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</Text>
              </View>
            </View>
          </View>
        )}

        {/* Status header — flat canvas, no nested surface */}
        <View>
          <View style={styles.statusHeader}>
            <AppIcon
              name={ticket.status === 'open' ? 'time-outline' : ticket.status === 'resolved' ? 'checkmark-circle-outline' : 'close-circle-outline'}
              size="xl"
              color={ticket.status === 'resolved' ? 'successText' : ticket.status === 'closed' ? 'textMuted' : 'brand'}
              decorative
            />
            <View style={{ flex: 1 }}>
              <BodyEmphasis style={styles.statusTitle}>{topicLabelKey ? t(topicLabelKey) : ticket.topicLabel}</BodyEmphasis>
              <Caption color={colors.textMuted} style={styles.statusId}>
                {t('ticket.ticketId', { id: ticket.id.slice(-8).toUpperCase() })}
              </Caption>
            </View>
            {config && (
              <AppStatusPill
                variant="block"
                tone={config.tone}
                label={t(config.labelKey)}
                icon={
                  ticket.status === 'open'
                    ? 'time-outline'
                    : ticket.status === 'resolved'
                    ? 'checkmark-circle-outline'
                    : 'close-circle-outline'
                }
              />
            )}
          </View>

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Meta color={colors.textMuted}>{t('ticket.orderLabel').toUpperCase()}</Meta>
              <Text style={styles.metaValue}>#{ticket.orderId.slice(-8).toUpperCase()}</Text>
            </View>
            <View style={styles.metaItem}>
              <Meta color={colors.textMuted}>{t('ticket.dateLabel').toUpperCase()}</Meta>
              <Text style={styles.metaValue}>{createdDate}</Text>
            </View>
          </View>

        </View>

        {/* Details */}
        <View>
          <Meta color={colors.textMuted} style={styles.sectionLabel}>{t('ticket.details').toUpperCase()}</Meta>
          <View style={styles.detailsCard}>
            <Text style={styles.detailsText}>{ticket.details}</Text>
          </View>
        </View>

        {/* Evidence */}
        {evidenceUrls.length > 0 && (
          <View>
            <Meta color={colors.textMuted} style={styles.sectionLabel}>{t('ticket.evidence').toUpperCase()}</Meta>
            <View style={styles.evidenceCard}>
              <View style={styles.evidenceThumbs}>
                {evidenceUrls.map((uri) => (
                  <CachedImage key={uri} uri={uri} style={styles.evidenceThumb} contentFit="cover" />
                ))}
              </View>
            </View>
          </View>
        )}

        {/* Timeline — the ticket record only carries two truthful facts
            (submitted at createdAt, current status at updatedAt). No
            fabricated intermediate "under review" theatre: nothing else is
            emitted by the /support/tickets contract, so nothing else is
            rendered. */}
        <View>
          <Meta color={colors.textMuted} style={styles.sectionLabel}>{t('ticket.timeline').toUpperCase()}</Meta>
          <View style={styles.timeline}>
            <View style={styles.timelineEntry}>
              <View style={styles.timelineRail}>
                <View style={styles.timelineDot} />
                <View style={styles.timelineConnector} />
              </View>
              <View style={styles.timelineBody}>
                <View style={styles.timelineTitleRow}>
                  <AppIcon concept="flag" size="xs" color="textSecondary" decorative />
                  <Text style={styles.timelineItemTitle}>{t('ticket.submitted')}</Text>
                </View>
                <Text style={styles.timelineItemDate}>{createdDate}</Text>
              </View>
            </View>
            <View style={styles.timelineEntry}>
              <View style={styles.timelineRail}>
                <View style={styles.timelineDot} />
              </View>
              <View style={styles.timelineBody}>
                <View style={styles.timelineTitleRow}>
                  <AppIcon
                    name={ticket.status === 'open' ? 'time-outline' : ticket.status === 'resolved' ? 'checkmark-circle-outline' : 'close-circle-outline'}
                    size="xs"
                    color="textSecondary"
                    decorative
                  />
                  <Text style={styles.timelineItemTitle}>
                    {t(config?.labelKey ?? 'state.open')}
                  </Text>
                </View>
                <Text style={styles.timelineItemDate}>{updatedDate}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Actions */}
        <View style={styles.actionsCard}>
          {ticket.status === 'open' && (
            <AppButton
              title={t('ticket.closeAction')}
              variant="secondary"
              size="lg"
              icon={<AppIcon concept="close-circle" size="sm" color="textPrimary" decorative />}
              style={styles.actionBtn}
              onPress={handleClose}
              loading={updatingStatus}
              disabled={updatingStatus}
              hapticFeedback="medium"
              accessibilityLabel={t('ticket.closeA11y')}
            />
          )}
          {ticket.status !== 'open' && (
            <AppButton
              title={t('ticket.reopenAction')}
              variant="primary"
              size="lg"
              icon={<AppIcon concept="refresh" size="sm" color="background" decorative />}
              style={styles.actionBtn}
              onPress={handleReopen}
              loading={updatingStatus}
              disabled={updatingStatus}
              hapticFeedback="medium"
              accessibilityLabel={t('ticket.reopenA11y')}
            />
          )}

          <AnimatedPressable
            style={styles.orderLink}
            onPress={() => navigation.navigate('OrderDetail', { orderId: ticket.orderId })}
            activeOpacity={0.7}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={t('ticket.viewOrder')}
          >
            <AppIcon concept="cart" size="sm" color="textSecondary" decorative />
            <Text style={styles.orderLinkText}>{t('ticket.viewOrder')}</Text>
            <AppIcon concept="forward" size="sm" color="textMuted" decorative />
          </AnimatedPressable>
        </View>

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('ticket.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Space.xl,
    gap: Space.md },
  emptyTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    color: colors.textPrimary,
    marginTop: Space.sm },
  emptySub: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    textAlign: 'center' },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  statusTitle: {
    fontSize: TypographyV2.screenTitle.size,
    color: colors.textPrimary,
    marginBottom: Space.xxs },
  statusId: {
    letterSpacing: TypographyV2.label.letterSpacing },
  metaRow: {
    flexDirection: 'row',
    gap: Space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: Space.md,
    marginTop: Space.md },
  metaItem: {
    gap: Space.xs },
  metaValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  sectionLabel: {
    marginLeft: Space.sm,
    letterSpacing: LetterSpacing.caps,
    marginBottom: Space.sm },
  detailsCard: {
    padding: Space.lg },
  detailsText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    lineHeight: TypographyV2.body.lineHeight + 4 },
  actionsCard: {
    gap: Space.md },
  actionBtn: {
    width: '100%' },
  orderLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg },
  orderLinkText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  orderContextCard: {
    padding: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  orderContextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  orderContextThumb: {
    width: Space.xl + Space.xl - 4,
    height: Space.xl + Space.xl - 4,
    borderRadius: Radius.md },
  orderContextInfo: {
    flex: 1,
    gap: Space.xxs },
  orderContextTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  orderContextMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  orderContextStatus: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand,
    textTransform: 'capitalize' },
  evidenceCard: {
    padding: Space.md },
  evidenceThumbs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  evidenceThumb: {
    width: Space.xxl + Space.xl,
    height: Space.xxl + Space.xl,
    borderRadius: Radius.md },
  // ── Timeline — flat vertical line with dots, no card wrapper ──
  timeline: {
    paddingVertical: Space.xs },
  timelineEntry: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    // A row states the target it offers from the published rung; the number was already right, the name was
    // missing.
    minHeight: RowGeometry.target },
  timelineRail: {
    width: Space.md,
    alignItems: 'center',
    paddingTop: Space.xs },
  timelineDot: {
    width: Space.sm,
    height: Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.brand },
  timelineConnector: {
    width: Stroke.hairline,
    flex: 1,
    minHeight: Space.lg,
    backgroundColor: colors.border,
    marginTop: Space.xxs },
  timelineBody: {
    flex: 1,
    paddingBottom: Space.lg,
    marginLeft: Space.sm },
  timelineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  timelineItemTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  timelineItemDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginTop: Space.xxs } });
}
