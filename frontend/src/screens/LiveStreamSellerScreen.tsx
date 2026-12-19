/**
 * LiveStreamSellerScreen — broadcaster experience (thin orchestrator).
 *
 * Three phases: setup → live → summary. All state lives in
 * hooks/livestream (useSellerListings, useSellerBroadcast,
 * useSellerLotControls); each phase renders as a domain component under
 * components/livestream.
 *
 * Truthful UI (AGENTS §11):
 * - Lots are the seller's real active listings, scheduled onto the session
 *   through the backend lot engine — no demo lots, no simulated go-live.
 * - The camera surface shows the real broadcast feed once the LiveKit room
 *   publishes (BroadcastPreview renders the published track); before that
 *   it is a local framing preview and the caption says so. Publish failure
 *   degrades to an honest 'Video unavailable' state — the session stays
 *   live for lots and chat.
 * - Session lifecycle goes through the real backend routes
 *   (services/liveBroadcastApi). When session creation fails, the
 *   screen reports the error — it never pretends to be live.
 * - Viewer count, chat and bid events come from realtime subscriptions.
 *   Metrics that are not reported (likes, earnings mid-stream) are omitted.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import {
  useSellerListings,
  useSellerBroadcast,
  useSellerLotControls } from '../hooks/livestream';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  fetchHostSessionSummaries,
  type HostSessionSummary } from '../services/liveBroadcastApi';
import { LiveSellerSetupPhase } from '../components/livestream/LiveSellerSetupPhase';
import { LiveSellerLivePhase } from '../components/livestream/LiveSellerLivePhase';
import { LiveSellerLotPanel } from '../components/livestream/LiveSellerLotPanel';
import { LiveSellerQueueSheet } from '../components/livestream/LiveSellerQueueSheet';
import { LiveSellerSummaryPhase } from '../components/livestream/LiveSellerSummaryPhase';
import { LivePastShowsSheet } from '../components/livestream/LivePastShowsSheet';

type LiveStreamSellerRoute = RouteProp<RootStackParamList, 'LiveStreamSeller'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

export function LiveStreamSellerScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<LiveStreamSellerRoute>();
  const currentUser = useStore((s) => s.currentUser);
  const { t } = useAppTranslation('liveSeller');

  const resumeSessionId = route.params?.sessionId;

  // Stream title is setup-phase form state; it feeds handleGoLive inside
  // useSellerBroadcast and edits clear the setup error (preserved pairing).
  const [title, setTitle] = useState('');

  const listings = useSellerListings(currentUser?.id);
  const broadcast = useSellerBroadcast({
    resumeSessionId,
    selectedListings: listings.selectedListings,
    title });
  const lotControls = useSellerLotControls({
    sessionId: broadcast.sessionId,
    lots: broadcast.lots,
    currentLotIndex: broadcast.currentLotIndex,
    setLots: broadcast.setLots,
    setCurrentLotIndex: broadcast.setCurrentLotIndex,
    setSettlementStatus: broadcast.setSettlementStatus,
    // The show's configured bidding window — sent as durationSeconds when
    // a lot opens; null (resumed session) falls back to the default.
    openWindowSeconds: broadcast.lotWindowSeconds,
    recordSale: broadcast.recordSale });

  const handleTitleChange = useCallback((text: string) => {
    setTitle(text);
    broadcast.setSetupError(null);
  }, [broadcast.setSetupError]);

  const handleBack = useCallback(() => navigation.goBack(), [navigation]);
  const handleCreateListing = useCallback(() => navigation.navigate('Sell'), [navigation]);

  // ── End-stream confirmation (H-2) ──
  // Every end affordance — the header "End" and the lot panel's all-done
  // "End stream" — opens this one sheet; the destructive call fires only
  // from the confirm action. Ending kills a revenue-bearing broadcast, so
  // it is never one tap.
  const [endConfirmVisible, setEndConfirmVisible] = useState(false);
  const requestEndStream = useCallback(() => setEndConfirmVisible(true), []);
  const dismissEndConfirm = useCallback(() => setEndConfirmVisible(false), []);
  const confirmEndStream = useCallback(() => {
    setEndConfirmVisible(false);
    broadcast.handleEndStream();
  }, [broadcast.handleEndStream]);

  // ── Mid-stream lot queue (item 6) ──
  // The lot panel's queue target and add target open the one queue sheet —
  // 'queue' (what is up next, what can be featured) or 'add' (the listing
  // picker). The screen owns the sheet; the panel never mutates the queue
  // directly, exactly like the end-stream confirmation.
  const [queueSheetMode, setQueueSheetMode] = useState<'queue' | 'add' | null>(null);
  const requestQueue = useCallback(() => setQueueSheetMode('queue'), []);
  const requestAddLot = useCallback(() => setQueueSheetMode('add'), []);
  const dismissQueueSheet = useCallback(() => setQueueSheetMode(null), []);

  // ── Show history (migration 412) ──
  // The setup header's "Past shows" action opens the persisted show-history
  // sheet; a row re-opens that show's summary in view mode. The screen owns
  // both — same ownership rule as the end confirmation and queue sheet.
  const [pastShowsVisible, setPastShowsVisible] = useState(false);
  const [viewingPastSummary, setViewingPastSummary] = useState<HostSessionSummary | null>(null);
  // The persisted record backing the just-ended summary. The end route
  // writes it before responding, so the read lands immediately and upgrades
  // the ephemeral end-event numbers with the tracked peak and the
  // lots-shown/clips lines. Best-effort: a failed read keeps the ephemeral
  // numbers (the honest fallback — never a fabricated record), and a
  // pre-migration session simply has no row. Keyed by session id — a second
  // show on the same console must never inherit the first show's record.
  const [endedRecord, setEndedRecord] = useState<{
    sessionId: string;
    record: HostSessionSummary;
  } | null>(null);
  const endedSessionId = broadcast.sessionId;
  useEffect(() => {
    if (broadcast.phase !== 'summary' || !endedSessionId) return;
    if (endedRecord?.sessionId === endedSessionId) return;
    let cancelled = false;
    void (async () => {
      try {
        const rows = await fetchHostSessionSummaries({ sessionId: endedSessionId });
        if (!cancelled && rows.length > 0) {
          setEndedRecord({ sessionId: endedSessionId, record: rows[0] });
        }
      } catch {
        // Keep the ephemeral numbers — the fallback is honest.
      }
    })();
    return () => { cancelled = true; };
  }, [broadcast.phase, endedSessionId, endedRecord]);
  // The record renders only for the session it belongs to. Explicit null
  // guard — `endedRecord?.sessionId === endedSessionId` alone is true when
  // BOTH are absent (undefined === undefined), which would then read
  // .record off null.
  const endedRecordForSession =
    endedRecord != null && endedRecord.sessionId === endedSessionId
      ? endedRecord.record
      : null;

  // ── Setup phase ──
  if (broadcast.phase === 'setup') {
    // A past show re-opened from the history sheet — the summary surface
    // in view mode. Done/Back returns to the setup console; the seller
    // cannot go live from inside a re-opened summary.
    if (viewingPastSummary) {
      const record = viewingPastSummary;
      return (
        <LiveSellerSummaryPhase
          viewerCount={record.viewerCountAtEnd}
          lotsSold={record.lotsSold}
          totalSalesMinor={record.gmvMinor}
          peakViewers={record.peakViewers}
          lotsShown={record.lotsShown}
          clips={{ requested: record.clipsRequested, ended: record.clipsEnded }}
          identity={{ title: record.title, endedAt: record.endedAt }}
          onDone={() => setViewingPastSummary(null)}
          onBack={() => setViewingPastSummary(null)}
        />
      );
    }
    return (
      <View style={{ flex: 1 }}>
        <LiveSellerSetupPhase
          title={title}
          onTitleChange={handleTitleChange}
          listings={listings.listings}
          listingsLoading={listings.listingsLoading}
          listingsError={listings.listingsError}
          selectedIds={listings.selectedIds}
          onToggleListing={listings.toggleListing}
          onRetryListings={listings.loadListings}
          onCreateListing={handleCreateListing}
          onGoLive={broadcast.handleGoLive}
          goingLive={broadcast.goingLive}
          onScheduleShow={broadcast.handleScheduleShow}
          scheduling={broadcast.scheduling}
          setupError={broadcast.setupError}
          onViewPastShows={() => setPastShowsVisible(true)}
          onBack={handleBack}
        />
        {/* Mount-gated like the queue sheet — every open re-reads the
            persisted history, so a show ended since the last open is
            already in the list. */}
        {pastShowsVisible ? (
          <LivePastShowsSheet
            onDismiss={() => setPastShowsVisible(false)}
            onSelect={(summary) => {
              setPastShowsVisible(false);
              setViewingPastSummary(summary);
            }}
          />
        ) : null}
      </View>
    );
  }

  // ── Summary phase ──
  if (broadcast.phase === 'summary') {
    // The persisted record (migration 412) backs the numbers when the
    // end-route read landed; the ephemeral end-event stats are the
    // fallback until it does (or if the read failed / the session
    // predates the record).
    const record = endedRecordForSession;
    return (
      <LiveSellerSummaryPhase
        viewerCount={record ? record.viewerCountAtEnd : broadcast.viewerCount}
        lotsSold={record ? record.lotsSold : broadcast.lotsSold}
        totalSalesMinor={record ? record.gmvMinor : broadcast.totalSalesMinor}
        peakViewers={record?.peakViewers ?? null}
        lotsShown={record?.lotsShown ?? null}
        clips={record ? { requested: record.clipsRequested, ended: record.clipsEnded } : null}
        onDone={handleBack}
        onBack={handleBack}
      />
    );
  }

  // ── Live phase ──
  return (
    <View style={{ flex: 1 }}>
      <LiveSellerLivePhase
        session={broadcast.session}
        endingStream={broadcast.endingStream}
        endError={broadcast.endError}
        onRequestEndStream={requestEndStream}
        liveKitState={broadcast.liveKit.state}
        publishState={broadcast.publishState}
        publishError={broadcast.publishError}
        liveVideoTrack={broadcast.liveKit.localVideoTrack}
        viewerCount={broadcast.viewerCount}
        liveSeconds={broadcast.liveSeconds}
        messages={broadcast.messages}
        pinnedMessage={broadcast.pinnedMessage}
        onHeldMessage={broadcast.adoptHeldMessage}
        likeCount={broadcast.likeCount}
        sessionReconnecting={broadcast.reconnecting}
        lotPanel={
          lotControls.currentLot ? (
            <LiveSellerLotPanel
              currentLot={lotControls.currentLot}
              nextLot={lotControls.nextLot}
              currentLotIndex={broadcast.currentLotIndex}
              lotsCount={broadcast.lots.length}
              remainingLots={lotControls.remainingLots}
              settlementStatus={broadcast.settlementStatus}
              lotActionPending={lotControls.lotActionPending}
              settlePending={lotControls.settlePending}
              endingStream={broadcast.endingStream}
              configuredWindowSeconds={broadcast.lotWindowSeconds}
              onOpenLot={lotControls.handleOpenLot}
              onCloseLot={lotControls.handleCloseLot}
              onCancelLot={lotControls.handleCancelLot}
              onNextLot={lotControls.handleNextLot}
              onSettleLot={lotControls.handleSettleLot}
              onRequestEnd={requestEndStream}
              onRequestQueue={requestQueue}
              onRequestAddLot={requestAddLot}
            />
          ) : null
        }
      />

      {/* Mid-stream lot queue — in-stage overlay owned by the orchestrator,
          the same ownership rule as the end confirmation. Feature re-points
          the current lot through the locked PUT; add schedules a new lot
          into the queue. The sheet closes itself after a successful pin. */}
      {queueSheetMode !== null && broadcast.sessionId ? (
        <LiveSellerQueueSheet
          initialMode={queueSheetMode}
          lots={broadcast.lots}
          currentLotIndex={broadcast.currentLotIndex}
          featurePending={lotControls.featurePending}
          addLotPending={lotControls.addLotPending}
          listings={listings.listings}
          listingsLoading={listings.listingsLoading}
          listingsError={listings.listingsError}
          onRetryListings={listings.loadListings}
          onFeatureLot={lotControls.handleFeatureLot}
          onAddLot={lotControls.handleAddLot}
          onClose={dismissQueueSheet}
        />
      ) : null}

      {/* End-stream confirm — full-screen sheet owned by the orchestrator.
          On confirm it closes and the in-flight state returns to the live
          phase (header spinner + honest endError on failure). */}
      <ConfirmationSheet
        visible={endConfirmVisible}
        onDismiss={dismissEndConfirm}
        title={t('endStream.confirmTitle')}
        message={t('endStream.confirmBody')}
        confirmLabel={t('endStream.confirmAction')}
        cancelLabel={t('endStream.cancelAction')}
        variant="danger"
        busy={broadcast.endingStream}
        onConfirm={confirmEndStream}
      />
    </View>
  );
}
