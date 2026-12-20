import React, { useMemo } from 'react';
import { Text, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { resolveStatusAccent, type StatusAccent } from '../../theme/statusAccents';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  NotificationRowBase,
  NotificationStatusIcon,
  NotificationThumbnail,
  createRowTextStyles,
  type NotificationInlineAction } from './NotificationRowBase';
import {
  readPayloadString,
  type NotificationEventV2 } from '../../services/notificationsApi';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

// ---------------------------------------------------------------------------
// SystemNotificationRow — resolution / support / platform system events
// ---------------------------------------------------------------------------
// Covers every union member whose registry semanticRole is 'system':
// resolution_*, review_moderated, scheduled_publication_*, support.*,
// ops_alert, safety_outcome, generic. Each type owns a distinct icon
// metaphor; the information-circle default is for unregistered types only.
// Layout (media-first, 2026-12-07 pass): a real object image leads when the
// payload carries one; the subject glyph is the fallback — most system
// events are entity-less and lead with it. The quiet verb ("Respond",
// "Reply") sits in the row's trailing slot, never on a detached line.
// ---------------------------------------------------------------------------

export interface SystemNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  isUnread?: boolean;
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
  accentKey: StatusAccent;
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
 *  unregistered event types. Registered types resolve a mark for the SUBJECT they name — the house noun where
 *  this product draws one (`case` for a support or resolution case, `protection` for a trust outcome) or a literal
 *  mark where it does not — with the STATE carried by the accent and the label, which is what the commerce and
 *  financial families already do and what the icon grammar requires (AGENTS.md §38.2, and the reference
 *  construction recorded in notificationRowIconCoverage.test.ts:137-149).
 */
export function resolveSystemVisual(eventType: NotificationEventV2['eventType'], t: AppTFunction): SystemVisual {
  const label = (key: string) => String(t(`rows.system.${key}`));
  switch (eventType) {
    case 'resolution_opened':
      // A resolution IS a case file, and this app draws one: the same house noun the commerce family uses for
      // support_case_opened. The state (open, needs a response) is the warning accent plus the copy — the
      // construction the commerce and financial families already run and the icon grammar requires (§38.2).
      return { icon: 'case', accentKey: 'warningText', statusLabel: label('disputeOpened'), actionLabel: t('actions.respond') };
    case 'resolution_status_changed':
      return { icon: 'case', accentKey: 'brand', statusLabel: label('statusUpdated') };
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
      // The subject is still the case; 'Support replied' is the copy that says what happened to it.
      return { icon: 'case', accentKey: 'brand', statusLabel: label('operatorReply') };
    case 'support.information_requested':
      // Support is waiting on the customer — the help glyph plus the reply
      // affordance mirrors resolveCardActionLabel's actions.reply.
      // The reply affordance is what asks, not a help mark bolted onto the row.
      return { icon: 'case', accentKey: 'warningText', statusLabel: label('infoRequested'), actionLabel: t('actions.reply') };
    case 'support.case_resolved':
      return { icon: 'case', accentKey: 'successText', statusLabel: label('caseResolved') };
    case 'support.appeal_requested':
      return { icon: 'case', accentKey: 'warningText', statusLabel: label('infoRequested'), actionLabel: t('actions.reply') };
    case 'support.resolution_accepted':
      return { icon: 'case', accentKey: 'successText', statusLabel: label('caseResolved') };
    case 'ops_alert':
      // Platform-level service broadcast — the megaphone.
      // `megaphone-outline` is on the family deny-list (NOVELTY_METAPHORS) and AGENTS.md §38.2 bans it — this
      // file says so about a rocket two lines below. An ops notice has no product subject, so a literal alert
      // mark carries it, the way the commerce family carries a delivery failure.
      return { icon: 'alert-circle-outline', accentKey: 'warningText', statusLabel: label('opsAlert') };
    case 'safety_outcome':
      // Trust & Safety reached a decision — the house protection mark.
      return { icon: 'protection', accentKey: 'brand', statusLabel: label('safetyOutcome') };
    case 'security_new_device_login':
      // A sign-in on a platform family this account has never had — the
      // account's protection state is what changed, so the house protection
      // mark carries it with an unresolved-check accent (the same amber the
      // AccountSecurity screen uses for "unresolved checks"). The platform
      // and the remedy live in the copy, not a second glyph.
      return { icon: 'protection', accentKey: 'warningText', statusLabel: label('newDeviceLogin') };
    case 'security_password_changed':
      // The credential rotated and other sessions were signed out — the
      // same protection mark, confirmation accent: the user (or someone
      // holding their credential) completed a deliberate change.
      return { icon: 'protection', accentKey: 'brand', statusLabel: label('passwordChanged') };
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
      return { icon: 'bell', accentKey: 'brand', statusLabel: label('systemUpdate') };
    default:
      return { icon: 'information-circle-outline', accentKey: 'brand', statusLabel: label('systemUpdate') };
  }
}

export function SystemNotificationRow({
  event,
  time,
  aggregatedCount,
  isUnread = !event.readAt,
  onPress,
  onAction,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction }: SystemNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  // The row family owns the title/body grammar — one record for all five
  // presenters, so no row can drift into a second type treatment.
  const styles = useMemo(() => createRowTextStyles(colors), [colors]);

  const visual = useMemo(() => resolveSystemVisual(event.eventType, t), [event.eventType, t]);
  const accentColor = resolveStatusAccent(colors, visual.accentKey);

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

  // Media-first: a real object image leads the row when the payload carries
  // one; the subject glyph is the fallback for the entity-less majority of
  // system events. One action affordance for all action-required rows — the
  // base's quiet text treatment in the trailing slot (see the same change in
  // AuctionNotificationRow; AGENTS.md anti-pattern + the references'
  // text-action feeds). No glyph placeholder tiles anywhere. The thumbnail
  // draws the family's single leading rung (default 40pt — the explicit
  // `Control.row` 48pt tile it replaced made this column two sizes wide).
  const hasVisualAction = Boolean(visual.actionLabel) && event.requiresAction;
  const leading = objectImage ? (
    <NotificationThumbnail
      uri={objectImage}
      colors={colors}
    />
  ) : (
    <NotificationStatusIcon
      icon={visual.icon}
      accentColor={accentColor}
    />
  );

  return (
    <NotificationRowBase
      event={event}
      isUnread={isUnread}
      time={time}
      aggregatedCount={aggregatedCount}
      onPress={onPress}
      actionLabel={hasVisualAction ? visual.actionLabel : actionLabel}
      onActionPress={hasVisualAction ? (onAction ?? onPress) : onActionPress}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {titleText}
      </Text>
      <Text style={styles.body} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {bodyText}
      </Text>
    </NotificationRowBase>
  );
}

