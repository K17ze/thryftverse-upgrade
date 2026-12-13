import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, FontFamily, Radius, Space, Stroke } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { describeChatSenderName } from '../../utils/chatSenderName';
import { formatMessageTime } from '../../hooks/chat/types';
import type { Message } from '../../hooks/chat';
import type { ReferencedMessageContextState } from '../../hooks/chat/useReferencedMessageContext';

interface ReferencedMessageContextSheetProps {
  context: ReferencedMessageContextState | null;
  currentUserId?: string;
  onClose: () => void;
  onRetry: () => void;
}

export function ReferencedMessageContextSheet({
  context,
  currentUserId,
  onClose,
  onRetry,
}: ReferencedMessageContextSheetProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const scrollRef = React.useRef<ScrollView>(null);
  const visibleMessages = React.useMemo(() => {
    if (!context || context.status !== 'ready') return [];
    const targetIndex = context.messages.findIndex((message) => message.id === context.targetId);
    if (targetIndex < 0) return [];
    return context.messages.slice(Math.max(0, targetIndex - 2), targetIndex + 3);
  }, [context]);

  return (
    <Modal
      visible={context !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.scrim}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessible={false}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>{t('conversation.contextTitle', { defaultValue: 'Message context' })}</Text>
            <Pressable
              onPress={onClose}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel={t('common:buttons.close')}
              hitSlop={Space.sm}
            >
              <AppIcon concept="close" size="sm" color="textPrimary" decorative />
            </Pressable>
          </View>

          {context?.status === 'loading' ? (
            <View style={styles.state} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.brand} />
              <Text style={styles.stateText}>{t('conversation.contextLoading', { defaultValue: 'Loading message context…' })}</Text>
            </View>
          ) : null}

          {context?.status === 'error' ? (
            <View style={styles.state} accessibilityLiveRegion="polite">
              <Text style={styles.stateText}>{t('conversation.contextLoadError', { defaultValue: "Couldn't load this message. Check your connection and try again." })}</Text>
              <Pressable onPress={onRetry} style={styles.retryButton} accessibilityRole="button">
                <Text style={styles.retryText}>{t('conversation.olderHistoryRetry')}</Text>
              </Pressable>
            </View>
          ) : null}

          {context?.status === 'unavailable' ? (
            <View style={styles.state} accessibilityLiveRegion="polite">
              <Text style={styles.stateText}>{t('conversation.contextUnavailable', { defaultValue: "This message isn't available in this conversation." })}</Text>
            </View>
          ) : null}

          {context?.status === 'ready' ? (
            <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messagesContent}>
              {visibleMessages.map((message, index) => (
                <MessageContextRow
                  key={message.id}
                  message={message}
                  isTarget={message.id === context.targetId}
                  isLast={index === visibleMessages.length - 1}
                  currentUserId={currentUserId}
                  colors={colors}
                  onTargetLayout={(y) => scrollRef.current?.scrollTo({ y: Math.max(0, y - Space.md), animated: false })}
                />
              ))}
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function MessageContextRow({
  message,
  isTarget,
  isLast,
  currentUserId,
  colors,
  onTargetLayout,
}: {
  message: Message;
  isTarget: boolean;
  isLast: boolean;
  currentUserId?: string;
  colors: ThemeColors;
  onTargetLayout: (y: number) => void;
}) {
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const senderName = describeChatSenderName(t, {
    knownLabel: message.senderLabel,
    senderId: message.senderId,
    sender: message.sender,
    currentUserId,
    isSystem: message.type === 'system' || message.isSystem,
  });
  const body = message.isDeleted
    ? t('conversation.messageDeleted')
    : message.text?.trim() || t('conversation.message');

  return (
    <View
      style={[
        styles.messageRow,
        isTarget && styles.targetRow,
        !isLast && styles.messageDivider,
      ]}
      onLayout={isTarget ? (event) => onTargetLayout(event.nativeEvent.layout.y) : undefined}
    >
      <View style={styles.messageMeta}>
        <Text style={styles.sender}>{senderName}</Text>
        {isTarget ? <Text style={styles.targetLabel}>{t('conversation.contextReferenced', { defaultValue: 'Referenced message' })}</Text> : null}
        <Text style={styles.time}>{formatMessageTime(message.date ?? message.timestamp)}</Text>
      </View>
      <Text style={styles.body}>{body}</Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
    // The themed modal scrim — the same ground DocumentReviewSheet,
    // GroupMediaSourceSheet and BottomSheet state. A literal alpha here
    // drifted from the theme and failed the no-hardcoded-color gate.
    backgroundColor: colors.overlay,
  },
  sheet: {
    maxHeight: '72%',
    paddingTop: Space.md,
    paddingHorizontal: Space.lg,
    backgroundColor: colors.background,
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    borderTopWidth: Stroke.hairline,
    borderColor: colors.border,
  },
  header: {
    // A sheet header, so the sheet authority owns its height — the same one
    // DocumentReviewSheet and every other sheet host states.
    minHeight: SheetChrome.header.minHeight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  title: {
    color: colors.textPrimary,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  state: {
    // No reserved height: a loading state and a failed state are the same block,
    // and reserving one literal is what made them look like different shapes.
    // The block sizes to its content with breathing room around it.
    paddingVertical: Space.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.md,
  },
  stateText: {
    color: colors.textSecondary,
    fontSize: TypographyV2.body.size,
    textAlign: 'center',
  },
  retryButton: {
    // A labelled button states the row box, like every other button; the floor is
    // what a target must reach, not what a control draws.
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
  retryText: {
    color: colors.brand,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: FontFamily.semibold,
  },
  messages: { flexShrink: 1 },
  messagesContent: { paddingVertical: Space.sm },
  messageRow: {
    paddingVertical: Space.md,
    paddingHorizontal: Space.sm,
    borderLeftWidth: 2,
    borderLeftColor: 'transparent',
  },
  targetRow: {
    borderLeftColor: colors.brand,
    backgroundColor: colors.surfaceAlt,
    borderRadius: Radius.sm,
  },
  messageDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  messageMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginBottom: Space.xs,
  },
  sender: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    flexShrink: 1,
  },
  targetLabel: {
    color: colors.brand,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
  },
  time: {
    color: colors.textMuted,
    fontSize: TypographyV2.meta.size,
    marginLeft: 'auto',
  },
  body: {
    color: colors.textPrimary,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
  },
});
