/**
 * LiveChatList — the live chat overlay: a flat list with hairline row
 * separators over the dark media canvas, auto-pinned to the latest message
 * (animated unless reduced motion is on).
 */
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Alert, useWindowDimensions } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useStore } from '../../store/useStore';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { ChatReportReasonSheet } from '../report/ChatReportReasonSheet';
import { reportLiveChatMessage, type LiveStreamChatMessage } from '../../services/liveShoppingApi';
import type { ChatReportReason } from '../../utils/reportLogic';
import { canReportChatMessage, isHeldChatRowForViewer } from './livestreamUtils';

interface LiveChatListProps {
  messages: LiveStreamChatMessage[];
  /** Host-pinned message (live.chat.pinned / GET /chat pinnedMessage).
   *  Rendered as a quiet pinned row atop the list; nothing renders when
   *  absent — a pinned row is never stubbed. */
  pinnedMessage?: LiveStreamChatMessage | null;
}

export function LiveChatList({ messages, pinnedMessage }: LiveChatListProps) {
  const { colors } = useAppTheme();
  const { height: screenHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const styles = useMemo(() => createStyles(colors, screenHeight), [colors, screenHeight]);
  const { t } = useAppTranslation('liveStreamViewer');
  const chatListRef = useRef<FlatList<LiveStreamChatMessage>>(null);
  const viewerUserId = useStore((s) => s.currentUser?.id ?? null);

  // A report is only actionable if it carries the reason the viewer chose —
  // the safety pipeline reads severity, legality and SLA from that code — so a
  // long press opens the reason sheet instead of firing a generic report.
  const [reportTarget, setReportTarget] = useState<LiveStreamChatMessage | null>(null);

  const openReport = useCallback((item: LiveStreamChatMessage) => {
    setReportTarget(item);
  }, []);

  const dismissReport = useCallback(() => setReportTarget(null), []);

  const submitReport = useCallback((reason: ChatReportReason) => {
    const item = reportTarget;
    setReportTarget(null);
    if (!item) return;
    const key = `rpt_live_${item.streamId}_${item.id}`;
    reportLiveChatMessage(item.streamId, item.id, reason, undefined, key)
      .then((res) => {
        Alert.alert(res.ok ? t('chat.reportSuccess') : t('chat.reportFailed'));
      });
  }, [reportTarget, t]);

  const renderChatMessage = useCallback(({ item }: { item: LiveStreamChatMessage }) => {
    if (item.type === 'system' || item.type === 'bid' || item.type === 'purchase') {
      return (
        <View style={styles.chatRow}>
          <Text style={[styles.systemMessageText, { color: colors.scrimTextSecondary }]}>
            {item.message}
          </Text>
        </View>
      );
    }
    const reportable = canReportChatMessage(viewerUserId, item);
    // A message the moderator held reads back for its author alone. Show the
    // row as what it actually is — the viewer's own text, held — instead of
    // letting it pass for a message the room received.
    const heldForYou = isHeldChatRowForViewer(viewerUserId, item);
    return (
      <Pressable
        style={styles.chatRow}
        onLongPress={reportable ? () => openReport(item) : undefined}
        accessibilityRole="button"
        accessibilityLabel={heldForYou
          ? t('a11y.chatMessageHeld', { name: item.userName, message: item.message })
          : t('a11y.chatMessage', { name: item.userName, message: item.message })}
        accessibilityHint={reportable ? t('chat.reportHint') : undefined}
      >
        <Text style={styles.chatLine} numberOfLines={2}>
          {item.isSeller ? (
            <Text style={[styles.chatSellerMark, { color: colors.warningText }]}>{t('chat.seller')} · </Text>
          ) : null}
          <Text style={[styles.chatSender, { color: colors.scrimTextSecondary }]}>
            {item.userName}
            {'  '}
          </Text>
          <Text style={[styles.chatText, { color: colors.scrimTextPrimary }]}>
            {item.message}
          </Text>
        </Text>
        {heldForYou ? (
          <View style={styles.chatHeldMark}>
            {/* The same state MessageBubble draws: this message is held for review,
                which is a case under review, so it carries the house case mark rather
                than a borrowed shield implying the message was protected. */}
            <AppIcon name="case" size={IconSize.xs} color="scrimTextSecondary" accessible={false} />
            <Text style={[styles.chatHeldText, { color: colors.scrimTextSecondary }]}>
              {t('chat.held')}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  }, [colors, styles, t, viewerUserId, openReport]);

  return (
    <View>
      {/* Pinned message — hairline grammar, same sender/text treatment as
          a chat row so it reads as a message, not a banner. */}
      {pinnedMessage ? (
        <View
          style={styles.pinnedRow}
          accessibilityLabel={t('a11y.pinnedMessage', { name: pinnedMessage.userName, message: pinnedMessage.message })}
        >
          <AppIcon name="pin" size={IconSize.xs} color="scrimTextSecondary" accessible={false} />
          <Text style={styles.chatLine} numberOfLines={2}>
            <Text style={[styles.chatSellerMark, { color: colors.scrimTextSecondary }]}>
              {t('chat.pinned')}{'  '}
            </Text>
            <Text style={[styles.chatSender, { color: colors.scrimTextSecondary }]}>
              {pinnedMessage.userName}{'  '}
            </Text>
            <Text style={[styles.chatText, { color: colors.scrimTextPrimary }]}>
              {pinnedMessage.message}
            </Text>
          </Text>
        </View>
      ) : null}
      <FlatList
        ref={chatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderChatMessage}
        style={styles.chatList}
        contentContainerStyle={styles.chatListContent}
        onContentSizeChange={() => chatListRef.current?.scrollToEnd({ animated: !reducedMotion })}
        showsVerticalScrollIndicator={false}
      />
      <ChatReportReasonSheet
        visible={reportTarget !== null}
        title={t('report:header.reportMessage')}
        onChoose={submitReport}
        onDismiss={dismissReport}
        variant="inspector"
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors, screenHeight: number) => StyleSheet.create({
  // ── Chat — flat rows separated by hairlines ──
  chatList: {
    maxHeight: screenHeight * 0.28 },
  chatListContent: {
    paddingHorizontal: Space.md },
  pinnedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    // Hairline separators sit over live video, so they follow the on-media
    // chrome token: scrimTextTertiary is the documented rung for borders,
    // tracks and rules on a scrim (~3.2:1 worst case). The 0.14 alpha this
    // replaces was invisible against bright frames.
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.scrimTextTertiary },
  chatRow: {
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.scrimTextTertiary },
  chatLine: {
    flexShrink: 1 },
  // Held-for-review marker — same meta type rung as the sender name, no fill
  // and no separate surface: the row already carries the message.
  chatHeldMark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingTop: Space.xxs },
  chatHeldText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  chatSender: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  chatText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    lineHeight: TypographyV2.body.lineHeight },
  chatSellerMark: {
    fontSize: TypographyV2.label.size,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  systemMessageText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontStyle: 'italic' } });
