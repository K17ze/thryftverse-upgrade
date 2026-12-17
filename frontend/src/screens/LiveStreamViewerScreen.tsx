/**
 * LiveStreamViewerScreen — immersive live shopping viewer.
 *
 * Composition: the live video stage is the dominant object and fills the
 * viewport; overlays are restrained chrome on the dark media canvas
 * (EditorCanvas + scrim tokens, identical in both app themes). Chat is a
 * flat list with hairlines, not a card stack. The commerce dock is a single
 * contained panel: current lot, price, and bid/buy actions.
 *
 * Truthful UI (AGENTS §11): viewer counts, likes, chat, bids and lot
 * state come from the realtime contract only. Capabilities the backend
 * does not expose (a buy-now price on auction-only lots, a winner badge
 * before settlement) are omitted — never fabricated. Video playback needs
 * the LiveKit room: when the session
 * carries no token, or the native module is unavailable, the stage states
 * it plainly instead of pretending to play.
 *
 * This file is the orchestrator: session/subscription state lives in
 * hooks/livestream, and each surface region is a domain component under
 * components/livestream.
 */
import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Platform,
  KeyboardAvoidingView } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import type { RootStackParamList, NativeStackNavigationProp } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { EditorCanvas, ZIndex } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { useLiveKitRoom } from '../platform/streaming';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  useLiveStreamSession,
  useLiveBidActions,
  useLiveChatComposer,
  useLiveReactions,
  useLiveSellerActions,
  useSessionReminder } from '../hooks/livestream';
import { LiveStreamTopChrome } from '../components/livestream/LiveStreamTopChrome';
import { LiveChatList } from '../components/livestream/LiveChatList';
import { LiveLotDock } from '../components/livestream/LiveLotDock';
import { LiveChatComposer } from '../components/livestream/LiveChatComposer';
import { LiveBidOutcomeBanner } from '../components/livestream/LiveBidOutcomeBanner';
import { LiveItemSheet } from '../components/livestream/LiveItemSheet';
import { LiveBidSheet } from '../components/livestream/LiveBidSheet';
import { LiveBidHistorySheet } from '../components/livestream/LiveBidHistorySheet';
import {
  LiveStreamConnectingScreen,
  LiveStreamErrorScreen,
  LiveStreamEndedScreen,
  LiveStreamRemovedScreen,
  LiveStreamScheduledScreen } from '../components/livestream/LiveStreamStateScreens';
import { useStore } from '../store/useStore';
import { resolveStageCaption } from '../components/livestream/livestreamUtils';
import { LiveKitVideoSurface } from '../components/live/BroadcastPreview';

type LiveStreamViewerRoute = RouteProp<RootStackParamList, 'LiveStreamViewer'>;

export function LiveStreamViewerScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<LiveStreamViewerRoute>();
  const { colors } = useAppTheme();
  const { isOffline } = useConnectivity();
  const { t } = useAppTranslation('liveStreamViewer');

  const sessionId = route.params?.sessionId;

  // Sheet visibility — bid sheet is also closed by the bid flow once an
  // attempt settles, so the closer is handed to the bid hook.
  const [bidSheetVisible, setBidSheetVisible] = useState(false);
  const [itemSheetVisible, setItemSheetVisible] = useState(false);
  // The lot's masked bid ledger — opened from the dock's / item sheet's
  // bid count.
  const [bidHistoryVisible, setBidHistoryVisible] = useState(false);
  const closeBidSheet = useCallback(() => setBidSheetVisible(false), []);

  // ── Real-time session: connection, subscriptions, lot, chat, identity ──
  // viewerUserId lets the session hook recognise host-moderation events
  // addressed to this viewer (kick → removed state, mute → composer lock).
  const viewerUserId = useStore((s) => s.currentUser?.id);
  const {
    connectionState,
    stream,
    messages,
    pinnedMessage,
    adoptHeldMessage,
    viewerCount,
    likeCount,
    setLikeCount,
    sellerIdentity,
    streamEndSummary,
    currentLot,
    setCurrentLot,
    viewerMuted,
    reconnecting,
    retry } = useLiveStreamSession(sessionId, viewerUserId);

  // Real video plane — LiveKit room joined with the viewer token the backend
  // issued. When the session carries no credentials the hook stays
  // disconnected and the stage degrades honestly (no fake video surface).
  const liveKit = useLiveKitRoom(stream?.wsUrl ?? null, stream?.token ?? null);

  const {
    bidPending,
    buyNowPending,
    bidOutcome,
    bidCheckPending,
    settlePending,
    armedCeiling,
    purchaseCheck,
    purchaseCheckPending,
    handleBid,
    handleCheckBidStatus,
    handleBuyNow,
    handleCompleteCheckout,
    handleCheckPurchaseStatus,
    dismissUnknownBid,
    dismissPurchaseCheck } = useLiveBidActions({ sessionId, currentLot, setCurrentLot, closeBidSheet });

  const {
    isFollowing,
    followPending,
    handleShare,
    handleFollowToggle } = useLiveSellerActions({ sellerId: stream?.sellerId, sellerName: sellerIdentity?.name });

  const { chatInput, setChatInput, handleSendChat } = useLiveChatComposer(sessionId, adoptHeldMessage);

  // Reactions — the heart beside the composer. sendLike is paced
  // client-side (≤ ~3/sec) so taps never exhaust the server's per-viewer
  // bucket; the count converges through the live.like broadcast.
  const { sendLike } = useLiveReactions(sessionId, setLikeCount);

  const goBack = useCallback(() => navigation.goBack(), [navigation]);

  // ── Scheduled-show reminder ──
  // The notify-me toggle on the scheduled screen. Hidden for the host's own
  // show (the backend 409s — a control that cannot perform is removed, §11),
  // for a signed-out viewer (the fan-out pushes to accounts), and for a
  // backend without the remind endpoints (the hook's 404 → available=false).
  const reminder = useSessionReminder(sessionId);
  const isHostSession = Boolean(viewerUserId && stream?.sellerId && stream.sellerId === viewerUserId);
  const scheduledReminder =
    reminder.available && viewerUserId && !isHostSession
      ? {
          reminded: reminder.reminded,
          pending: reminder.pending,
          error: reminder.error,
          onToggle: reminder.toggle,
        }
      : undefined;

  // Video stage caption — honest about what the LiveKit room is doing.
  // hasRemoteVideo means a real subscribed track object exists, not just
  // publication metadata.
  const hasVideoCredentials = Boolean(stream?.wsUrl && stream?.token);
  const remoteVideoTrack = liveKit.remoteVideoTrack;
  const hasRemoteVideo = Boolean(remoteVideoTrack);
  const stageCaption = resolveStageCaption({
    hasVideoCredentials,
    roomState: liveKit.state,
    hasRemoteVideo,
    sessionReconnecting: reconnecting,
    t });

  // ── Connecting state — skeleton matching the live layout ──
  if (connectionState === 'connecting') {
    return (
      <LiveStreamConnectingScreen isOffline={isOffline} onBack={goBack} onRetry={retry} />
    );
  }

  // ── Error state ──
  if (connectionState === 'error') {
    return (
      <LiveStreamErrorScreen isOffline={isOffline} onBack={goBack} onRetry={retry} />
    );
  }

  // ── Stream ended state — offer the VOD replay only when the session
  //     actually carries a recordingUrl (egress persisted). Recording still
  //     processing or never enabled → no replay affordance, no dead player.
  if (connectionState === 'ended') {
    return (
      <LiveStreamEndedScreen
        summary={streamEndSummary}
        onBack={goBack}
        onWatchReplay={
          stream?.recordingUrl
            ? () => navigation.navigate('LiveStreamReplay', { sessionId })
            : undefined
        }
      />
    );
  }

  // ── Removed state — the host kicked this viewer; terminal, no retry ──
  if (connectionState === 'removed') {
    return <LiveStreamRemovedScreen onBack={goBack} />;
  }

  // ── Scheduled state — the show exists but has not gone live. The parked
  //     viewer gets the countdown and (when entitled) the notify-me toggle;
  //     the session hook transitions to the live stage on
  //     live.session.started without re-entry. ──
  if (connectionState === 'scheduled') {
    return (
      <LiveStreamScheduledScreen
        scheduledStartAt={stream?.scheduledStartAt}
        onBack={goBack}
        reminder={scheduledReminder}
      />
    );
  }

  // ── Live state — video-dominant stage with restrained chrome ──
  return (
    <View style={styles.stage}>
      <StatusBar barStyle="light-content" />

      {/* Video plane — the dominant object. When a remote video track is
          subscribed it fills the stage; otherwise the caption states what
          the room is doing (connecting / waiting / unavailable). */}
      {remoteVideoTrack ? (
        <LiveKitVideoSurface
          track={remoteVideoTrack}
          style={StyleSheet.absoluteFill}
          objectFit="cover"
          accessibilityLabel={t('video.a11yLabel')}
        />
      ) : null}
      {stageCaption ? (
        <View style={styles.stageCenter} pointerEvents="none">
          <Text style={[styles.stageCaption, { color: colors.scrimTextSecondary }]}>
            {stageCaption}
          </Text>
        </View>
      ) : null}

      {/* ── Top chrome: leave + seller identity (left), live badge + viewer
          count + share (right) ── */}
      <LiveStreamTopChrome
        sellerIdentity={sellerIdentity}
        canFollow={Boolean(stream?.sellerId)}
        isFollowing={isFollowing}
        followPending={followPending}
        viewerCount={viewerCount}
        onLeave={goBack}
        onFollowToggle={handleFollowToggle}
        onShare={handleShare}
      />

      {/* ── Bottom chrome: chat list, lot dock, composer ── */}
      <KeyboardAvoidingView
        style={styles.bottomOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {/* Chat — flat rows with hairlines over the stage; the host's
            pinned message sits atop the list when one is set */}
        <LiveChatList messages={messages} pinnedMessage={pinnedMessage} />

        {/* Lot status + winner checkout, then the single contained panel */}
        {currentLot ? (
          <LiveLotDock
            lot={currentLot}
            bidPending={bidPending}
            buyNowPending={buyNowPending}
            settlePending={settlePending}
            onOpenDetails={() => setItemSheetVisible(true)}
            onOpenBidSheet={() => setBidSheetVisible(true)}
            onOpenBidHistory={() => setBidHistoryVisible(true)}
            onBuyNow={handleBuyNow}
            onCompleteCheckout={handleCompleteCheckout}
            armedCeilingGbp={armedCeiling?.amountGbp ?? null}
          />
        ) : null}

        {/* Composer */}
        <LiveChatComposer
          value={chatInput}
          onChangeText={setChatInput}
          onSend={handleSendChat}
          muted={viewerMuted}
          onLike={sendLike}
          likeCount={likeCount}
        />
      </KeyboardAvoidingView>

      {/* ── Unknown outcome — the bid or the purchase may have committed;
          offer a real idempotent re-check, never fabricate confirmation.
          One banner slot: an unresolved purchase (money) takes precedence
          over the bid notice; resolving it lets the bid notice surface. ── */}
      {purchaseCheck ? (
        <LiveBidOutcomeBanner
          checkPending={purchaseCheckPending}
          onCheck={handleCheckPurchaseStatus}
          onDismiss={dismissPurchaseCheck}
          copy={{
            title: purchaseCheck.action === 'settle'
              ? t('unknown.settleTitle')
              : t('unknown.purchaseTitle'),
            subtitle: purchaseCheck.action === 'settle'
              ? t('unknown.settleSubtitle')
              : t('unknown.purchaseSubtitle'),
            checkLabel: t('unknown.checkResult'),
            dismissLabel: t('unknown.dismiss'),
            checkA11yLabel: t('a11y.checkOrderStatus'),
            dismissA11yLabel: t('a11y.dismissOrderStatus'),
          }}
        />
      ) : bidOutcome === 'unknown' ? (
        <LiveBidOutcomeBanner
          checkPending={bidCheckPending}
          onCheck={handleCheckBidStatus}
          onDismiss={dismissUnknownBid}
          copy={{
            title: t('unknown.title'),
            subtitle: t('unknown.subtitle'),
            checkLabel: t('unknown.checkResult'),
            dismissLabel: t('unknown.dismiss'),
            checkA11yLabel: t('a11y.checkBidStatus'),
            dismissA11yLabel: t('a11y.dismissBidStatus'),
          }}
        />
      ) : null}

      {/* ── Item detail sheet ── */}
      {itemSheetVisible && currentLot ? (
        <LiveItemSheet
          lot={currentLot}
          buyNowPending={buyNowPending}
          onClose={() => setItemSheetVisible(false)}
          onPlaceBid={() => { setItemSheetVisible(false); setBidSheetVisible(true); }}
          onBuyNow={() => { setItemSheetVisible(false); handleBuyNow(); }}
          onOpenBidHistory={() => { setItemSheetVisible(false); setBidHistoryVisible(true); }}
          onSearchImage={currentLot.imageUri
            ? () => {
                setItemSheetVisible(false);
                navigation.navigate('VisualSearch', { initialImageUri: currentLot.imageUri });
              }
            : undefined}
        />
      ) : null}

      {/* ── Bid sheet ── */}
      {bidSheetVisible && currentLot ? (
        <LiveBidSheet
          lot={currentLot}
          bidPending={bidPending}
          onBid={handleBid}
          onClose={closeBidSheet}
        />
      ) : null}

      {/* ── Bid history — the lot's masked ledger, opened from either
          count. Keyed to the lot's identity so a rollover re-reads the
          new lot's book instead of keeping the old one on screen. ── */}
      {bidHistoryVisible && currentLot ? (
        <LiveBidHistorySheet
          key={currentLot.lotId ?? currentLot.id}
          sessionId={sessionId}
          lot={currentLot}
          onClose={() => setBidHistoryVisible(false)}
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles — stage chrome only; region styles live with their components
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  // ── Video stage — theme-independent dark media canvas ──
  stage: {
    flex: 1,
    backgroundColor: EditorCanvas },
  stageCenter: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center' },
  stageCaption: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  // ── Bottom overlay ──
  bottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: ZIndex.elevated } });
