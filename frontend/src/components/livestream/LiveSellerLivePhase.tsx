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
import type { BroadcastSession } from '../../services/liveBroadcastApi';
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
import { useAppTranslation } from '../../i18n/useAppTranslation';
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
  /** True while the realtime transport is recovering — the chat/lot data
   *  on stage is stale until replay or a resnapshot lands; the surface
   *  says so rather than presenting it as fresh. */
  sessionReconnecting?: boolean;
  /** Adopts a host message the server stored but deliberately withheld from
   *  the room — held for review — into the host's own chat list. Omit it and
   *  a held row simply renders nothing, which is the truthful fallback. */
  onHeldMessage?: (message: LiveStreamChatMessage) => void;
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
  sessionReconnecting = false,
  onHeldMessage,
  lotPanel }: LiveSellerLivePhaseProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('liveSeller');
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
  // backend marks host messages isSeller, so viewers see the seller mark. A
  // host message the moderator holds is withheld from the room, so the host
  // keeps their own row through the send response instead.
  const { chatInput, setChatInput, handleSendChat } = useLiveChatComposer(sessionId ?? '', onHeldMessage);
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
    // Moderation targets the author's user id — a row whose identity the
    // server withheld (userId null) carries nothing to act on. Honest no-op;
    // never a fabricated target.
    if (!item.userId) return;
    const targetUserId = item.userId;
    const name = item.userName || targetUserId;
    void moderateLiveStreamViewer(item.streamId, action, targetUserId).then((res) => {
      if (!res.ok) {
        show(t('moderation.failedToast'), 'error');
        return;
      }
      if (action === 'mute') {
        setMutedViewerIds((prev) => new Set(prev).add(targetUserId));
        show(t('moderation.mutedToast', { name }), 'success');
      } else if (action === 'unmute') {
        setMutedViewerIds((prev) => {
          const next = new Set(prev);
          next.delete(targetUserId);
          return next;
        });
        show(t('moderation.unmutedToast', { name }), 'success');
      } else {
        show(t('moderation.kickedToast', { name }), 'success');
      }
    });
  }, [show, t]);

  // Pinned chat (H-6): the host pins/unpins any visible message via
  // long-press. The pin write goes through the chat-pinned route; state
  // converges through live.chat.pinned/unpinned on the session topic, so
  // no local write happens here — a failed call only toasts.
  const runPinAction = useCallback((item: LiveStreamChatMessage) => {
    const isPinned = pinnedMessage?.id === item.id;
    void setLiveChatPinnedMessage(item.streamId, isPinned ? null : item.id).then((res) => {
      if (!res.ok) show(t('moderation.failedToast'), 'error');
    });
  }, [pinnedMessage, show, t]);

  const openMessageActions = useCallback((item: LiveStreamChatMessage) => {
    const name = item.userName || item.userId || '';
    // Mute state and mute/kick actions need the author's id — a row whose
    // identity the server withheld offers the pin action only.
    const isMuted = item.userId != null && mutedViewerIds.has(item.userId);
    // Pin applies to any visible message (the host's own included);
    // mute/kick only apply to viewer rows with a known author.
    const moderatable =
      !item.isSeller && item.userId != null && item.userId !== hostUserId;
    const isPinned = pinnedMessage?.id === item.id;
    Alert.alert(
      moderatable ? t('moderation.actionsTitle') : t('moderation.messageActionsTitle'),
      moderatable ? name : undefined,
      [
        {
          text: isPinned
            ? t('moderation.unpinAction')
            : t('moderation.pinAction'),
          onPress: () => runPinAction(item),
        },
        ...(moderatable
          ? [
              {
                text: isMuted
                  ? t('moderation.unmuteAction')
                  : t('moderation.muteAction'),
                onPress: () => runViewerAction(item, isMuted ? 'unmute' : 'mute'),
              },
              {
                text: t('moderation.kickAction'),
                style: 'destructive' as const,
                onPress: () => runViewerAction(item, 'kick'),
              },
            ]
          : []),
        { text: t('moderation.cancelAction'), style: 'cancel' as const },
      ],
    );
  }, [hostUserId, mutedViewerIds, pinnedMessage, runPinAction, runViewerAction, t]);

  // The pinned row itself offers unpin on long-press — the pinned message
  // can be older than the visible window and missing from the list, so
  // the banner is the only place it can always be cleared.
  const confirmUnpin = useCallback(() => {
    if (!sessionId) return;
    Alert.alert(
      t('moderation.messageActionsTitle'),
      undefined,
      [
        {
          text: t('moderation.unpinAction'),
          onPress: () => {
            void setLiveChatPinnedMessage(sessionId, null).then((res) => {
              if (!res.ok) show(t('moderation.failedToast'), 'error');
            });
          },
        },
        { text: t('moderation.cancelAction'), style: 'cancel' },
      ],
    );
  }, [sessionId, show, t]);

  // Stage caption — every publish state is stated truthfully; nothing
  // claims the camera is broadcasting when it is not.
  const previewCaption = (() => {
    if (publishState === 'published') {
      return liveVideoTrack ? t('live.captionOnAirFull') : t('live.captionOnAir');
    }
    if (publishState === 'publishing') return t('live.captionStartingCamera');
    if (publishState === 'unavailable') {
      return t('live.captionVideoUnavailable');
    }
    return liveKitState === 'connected' ? t('live.captionPreparingCamera') : t('live.captionLocalPreview');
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
    const moderatable =
      !item.isSeller && item.userId != null && item.userId !== hostUserId;
    const isMuted = item.userId != null && mutedViewerIds.has(item.userId);
    const isPinned = pinnedMessage?.id === item.id;
    return (
      <Pressable
        style={[styles.chatRow, { borderBottomColor: colors.border }]}
        onLongPress={() => openMessageActions(item)}
        accessibilityRole="button"
        accessibilityLabel={
          isPinned
            ? t('live.messagePinnedA11y', { name: item.userName, message: item.message })
            : t('live.messageA11y', { name: item.userName, message: item.message })
        }
        accessibilityHint={t('moderation.a11yHint')}
      >
        {isPinned ? (
          <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
            {t('moderation.pinnedTag')}{'  '}
          </Text>
        ) : null}
        <Text style={styles.chatLine} numberOfLines={2}>
          <Text style={[styles.chatSender, { color: colors.textMuted }]}>
            {item.userName}{'  '}
          </Text>
          {isMuted ? (
            <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
              {t('moderation.mutedTag')}{'  '}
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
          title={session?.title || t('live.badgeLabel')}
          subtitle={session?.status === 'live' ? undefined : t('live.starting')}
          rightAction={
            <AnimatedPressable
              onPress={onRequestEndStream}
              disabled={endingStream}
              style={styles.endHit}
              hapticFeedback="medium"
              accessibilityRole="button"
              accessibilityLabel={t('live.endStreamA11y')}
              accessibilityState={{ busy: endingStream }}
            >
              {endingStream ? (
                <ActivityIndicator size="small" color={colors.dangerText} />
              ) : (
                <Text style={[styles.endText, { color: colors.dangerText }]}>{t('live.end')}</Text>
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
              publishState === 'published' ? t('live.broadcastA11y') : t('live.captionLocalPreview')
            }
            liveTrack={liveVideoTrack}
          />
          <View style={styles.liveChromeRow}>
            <LiveBadge compact label={t('live.badgeLabel')} />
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
                  accessibilityLabel={t('live.likesA11y', { count: likeCount })}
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
            accessibilityLabel={t('live.pinnedMessageA11y', { name: pinnedMessage.userName, message: pinnedMessage.message })}
            accessibilityHint={t('moderation.unpinHint')}
          >
            <AppIcon name="pin" size={IconSize.xs} color="textMuted" accessible={false} />
            <Text style={styles.chatLine} numberOfLines={2}>
              <Text style={[styles.chatMutedTag, { color: colors.textMuted }]}>
                {t('moderation.pinnedTag')}{'  '}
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
              {t('live.chatEmpty')}
            </Text>
          }
        />

        {/* Stale-data honesty: while the realtime transport recovers, the
            chat and lot state above may lag the room — say so rather than
            presenting last-seen data as fresh. */}
        {sessionReconnecting ? (
          <Text style={[styles.previewCaption, { color: colors.warningText }]}>
            {t('live.reconnecting')}
          </Text>
        ) : null}

        {/* Host composer — same component + send path as the viewer, on
            the canvas surface (not the dark stage overlay). Sent messages
            land in the list through the chat subscription. */}
        {sessionId ? (
          <LiveChatComposer
            value={chatInput}
            onChangeText={setChatInput}
            onSend={handleHostSend}
            surface="canvas"
            placeholder={t('chat.hostPlaceholder')}
          />
        ) : null}
      </View>
    </FlagshipScreen>
  );
}
