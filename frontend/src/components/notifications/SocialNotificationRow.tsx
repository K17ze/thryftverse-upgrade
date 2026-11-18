import React, { useMemo } from 'react';
import { View, Text, StyleSheet, AccessibilityActionEvent, AccessibilityActionInfo } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import {
  NotificationRowBase,
  NotificationThumbnail,
  type NotificationInlineAction } from './NotificationRowBase';
import {
  Control,
  Radius,
  FontFamily,
  Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type { Ionicons } from '@expo/vector-icons';
import type { NotificationEventV2 } from '../../services/notificationsApi';
import { IconSize } from '../../theme/iconTokens';

/**
 * The glyph shown in the avatar circle when the actor has no avatar image,
 * and in the object thumbnail when the object carries no image. Each social
 * event type owns a distinct metaphor so an avatar-less row still reads as
 * its event type; the person silhouette marks genuinely unknown types only.
 * Exported for the row-family coverage test.
 */
export function resolveSocialFallbackIcon(eventType: NotificationEventV2['eventType']): keyof typeof Ionicons.glyphMap {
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
      return 'pricetag-outline';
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
// there is no avatar image (or no object image) to show.
// Layout: actor avatar (with unread ring) → "X liked your item" → object thumbnail
// ---------------------------------------------------------------------------

export interface SocialNotificationRowProps {
  event: NotificationEventV2;
  time: string;
  aggregatedCount?: number;
  aggregatedActors?: string[];
  inAttentionSection?: boolean;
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
  inAttentionSection = false,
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
  const isUnread = !event.readAt;
  const objectLabel = event.objectRef?.label;
  const objectImage = event.objectRef?.imageUrl ?? event.imageUrl ?? undefined;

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

  const accessibilityLabel = `${isUnread ? t('a11y.unread') : ''}${description}, ${time}${onActorPress ? `. ${t('a11y.tapToOpen')}` : ''}`;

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
    <View style={[styles.avatar, styles.avatarFallback]}>
      <AppIcon name={fallbackIcon} size="md" color="textSecondary" decorative />
    </View>
  );
  const leading = onActorPress ? (
    <AnimatedPressable
      onPress={onActorPress}
      style={styles.avatarWrap}
      accessibilityRole="button"
      accessibilityLabel={t('a11y.viewProfile', { name: actorName })}
      hapticFeedback="light"
    >
      {avatar}
    </AnimatedPressable>
  ) : (
    <View style={styles.avatarWrap}>{avatar}</View>
  );

  // Trailing: object thumbnail (smaller, secondary). No image → no tile:
  // glyph placeholders duplicated the leading visual and read as noise
  // (2026-11-04 notification-surface pass, DEP-025).
  const trailing = event.objectRef ? (
    <NotificationThumbnail
      uri={objectImage}
      size={IconSize.xxl}
      colors={colors}
    />
  ) : undefined;

  return (
    <NotificationRowBase
      event={event}
      time={time}
      aggregatedCount={aggregatedCount}
      inAttentionSection={inAttentionSection}
      onPress={onPress}
      actionLabel={actionLabel}
      onActionPress={onActionPress}
      inlineActions={inlineActions}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      leading={leading}
      trailing={trailing}
      accessibilityLabel={accessibilityLabel}
    >
      <Text style={[styles.title, isUnread && styles.titleUnread]} numberOfLines={1}>
        {event.title || actorName}
      </Text>
      <Text style={styles.body} numberOfLines={2}>
        {description}
      </Text>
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
  // The avatar is 40 and the profile target used to reach 56 only through
  // slop added outside its own bounds — which overlaps the
  // row's other controls. The wrapper now declares the floor box (`Control.hit`
  // = 44dp) and the avatar stays the 40dp media it is: the target is the box, the
  // 40 is what is drawn inside it.
  avatarWrap: {
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: Radius.full },
    avatarFallback: {
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center' },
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
