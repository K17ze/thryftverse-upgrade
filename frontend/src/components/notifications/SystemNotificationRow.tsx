import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  NotificationRowBase,
  NotificationStatusIcon,
  NotificationActionButton,
  NotificationThumbnail } from './NotificationRowBase';
import {
  FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// SystemNotificationRow — resolution / dispute / system events
// ---------------------------------------------------------------------------
// Covers: resolution_opened, resolution_status_changed, generic system events.
// Layout: status icon → subject + status → optional "Respond" action button
// ---------------------------------------------------------------------------

export interface SystemNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  inAttentionSection?: boolean;
  onPress: () => void;
  onAction?: () => void;
  /** Quiet action affordance for action-required events without a bespoke
   *  trailing action — rendered as a text line under the body. */
  actionLabel?: string;
  onActionPress?: () => void;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface SystemVisual {
  icon: IoniconsGlyphName;
  accentKey: 'warningText' | 'dangerText' | 'brand';
  statusLabel: string;
  actionLabel?: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

function resolveSystemVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): SystemVisual {
  switch (eventType) {
    case 'resolution_opened':
      return { icon: 'alert-circle-outline', accentKey: 'warningText', statusLabel: t('rows.system.disputeOpened'), actionLabel: t('actions.respond') };
    case 'resolution_status_changed':
      return { icon: 'document-text-outline', accentKey: 'brand', statusLabel: t('rows.system.statusUpdated') };
    default:
      return { icon: 'information-circle-outline', accentKey: 'brand', statusLabel: t('rows.system.systemUpdate') };
  }
}

export function SystemNotificationRow({
  event,
  time,
  aggregatedCount,
  inAttentionSection = false,
  onPress,
  onAction,
  actionLabel,
  onActionPress,
  accessibilityActions,
  onAccessibilityAction }: SystemNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const visual = useMemo(() => resolveSystemVisual(event.eventType, t), [event.eventType, t]);
  const accentColor = colors[visual.accentKey] ?? colors.brand;
  const isUnread = !event.readAt;

  // Title vs Body deduplication:
  const titleText = event.title || visual.statusLabel;
  const rawBody = event.body?.trim();
  const bodyText = rawBody && rawBody !== titleText
    ? rawBody
    : visual.statusLabel !== titleText
      ? visual.statusLabel
      : event.eventType.replace(/_/g, ' ');

  const objectImage = event.objectRef?.imageUrl ?? event.imageUrl;

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${event.requiresAction ? t('a11y.actionRequired') : ''}${titleText}. ${bodyText}. ${time}${visual.actionLabel ? `. ${t('a11y.button', { label: visual.actionLabel })}` : ''}`;

  const leading = (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  const trailing = visual.actionLabel && event.requiresAction ? (
    <NotificationActionButton
      label={visual.actionLabel}
      onPress={onAction ?? onPress}
      colors={colors}
      variant="primary"
    />
  ) : objectImage ? (
    <NotificationThumbnail
      uri={objectImage}
      colors={colors}
      fallbackIcon="information-circle-outline"
      size={44}
    />
  ) : undefined;

  return (
    <NotificationRowBase
      event={event}
      time={time}
      aggregatedCount={aggregatedCount}
      inAttentionSection={inAttentionSection}
      onPress={onPress}
      actionLabel={visual.actionLabel && event.requiresAction ? undefined : actionLabel}
      onActionPress={visual.actionLabel && event.requiresAction ? undefined : onActionPress}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      trailing={trailing}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={1}>
        {titleText}
      </Text>
      <Text style={styles.body} numberOfLines={2}>
        {bodyText}
      </Text>
    </NotificationRowBase>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    title: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      flexShrink: 1 },
    titleUnread: {
      color: colors.textPrimary,
      fontFamily: FontFamily.semibold },
    body: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.regular,
      color: colors.textSecondary,
      lineHeight: TypographyV2.body.lineHeight } });
}
