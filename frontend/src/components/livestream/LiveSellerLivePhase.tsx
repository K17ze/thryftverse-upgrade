/**
 * LiveSellerLivePhase — the on-air surface for the seller: header with
 * end-stream control (gated by a confirm sheet — ending kills a
 * revenue-bearing broadcast), the camera stage (published feed once
 * LiveKit publishing is live, honest captions otherwise), the lot command
 * slot, the host chat composer, and the viewer chat with long-press host
 * moderation (mute/unmute/kick — enforced server-side per stream).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Pressable,
  Alert,
  ActivityIndicator,
  useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { FlagshipScreen, FlagshipHeader } from '../flagship';
import { BroadcastPreview } from '../live/BroadcastPreview';
import { LiveBadge } from '../live/LiveBadge';
import type { BroadcastSession } from '../live/liveBroadcastApi';
import type { LiveKitConnectionState, LiveKitVideoTrack } from '../../platform/streaming/useLiveKitRoom';
import type { BroadcastPublishState } from '../../hooks/livestream/useSellerBroadcast';
import { useLiveChatComposer } from '../../hooks/livestream';
import {
  fetchLiveStreamMutedViewers,
  moderateLiveStreamViewer,
  setLiveChatPinnedMessage,
  type LiveStreamChatMessage } from '../../services/liveShoppingApi';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../store/useStore';
import { t } from '../../i18n';
import { formatClock } from './liveSellerUtils';
import { useSellerStyles } from './liveSellerStyles';
import { LiveChatComposer } from './LiveChatComposer';

interface LiveSellerLivePhaseProps {
  session: BroadcastSession | null;
  endingStream: boolean;
  endError: string | null;
  /** Opens the end-stream confirmation — the screen owns the sheet and
   *  only calls handleEndStream from its confirm action. Every end
   *  affordance (header "End", the lot panel's all-done button) routes
   *  through this single request. */
  onRequestEndStream: () => void;
  liveKitState: LiveKitConnectionState;
  /** Camera/mic publish lifecycle — drives the honest stage caption. */
  publishState: BroadcastPublishState;
  publishError: string | null;
  /** The published local camera track — rendered when publishing so the
   *  seller sees the real broadcast feed. */
  liveVideoTrack: LiveKitVideoTrack | null;
  viewerCount: number;
  liveSeconds: number;
  messages: LiveStreamChatMessage[];
  /** Session-pinned chat message (live.chat.pinned) — rendered atop the
   *  chat list; null renders nothing. */
  pinnedMessage?: LiveStreamChatMessage | null;
  /** Aggregate like counter — null until the first live.like event is
   *  observed; the meta chip renders only for a real count. */
  likeCount?: number | null;
  /** Lot command surface — rendered between the preview and the chat. */
  lotPanel: React.ReactNode;
}

export function LiveSellerLivePhase({
  session,
  endingStream,
  endError,
  onRequestEndStream,
  liveKitState,
  publishState,
  publishError,
  liveVideoTrack,
  viewerCount,
  liveSeconds,
  messages,
  pinnedMessage,
  likeCount,
  lotPanel }: LiveSellerLivePhaseProps) {
  const { colors } = useAppTheme();
  const { height: SCREEN_HEIGHT } = useWindowDimensions();
  const styles = useSellerStyles();
  const chatListRef = useRef<FlatList<LiveStreamChatMessage>>(null);
  const { show } = useToast();
  const hostUserId = useStore((s) => s.currentUser?.id ?? null);

  // ── Host viewer moderation ──
  // Long-press on a viewer chat row opens the moderation sheet (mute /
  // unmute / remove). The muted set is seeded from the backend so a host
  // resuming a session still sees who is silenced; server enforces every
  // action regardless of what this surface shows.
  const sessionId = session?.roomId ?? null;
  const [mutedViewerIds, setMutedViewerIds] = useState<ReadonlySet<string>>(new Set());

  // ── Host chat composer — the same hook + endpoint the viewer uses. The
  // backend marks host messages isSeller, so viewers see the seller mark.
  const { chatInput, setChatInput, handleSendChat } = useLiveChatComposer(sessionId ?? '');
  const handleHostSend = useCallback(() => {
    if (sessionId) void handleSendChat();
  }, [sessionId, handleSendChat]);

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    fetchLiveStreamMutedViewers(sessionId).then((res) => {
      if (cancelled || !res.ok) return;
      setMutedViewerIds(new Set(res.muted.map((m) => m.userId)));
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const runViewerAction = useCallback((
    item: LiveStreamChatMessage,
    action: 'mute' | 'unmute' | 'kick',
  ) => {
    const name = item.userName || item.userId;
    void moderateLiveStreamViewer(item.streamId, action, item.userId).then((res) => {
      if (!res.ok) {
        show(t('liveModeration.failedToast'), 'error');
        return;
      }
      if (action === 'mute') {
        setMutedViewerIds((prev) => new Set(prev).add(item.userId));
        show(t('liveModeration.mutedToast', { name }), 'success');
      } else if (action === 'unmute') {
        setMutedViewerIds((prev) => {
          const next = new Set(prev);
          next.delete(item.userId);
          return next;
        });
        show(t('liveModeration.unmutedToast', { name }), 'success');
      } else {
        show(t('liveModeration.kickedToast', { name }), 'success');
      }
    });
  }, [show]);

  // Pinned chat (H-6): the host pins/unpins any visible message via
  // long-press. The pin write goes through the chat-pinned route; state
  // converges through live.chat.pinned/unpinned on the session topic, so
  // no local write happens here — a failed call only toasts.
  const runPinAction = useCallback((item: LiveStreamChatMessage) => {
    const isPinned = pinnedMessage?.id === item.id;
    void setLiveChatPinnedMessage(item.streamId, isPinned ? null : item.id).then((res) => {
      if (!res.ok) show(t('liveModeration.failedToast'), 'error');
    });
  }, [pinnedMessage, show]);

  const openMessageActions = useCallback((item: LiveStreamChatMessage) => {
    const name = item.userName || item.userId;
    const isMuted = mutedViewerIds.has(item.userId);
    // Pin applies to any visible message (the host's own included);
    // mute/kick only apply to viewer rows.
    const moderatable = !item.isSeller && item.userId !== hostUserId;
    const isPinned = pinnedMessage?.id === item.id;
    Alert.alert(
      moderatable ? t('liveModeration.actionsTitle') : t('liveModeration.messageActionsTitle'),
      moderatable ? name : undefined,
      [
        {
          text: isPinned
            ? t('liveModeration.unpinAction')
            : t('liveModeration.pinAction'),
          onPress: () => runPinAction(item),
        },
        ...(moderatable
          ? [
              {
                text: isMuted
                  ? t('liveModeration.unmuteAction')
                  : t('liveModeration.muteAction'),
                onPress: () => runViewerAction(item, isMuted ? 'unmute' : 'mute'),
              },
              {
                text: t('liveModeration.kickAction'),
                style: 'destructive' as const,
                onPress: () => runViewerAction(item, 'kick'),
              },
            ]
          : []),
        { text: t('liveModeration.cancelAction'), style: 'cancel' as const },
      ],
    );
  }, [hostUserId, mutedViewerIds, pinnedMessage, runPinAction, runViewerAction]);

  // The pinned row itself offers unpin on long-press — the pinned message
  // can be older than the visible window and missing from the list, so
  // the banner is the only place it can always be cleared.
  const confirmUnpin = useCallback(() => {
    if (!sessionId) return;
    Alert.alert(
      t('liveModeration.messageActionsTitle'),
      undefined,
      [
        {
          text: t('liveModeration.unpinAction'),
          onPress: () => {
            void setLiveChatPinnedMessage(sessionId, null).then((res) => {
              if (!res.ok) show(t('liveModeration.failedToast'), 'error');
            });
          },
        },
        { text: t('liveModeration.cancelAction'), style: 'cancel' },
      ],
    );
  }, [sessionId, show]);

  // Stage caption — every publish state is stated truthfully; nothing
  // claims the camera is broadcasting when it is not.
  const previewCaption = (() => {
    if (publishState === 'published') {
      return liveVideoTrack ? 'On air — this is what viewers see' : 'On air';
    }
    if (publishState === 'publishing') return 'Starting camera…';
    if (publishState === 'unavailable') {
      return 'Video unavailable — viewers still get lots and chat';
    }
    return liveKitState === 'connected' ? 'Preparing camera…' : 'Local camera preview';
  })();

  const renderChatMessage = useCallback(({ item }: { item: LiveStreamChatMessage }) => {
    const isSystem = item.type === 'system' || item.type === 'bid' || item.type === 'purchase';
    if (isSystem) {
      return (
        <View style={[styles.chatRow, { borderBottomColor: colors.border }]}>
          <Text style={[styles.chatSystemText, { color: colors.textMuted }]} numberOfLines={2}>
            {item.message}
          </Text>
        </View>
      );
    }
    // Host actions: every visible message is pinnable, so long-press opens
    // the message sheet on all non-system rows; mute/kick are added inside
    // only for viewer rows.
    const moderatable = !item.isSeller && item.userId !== hostUserId;
    const isMuted = mutedViewerIds.has(item.userId);
    const isPinned = pinnedMessage?.id === item.id;
    return (
      <Pressable
        style={[styles.chatRow, { borderBottomColor: colors.border }]}
        onLongPress={() => openMessageActions(item)}
        accessibilityRole="button"
        accessibilityLabel={
          isPinned
            ? `${item.userName}: ${item.message} — pinned`
            : `${item.userName}: ${item.message}`
        }
        accessibilityHint={t('liveModeration.a11yHint')}
      >
        {isPinned ? (
          <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
            {t('liveChat.pinned')}{'  '}
          </Text>
        ) : null}
        <Text style={styles.chatLine} numberOfLines={2}>
          <Text style={[styles.chatSender, { color: colors.textMuted }]}>
            {item.userName}{'  '}
          </Text>
          {isMuted ? (
            <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
              {t('liveModeration.mutedTag')}{'  '}
            </Text>
          ) : null}
          <Text style={[styles.chatText, { color: colors.textPrimary }]}>{item.message}</Text>
        </Text>
      </Pressable>
    );
  }, [colors, styles, hostUserId, mutedViewerIds, pinnedMessage, openMessageActions, t]);

  return (
    <FlagshipScreen
      testID="live-seller-live"
      header={
        <FlagshipHeader
          title={session?.title || 'Live'}
          subtitle={session?.status === 'live' ? undefined : 'Starting…'}
          rightAction={
            <AnimatedPressable
              onPress={onRequestEndStream}
              disabled={endingStream}
              style={styles.endHit}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel="End stream"
              accessibilityState={{ busy: endingStream }}
            >
              {endingStream ? (
                <ActivityIndicator size="small" color={colors.dangerText} />
              ) : (
                <Text style={[styles.endText, { color: colors.dangerText }]}>End</Text>
              )}
            </AnimatedPressable>
          }
        />
      }
      scrollEnabled={false}
      keyboardAvoiding
      contentStyle={styles.flushContent}
    >
      <View style={styles.liveWrap}>
        {/* Camera — dominant object. Once publishing is live this renders
            the actual broadcast feed; until then it is a local framing
            preview, and the caption says which. VisionCamera is deactivated
            while publishing so the two capturers never contend for the
            camera device. */}
        <View style={styles.previewWrap}>
          <BroadcastPreview
            active={publishState !== 'publishing' && publishState !== 'published'}
            facing="back"
            height={Math.round(SCREEN_HEIGHT * 0.3)}
            accessibilityLabel={
              publishState === 'published' ? 'Broadcast camera feed' : 'Local camera preview'
            }
            liveTrack={liveVideoTrack}
          />
          <View style={styles.liveChromeRow}>
            <LiveBadge compact label="Live" />
            <View style={styles.liveMetaCluster}>
              <View style={styles.liveMetaItem}>
                <AppIcon name="eye" size={IconSize.xs} color="textSecondary" accessible={false} />
                <Text style={[styles.liveMetaText, { color: colors.textSecondary }]}>
                  {viewerCount}
                </Text>
              </View>
              <View style={styles.liveMetaItem}>
                <AppIcon name="clock" size={IconSize.xs} color="textSecondary" accessible={false} />
                <Text style={[styles.liveMetaText, { color: colors.textSecondary }]}>
                  {formatClock(liveSeconds)}
                </Text>
              </View>
              {/* Like aggregate — appears only once a real live.like total
                  has been observed; no seed count is fabricated. */}
              {likeCount != null && likeCount > 0 ? (
                <View
                  style={styles.liveMetaItem}
                  accessibilityLabel={`${likeCount} likes`}
                >
                  <AppIcon name="heart" size={IconSize.xs} color="textSecondary" accessible={false} />
                  <Text style={[styles.liveMetaText, { color: colors.textSecondary }]}>
                    {likeCount}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <Text style={[styles.previewCaption, { color: colors.textMuted }]}>
            {previewCaption}
          </Text>
          {publishError ? (
            <Text style={[styles.footerError, { color: colors.dangerText, paddingHorizontal: 0 }]}>
              {publishError}
            </Text>
          ) : null}
          {endError ? (
            <Text style={[styles.footerError, { color: colors.dangerText, paddingHorizontal: 0 }]}>
              {endError}
            </Text>
          ) : null}
        </View>

        {/* Lot command — flat panel, status + real actions */}
        {lotPanel}

        {/* Chat — flat list with hairlines; long-press any message for
            host actions (pin/unpin always; mute/remove on viewer rows).
            The pinned message sits atop the list; long-press it to unpin
            when the source row has scrolled out of the window. */}
        {pinnedMessage ? (
          <Pressable
            style={[styles.chatRow, styles.pinnedRow, { borderBottomColor: colors.border }]}
            onLongPress={confirmUnpin}
            accessibilityRole="button"
            accessibilityLabel={`Pinned message from ${pinnedMessage.userName}: ${pinnedMessage.message}`}
            accessibilityHint={t('liveModeration.unpinHint')}
          >
            <AppIcon name="pin" size={IconSize.xs} color="textMuted" accessible={false} />
            <Text style={styles.chatLine} numberOfLines={2}>
              <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
                {t('liveChat.pinned')}{'  '}
              </Text>
              <Text style={[styles.chatSender, { color: colors.textMuted }]}>
                {pinnedMessage.userName}{'  '}
              </Text>
              <Text style={[styles.chatText, { color: colors.textPrimary }]}>
                {pinnedMessage.message}
              </Text>
            </Text>
          </Pressable>
        ) : null}
        <FlatList
          ref={chatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderChatMessage}
          style={styles.chatList}
          contentContainerStyle={styles.chatListContent}
          onContentSizeChange={() => chatListRef.current?.scrollToEnd({ animated: false })}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <Text style={[styles.chatEmptyText, { color: colors.textMuted }]}>
              Viewer chat appears here
            </Text>
          }
        />

        {/* Host composer — same component + send path as the viewer, on
            the canvas surface (not the dark stage overlay). Sent messages
            land in the list through the chat subscription. */}
        {sessionId ? (
          <LiveChatComposer
            value={chatInput}
            onChangeText={setChatInput}
            onSend={handleHostSend}
            surface="canvas"
            placeholder={t('liveChat.hostPlaceholder')}
          />
        ) : null}
      </View>
    </FlagshipScreen>
  );
}
