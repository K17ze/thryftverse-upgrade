import React, { useMemo } from 'react';
import { Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  NotificationRowBase,
  NotificationStatusIcon,
  NotificationThumbnail,
  type NotificationInlineAction } from './NotificationRowBase';
import {
  FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import {
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';

// ---------------------------------------------------------------------------
// SystemNotificationRow — resolution / support / platform system events
// ---------------------------------------------------------------------------
// Covers every union member whose registry semanticRole is 'system':
// resolution_*, review_moderated, scheduled_publication_*, support.*,
// ops_alert, safety_outcome, generic. Each type owns a distinct icon
// metaphor; the information-circle default is for unregistered types only.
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
  /** Structured inline verbs (route-contract actions[]) — replaces the
   *  single action affordance when present. */
  inlineActions?: NotificationInlineAction[];
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

interface SystemVisual {
  icon: IoniconsGlyphName;
  accentKey: 'warningText' | 'dangerText' | 'brand' | 'successText';
  statusLabel: string;
  actionLabel?: string;
}

/** The app's namespaced t — keys resolve against the notifications
 *  namespace (plus common), not the legacy flat translation namespace. */
type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

/**
 * Per-type icon/accent/label resolution for system-role events. Exported so
 * the coverage test can audit every system union member without rendering.
 * The default branch (information-circle) is the marker for genuinely
 * unregistered event types — registered types each own a distinct metaphor.
 */
export function resolveSystemVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): SystemVisual {
  const label = (key: string) => String(t(`rows.system.${key}`));
  switch (eventType) {
    case 'resolution_opened':
      return { icon: 'alert-circle-outline', accentKey: 'warningText', statusLabel: label('disputeOpened'), actionLabel: t('actions.respond') };
    case 'resolution_status_changed':
      return { icon: 'document-text-outline', accentKey: 'brand', statusLabel: label('statusUpdated') };
    case 'review_moderated':
      // Moderation hid the review — the eye-off metaphor reads "taken down".
      return { icon: 'eye-off-outline', accentKey: 'warningText', statusLabel: label('reviewModerated') };
    case 'scheduled_publication_success':
      // The scheduled post went out — send.
      return { icon: 'send-outline', accentKey: 'successText', statusLabel: label('publicationSuccess') };
    case 'scheduled_publication_blocked':
      // Held back by a gate (rules/moderation) — the raised hand.
      return { icon: 'ban-outline', accentKey: 'warningText', statusLabel: label('publicationBlocked') };
    case 'scheduled_publication_failed':
      return { icon: 'close-circle-outline', accentKey: 'dangerText', statusLabel: label('publicationFailed') };
    case 'support.operator_reply':
      return { icon: 'chatbubble-ellipses-outline', accentKey: 'brand', statusLabel: label('operatorReply') };
    case 'support.information_requested':
      // Support is waiting on the customer — the help glyph plus the reply
      // affordance mirrors resolveCardActionLabel's actions.reply.
      return { icon: 'help-circle-outline', accentKey: 'warningText', statusLabel: label('infoRequested'), actionLabel: t('actions.reply') };
    case 'support.case_resolved':
      return { icon: 'checkmark-circle-outline', accentKey: 'successText', statusLabel: label('caseResolved') };
    case 'support.appeal_requested':
      return { icon: 'document-attach-outline', accentKey: 'warningText', statusLabel: label('infoRequested'), actionLabel: t('actions.reply') };
    case 'support.resolution_accepted':
      return { icon: 'checkmark-done-outline', accentKey: 'successText', statusLabel: label('caseResolved') };
    case 'ops_alert':
      // Platform-level service broadcast — the megaphone.
      return { icon: 'megaphone-outline', accentKey: 'warningText', statusLabel: label('opsAlert') };
    case 'safety_outcome':
      // Trust & Safety reached a decision — the house protection mark.
      return { icon: 'protection', accentKey: 'brand', statusLabel: label('safetyOutcome') };
    case 'listing_scheduled_activated':
      // The scheduled listing launched — the play disc, completing the
      // held=pause / blocked=stop / activated=play state trio this family
      // uses for the three listing_scheduled_* outcomes. (rocket-outline
      // is a banned novelty-boost metaphor — AGENTS icon grammar §38.2.)
      return { icon: 'play-circle-outline', accentKey: 'successText', statusLabel: label('listingActivated') };
    case 'listing_scheduled_held':
      // Publishable but paused before its slot — the pause disc, distinct
      // from publicationBlocked's raised hand (a gate, not a hold).
      return { icon: 'pause-circle-outline', accentKey: 'warningText', statusLabel: label('listingHeld') };
    case 'listing_scheduled_blocked':
      // Gate-decided, not user-paused — the stop disc.
      return { icon: 'stop-circle-outline', accentKey: 'dangerText', statusLabel: label('listingBlocked') };
    case 'generic':
      // The registered "everything else" type: a bell, the notification
      // itself — still distinct from the unregistered-type info marker.
      return { icon: 'notifications-outline', accentKey: 'brand', statusLabel: label('systemUpdate') };
    default:
      return { icon: 'information-circle-outline', accentKey: 'brand', statusLabel: label('systemUpdate') };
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
  inlineActions,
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

  // One action affordance for all action-required rows — the base's quiet
  // text treatment (see the same change in AuctionNotificationRow; AGENTS.md
  // anti-pattern + the references' text-action feeds). Trailing is a real
  // item image only; no glyph placeholder tiles.
  const hasVisualAction = Boolean(visual.actionLabel) && event.requiresAction;
  const trailing = objectImage ? (
    <NotificationThumbnail
      uri={objectImage}
      colors={colors}
      size={40}
    />
  ) : undefined;

  return (
    <NotificationRowBase
      event={event}
      time={time}
      aggregatedCount={aggregatedCount}
      inAttentionSection={inAttentionSection}
      onPress={onPress}
      actionLabel={hasVisualAction ? visual.actionLabel : actionLabel}
      onActionPress={hasVisualAction ? (onAction ?? onPress) : onActionPress}
      inlineActions={inlineActions}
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
