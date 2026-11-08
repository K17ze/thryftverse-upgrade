import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Conversation } from '../../domain';
import { Control, Space, Typography, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { CachedImage } from '../CachedImage';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { formatActivityTimestamp } from '../../utils/dateFormat';
import { useAppTranslation } from '../../i18n/useAppTranslation';

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

function resolveIdentity(
  conversation: Conversation,
  currentUserId: string | undefined,
  t: AppTFunction
) {
  if (conversation.type === 'group') {
    return {
      title: conversation.title?.trim() || t('common.untitledGroup'),
      avatar: conversation.avatar || null,
      isGroup: true };
  }

  const participant = conversation.participantProfiles?.find(
    (profile) => profile.id !== currentUserId && profile.id !== 'me'
  );

  return {
    title:
      participant?.displayName?.trim() ||
      participant?.username?.trim() ||
      t('common.conversationFallback'),
    avatar: participant?.avatar || conversation.avatar || null,
    isGroup: false };
}

/**
 * Shared identity resolution for conversation-management surfaces so the row
 * and any confirmation copy (delete sheet titles, accessibility labels) name
 * the same participant the row renders.
 */
export function resolveConversationIdentity(
  conversation: Conversation,
  currentUserId: string | undefined,
  t: AppTFunction
) {
  return resolveIdentity(conversation, currentUserId, t);
}


export function ConversationManagementRow({
  conversation,
  currentUserId,
  onOpen,
  actionIcon,
  actionLabel,
  onAction,
  destructive,
  secondaryActionIcon,
  secondaryActionLabel,
  onSecondaryAction,
  secondaryDestructive,
  isLast }: {
  conversation: Conversation;
  currentUserId?: string;
  onOpen: () => void;
  actionIcon: keyof typeof Ionicons.glyphMap;
  actionLabel: string;
  onAction: () => void;
  destructive?: boolean;
  secondaryActionIcon?: keyof typeof Ionicons.glyphMap;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  secondaryDestructive?: boolean;
  isLast?: boolean;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  const identity = resolveIdentity(conversation, currentUserId, t);
  const actionColor = destructive ? 'dangerText' : 'textPrimary';

  return (
    <View style={[styles.row, !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderSubtle }]}>
      <AnimatedPressable
        style={styles.main}
        onPress={onOpen}
        activeOpacity={0.7}
        scaleValue={0.985}
        accessibilityRole="button"
        accessibilityLabel={t('inbox.openConversation', { title: identity.title })}
      >
        {identity.avatar ? (
          <CachedImage
            uri={identity.avatar}
            style={styles.avatar}
            containerStyle={styles.avatar}
            contentFit="cover"
          />
        ) : (
          <View style={[styles.avatarFallback, { backgroundColor: colors.surfaceAlt }]}>
            <AppIcon
              name={identity.isGroup ? 'people-outline' : 'person-outline'}
              size={IconSize.md}
              color="textSecondary"
              opticalCenter
              accessible={false}
            />
          </View>
        )}

        <View style={styles.copy}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
              {identity.title}
            </Text>
            <Text style={[styles.time, { color: colors.textMuted }]} numberOfLines={1}>
              {formatActivityTimestamp(conversation.lastMessageTime)}
            </Text>
          </View>
          <Text style={[styles.preview, { color: colors.textMuted }]} numberOfLines={1}>
            {conversation.lastMessage?.trim() || t('common.noMessages')}
          </Text>
        </View>
      </AnimatedPressable>

      <AnimatedPressable
        style={styles.action}
        onPress={onAction}
        activeOpacity={0.65}
        scaleValue={0.97}
        hapticFeedback={destructive ? 'medium' : 'light'}
        accessibilityRole="button"
        accessibilityLabel={t('inbox.performAction', { action: actionLabel, title: identity.title })}
      >
        <AppIcon name={actionIcon} size={IconSize.md} color={actionColor} opticalCenter accessible={false} />
      </AnimatedPressable>
      {secondaryActionIcon && secondaryActionLabel && onSecondaryAction ? (
        <AnimatedPressable
          style={styles.secondaryAction}
          onPress={onSecondaryAction}
          activeOpacity={0.65}
          scaleValue={0.97}
          hapticFeedback={secondaryDestructive ? 'medium' : 'light'}
          accessibilityRole="button"
          accessibilityLabel={t('inbox.performSecondaryAction', {
            action: secondaryActionLabel,
            title: identity.title })}
        >
          <AppIcon
            name={secondaryActionIcon}
            size={IconSize.md}
            color={secondaryDestructive ? 'dangerText' : 'textPrimary'}
            opticalCenter
            accessible={false}
          />
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: Space.md },
  main: {
    minWidth: 0,
    flex: 1,
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: Radius.full },
  avatarFallback: {
    width: 46,
    height: 46,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  copy: {
    minWidth: 0,
    flex: 1,
    gap: Space.xxsXs },
  titleRow: {
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  title: {
    minWidth: 0,
    flex: 1,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight },
  time: {
    flexShrink: 0,
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: TypographyV2.meta.letterSpacing },
  preview: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight },
  action: {
    width: 52,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  secondaryAction: {
    width: 52,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' } });
