import React, { useMemo } from 'react';
import { View, Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { resolveStatusAccent } from '../../theme/statusAccents';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CachedImage } from '../CachedImage';
import type { HouseGlyphName } from '../common/HouseGlyphs';
import {
  NotificationRowBase,
  NotificationStatusIcon,
  NotificationLeadingSize,
  createRowTextStyles,
  type NotificationInlineAction } from './NotificationRowBase';
import { removeRepeatedHeadline } from './notificationCopy';
import { Radius } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import type { Ionicons } from '@expo/vector-icons';
import type { NotificationEventV2 } from '../../services/notificationsApi';

/**
 * The glyph that stands in for an actor with no avatar image, and for an
 * object with no image. Each social
 * event type owns a distinct metaphor so an avatar-less row still reads as
 * its event type; the person silhouette marks genuinely unknown types only.
 * Exported for the row-family coverage test.
 */
export function resolveSocialFallbackIcon(eventType: NotificationEventV2['eventType']): HouseGlyphName | keyof typeof Ionicons.glyphMap {
  switch (eventType) {
    case 'review_received':
      return 'star-outline';
    case 'review_response_received':
      return 'chatbox-outline';
    case 'chat_message':
      return 'chatbubble-outline';
    case 'new_follower':
      return 'person-add-outline';
    case 'follow_received':
      return 'people-outline';
    case 'live_started':
      return 'videocam-outline';
    case 'new_listing_from_followed_seller':
      // A new listing from a seller you follow IS an inventory item — the noun this product draws and the one
      // the commerce family uses for listing_auto_relisted. `pricetag-outline` is on the family deny-list.
      return 'inventory';
    case 'look_commented':
      // The comment itself — chat_message owns the speech bubble, so the
      // comment-on-content metaphor is the ellipsis bubble.
      return 'chatbubble-ellipses-outline';
    case 'look_comment_replyed':
      // A reply turns back to the thread it answers — the reply arrow, not
      // another bubble.
      return 'arrow-undo-outline';
    default:
      return 'person-outline';
  }
}

// ---------------------------------------------------------------------------
// SocialNotificationRow — actor-driven engagement events
// ---------------------------------------------------------------------------
// Covers every union member whose registry semanticRole is 'social':
// review_received, review_response_received, chat_message, new_follower,
// follow_received, live_started, new_listing_from_followed_seller.
// The ACTOR AVATAR always leads — the per-type glyph only fills in when
// there is no avatar image to show, and it fills in on the row family's own
// 40px disc, so both states of the leading slot share one geometry. The
// object is named in the copy ("messaged you about Vintage coat"), so the
// row carries one leading visual and at most one trailing verb — the second
// thumbnail the family used to trail was media the copy already stated, and
// it occupied the slot the action verb now owns (2026-12-07 pass).
// Layout: actor avatar (unread is the dot NotificationRowBase draws) →
// "X liked your item" → time, with the quiet verb trailing when required.
// ---------------------------------------------------------------------------

export interface SocialNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  aggregatedActors?: string[];
  isUnread?: boolean;
  onPress: () => void;
  onActorPress?: () => void;
  actionLabel?: string;
  onActionPress?: () => void;
  /** Structured inline verbs (route-contract actions[]) — replaces the
   *  single actionLabel affordance when present. */
  inlineActions?: NotificationInlineAction[];
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
}

export function SocialNotificationRow({
  event,
  time,
  aggregatedCount,
  aggregatedActors,
  isUnread = !event.readAt,
  onPress,
  onActorPress,
  actionLabel,
  onActionPress,
  inlineActions,
  accessibilityActions,
  onAccessibilityAction }: SocialNotificationRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);

  const actor = event.actorRef;
  const objectLabel = event.objectRef?.label;

  // Build the description text from structured data, not regex.
  const primaryActor = aggregatedActors?.[0] ?? actor?.displayName ?? t('rows.social.someone');
  const actorName = aggregatedCount && aggregatedCount > 1
    ? t(aggregatedCount - 1 === 1 ? 'rows.social.andOther' : 'rows.social.andOthers', {
        actor: primaryActor,
        count: aggregatedCount - 1 })
    : primaryActor;

  const description = useMemo(
    () => describeSocialEvent(event, actorName, objectLabel, t),
    [event, actorName, objectLabel, t]
  );

  const backendTitle = event.title?.trim();
  const backendBody = event.body?.trim();
  const repeatedBodyLead = backendBody && backendTitle
    ? removeRepeatedHeadline(backendBody, backendTitle)
    : null;
  const bodyDetail = repeatedBodyLead ?? (
    backendBody && backendBody !== backendTitle ? backendBody : description
  );
  const titleText = backendTitle && backendTitle !== bodyDetail && backendTitle !== description
    ? backendTitle
    : undefined;
  const bodyNamesActor = !actor?.displayName || bodyDetail.toLocaleLowerCase().includes(actor.displayName.toLocaleLowerCase());
  const detailText = bodyDetail === titleText
    ? description
    : backendBody && bodyDetail !== description && !bodyNamesActor
      ? `${description} · ${bodyDetail}`
      : bodyDetail;
  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${titleText ? `${titleText}. ` : ''}${detailText}, ${time}${onActorPress ? `. ${t('a11y.tapToOpen')}` : ''}`;

  // Leading: actor avatar (unread state shown via dot in the base).
  // The avatar is its own press target — tapping it opens the actor's
  // profile rather than following the notification's object route.
  // When no avatar image exists the event-type glyph stands in, so a
  // live_started row reads "live", a follow row reads "new follower".
  const fallbackIcon = resolveSocialFallbackIcon(event.eventType);
  const avatar = actor?.avatarUrl ? (
    <CachedImage
      uri={actor.avatarUrl}
      style={styles.avatar}
      contentFit="cover"
    />
  ) : (
    // The stand-in draws through the row family's own disc primitive, not a
    // private circle: the same 40px silhouette, the same 24px glyph-on-disc
    // ratio the other four presenters use, and an accent taken from the
    // status-accent contract. The old form was a 2pt `colors.border` outline
    // around a 20px glyph — the only 2pt outline in this list (the stroke
    // grammar reserves 2pt for focus and selection), a second optical band in
    // the same column, and containment that carries no meaning on an empty
    // avatar.
    <NotificationStatusIcon
      icon={fallbackIcon}
      accentColor={resolveStatusAccent(colors, 'textSecondary')}
    />
  );
  return (
    <NotificationRowBase
      event={event}
      isUnread={isUnread}
      time={time}
      onPress={onPress}
      actionLabel={actionLabel}
      onActionPress={onActionPress}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={avatar}
      leadingAction={onActorPress ? {
        label: t('a11y.viewProfile', { name: actor?.displayName ?? primaryActor }),
        onPress: onActorPress,
      } : undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {titleText ? (
        <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
          {titleText}
        </Text>
      ) : null}
      <Text style={styles.body} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{detailText}</Text>
    </NotificationRowBase>
  );
}

/**
 * Build the social sentence from the event type — never from body text.
 * Each event type owns its sentence shape so actor-less events (follows)
 * never fabricate an object, and object-less events (chat, live) never
 * fabricate an "about your item" clause.
 */
export function describeSocialEvent(
  event: NotificationEventV2,
  actorName: string,
  objectLabel: string | undefined,
  t: ReturnType<typeof useAppTranslation>['t']
): string {
  const vars = { actor: actorName, object: objectLabel };
  switch (event.eventType) {
    case 'review_received':
      return t('rows.social.reviewed', { ...vars, object: objectLabel ?? t('rows.social.yourItem') });
    case 'review_response_received':
      return t('rows.social.reviewResponse', vars);
    case 'chat_message':
      return objectLabel
        ? t('rows.social.messagedAbout', vars)
        : t('rows.social.sentMessage', vars);
    case 'new_follower':
    case 'follow_received':
      return t('rows.social.startedFollowing', vars);
    case 'new_listing_from_followed_seller':
      return t('rows.social.listed', { ...vars, object: objectLabel ?? t('rows.social.newItem') });
    case 'look_commented':
      return t('rows.social.lookCommented', {
        ...vars,
        object: objectLabel ?? t('rows.social.yourLook'),
      });
    case 'look_comment_replyed':
      return t('rows.social.lookReplied', vars);
    case 'live_started':
      return objectLabel
        ? t('rows.social.isLiveAbout', vars)
        : t('rows.social.isLive', vars);
    default:
      return objectLabel
        ? t('rows.social.interactedWith', vars)
        : t('rows.social.interactedWithYou', vars);
  }
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // The avatar draws the family's single leading rung — the same 40pt box
    // the status disc and object thumbnail draw (`NotificationLeadingSize`),
    // so the identity column never changes size down the feed.
    avatar: {
      width: NotificationLeadingSize,
      height: NotificationLeadingSize,
      borderRadius: Radius.full },
    // Title/body grammar is owned by the row family, not restated here.
    ...createRowTextStyles(colors),
  });
}
