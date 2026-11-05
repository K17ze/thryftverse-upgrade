'use client';

/**
 * HostBroadcastRoom — the live-mode host room once the session is
 * resolved and host authority proven. Three phases, mirroring the mobile
 * seller screen:
 *
 *  - backstage: scheduled/created session — the real lot queue, an
 *    optional local camera check (getUserMedia only, nothing is
 *    published), and the Go live control wired to POST /:id/start.
 *  - live: the device's own published LiveKit track on stage (muted,
 *    playsInline), LIVE + viewer + elapsed chrome, mic/camera toggles,
 *    the lot board, real chat and viewer moderation.
 *  - ended: the server's totals when live.session.ended delivered them.
 *
 * Every number and state is server truth — media failures degrade the
 * stage only, never the session.
 */

import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { Spinner } from '@/components/ui/Spinner';
import { LiveBadge } from '@/components/live/LiveBadge';
import { formatCount, formatPrice } from '@/lib/utils/format';
import type { LiveSession } from '@/lib/data/fixtures-media';
import * as liveService from '@/lib/api/services/live';
import { useHostBroadcast } from './useHostBroadcast';
import { ElapsedClock } from './room/ElapsedClock';

// The room is a client-only console behind a session probe — every
// phase and side panel is a separate island whose chunk fetches on
// first entry, each with a skeleton reserving its geometry.
const HostBroadcastBackstage = dynamic(
  () => import('./room/HostBroadcastBackstage').then((m) => m.HostBroadcastBackstage),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Loading broadcast" className="mx-auto w-full max-w-shell px-4 pt-4 sm:px-6" aria-busy>
        <div className="skeleton aspect-video w-full rounded-xl" />
      </div>
    ),
  },
);
const HostBroadcastEnded = dynamic(
  () => import('./room/HostBroadcastEnded').then((m) => m.HostBroadcastEnded),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Loading stream settings" className="mx-auto w-full max-w-narrow px-4 pt-16 sm:px-6" aria-busy>
        <div className="skeleton h-8 w-64 rounded-md" />
        <div className="skeleton mt-6 h-40 w-full rounded-xl" />
      </div>
    ),
  },
);
const HostLotBoard = dynamic(
  () => import('./HostLotBoard').then((m) => m.HostLotBoard),
  {
    ssr: false,
    loading: () => <div className="skeleton h-40 w-full rounded-lg" aria-hidden />,
  },
);
const HostViewerPanel = dynamic(
  () => import('./HostViewerPanel').then((m) => m.HostViewerPanel),
  {
    ssr: false,
    loading: () => <div className="skeleton h-32 w-full rounded-lg" aria-hidden />,
  },
);
const HostLiveChat = dynamic(
  () => import('./HostLiveChat').then((m) => m.HostLiveChat),
  {
    ssr: false,
    loading: () => <div className="skeleton h-64 w-full rounded-lg" aria-hidden />,
  },
);

interface HostBroadcastRoomProps {
  session: LiveSession;
  /** A host token already minted by the console's access probe — the room
   *  reuses it for the first connect instead of minting again. */
  hostToken?: liveService.StreamJoinToken | null;
}

const captureToggle =
  'pressable inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-caption font-semibold transition-colors';

export function HostBroadcastRoom({ session, hostToken }: HostBroadcastRoomProps) {
  const broadcast = useHostBroadcast(session, hostToken);
  const {
    phase,
    media,
    mediaError,
    attachPreview,
    goLive,
    goingLive,
    goLiveError,
    endBroadcast,
    ending,
    endError,
    endSummary,
    startedAtMs,
    viewerCount,
    messages,
    pinnedMessageId,
    chatters,
    send,
    mutedViewers,
    muteViewer,
    unmuteViewer,
    kickViewer,
    pinMessage,
    micMuted,
    camMuted,
    toggleMic,
    toggleCamera,
    cameraCheck,
    startCameraCheck,
    stopCameraCheck,
    retryMedia,
  } = broadcast;

  const mutedIds = new Set(mutedViewers.map((v) => v.userId));

  // Show-metrics strip — the live board's own contract: the SSE viewer
  // count plus the shared lot queue (same ['live-lots'] cache the lot
  // board polls and bid events invalidate). Lots-sold and running sales
  // reuse the server's own end-summary formula (Σ high_bid over sold
  // lots), so the live strip and the ended totals agree by construction.
  const { data: showLots } = useQuery({
    queryKey: ['live-lots', session.id],
    enabled: phase === 'live',
    queryFn: ({ signal }) => liveService.fetchSessionLots(session.id, signal),
  });
  const lotsSold = (showLots ?? []).filter((lot) => lot.status === 'sold');
  const salesTotal = lotsSold.reduce((sum, lot) => sum + lot.highBid, 0);
  const metricLine = [
    viewerCount != null
      ? `${formatCount(viewerCount)} ${viewerCount === 1 ? 'viewer' : 'viewers'}`
      : null,
    showLots != null
      ? `${lotsSold.length} ${lotsSold.length === 1 ? 'lot' : 'lots'} sold`
      : null,
    salesTotal > 0 ? formatPrice(salesTotal) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // ── Ended ────────────────────────────────────────────────────────
  if (phase === 'ended') {
    return (
      <HostBroadcastEnded
        session={session}
        endSummary={endSummary}
        startedAtMs={startedAtMs}
      />
    );
  }

  // ── Backstage ────────────────────────────────────────────────────
  if (phase === 'backstage') {
    return (
      <HostBroadcastBackstage
        session={session}
        attachPreview={attachPreview}
        cameraCheck={cameraCheck}
        startCameraCheck={startCameraCheck}
        stopCameraCheck={stopCameraCheck}
        goLive={goLive}
        goingLive={goingLive}
        goLiveError={goLiveError}
      />
    );
  }

  // ── Live ─────────────────────────────────────────────────────────
  return (
    <div className="mx-auto w-full max-w-shell px-4 pb-12 pt-4 sm:px-6">
      <div className="flex items-center gap-2">
        <IconButton
          name="back"
          href="/live"
          aria-label="Back to live hub — the show keeps running"
          className="-ml-2"
        />
        <h1 className="clamp-1 min-w-0 flex-1 text-section-title font-semibold text-text-primary">
          {session.title}
        </h1>
        <Button
          variant="danger"
          size="sm"
          onClick={() => void endBroadcast()}
          disabled={ending}
        >
          {ending ? 'Ending…' : 'End stream'}
        </Button>
      </div>
      {/* Metrics strip — quiet counter row, not a panel; every figure is
          the wire's own (SSE presence + the lot queue the board polls). */}
      {metricLine ? (
        <p className="tnum mt-1 text-meta text-text-muted">{metricLine}</p>
      ) : null}
      {endError ? (
        <p role="alert" className="mt-2 text-caption text-danger-text">
          {endError}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-scrim-ink">
            <video
              ref={attachPreview}
              muted
              playsInline
              autoPlay
              aria-label="Your broadcast preview"
              className={`h-full w-full object-cover ${
                media === 'published' ? '' : 'hidden'
              }`}
            />
            <div className="absolute inset-x-0 top-0 flex items-start justify-between p-3">
              <LiveBadge />
              <div className="flex items-center gap-1.5">
                {viewerCount != null ? (
                  <MediaBadge icon="eye" className="tnum" aria-label="Viewers">
                    {formatCount(viewerCount)}
                  </MediaBadge>
                ) : null}
                {startedAtMs != null ? (
                  <MediaBadge
                    icon="clock"
                    className="tnum"
                    aria-label="Elapsed time"
                    suppressHydrationWarning
                  >
                    <ElapsedClock startedAtMs={startedAtMs} />
                  </MediaBadge>
                ) : null}
              </div>
            </div>

            {/* Media states — the session is live regardless; only the
                media plane is degraded when publish fails. */}
            {media !== 'published' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-alt/95 px-6 text-center">
                {media === 'connecting' ? (
                  <>
                    <Spinner size={24} tone="neutral" />
                    <p className="text-caption text-text-secondary">
                      Connecting to the broadcast room…
                    </p>
                  </>
                ) : media === 'requesting' ? (
                  <>
                    <Icon name="camera" size={32} className="text-text-muted" />
                    <p className="max-w-bubble text-caption text-text-secondary">
                      Waiting for camera &amp; mic access — your browser is
                      asking for permission.
                    </p>
                  </>
                ) : (
                  <>
                    <Icon name="videocam" size={32} className="text-text-muted" />
                    <p className="max-w-bubble text-caption text-text-secondary">
                      {mediaError ??
                        'No video is being broadcast — the show is still live for chat and bids.'}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={retryMedia}
                    >
                      Retry camera &amp; mic
                    </Button>
                  </>
                )}
              </div>
            ) : null}
          </div>

          {/* Capture toggles — real track mute/unmute, shown only while a
              publication exists. */}
          {media === 'published' ? (
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                aria-pressed={micMuted}
                onClick={toggleMic}
                className={`${captureToggle} ${
                  micMuted
                    ? 'border-border bg-surface-alt text-text-muted'
                    : 'border-border text-text-primary hover:bg-surface-alt'
                }`}
              >
                <Icon name="mic" size={14} />
                {micMuted ? 'Mic muted' : 'Mic on'}
              </button>
              <button
                type="button"
                aria-pressed={camMuted}
                onClick={toggleCamera}
                className={`${captureToggle} ${
                  camMuted
                    ? 'border-border bg-surface-alt text-text-muted'
                    : 'border-border text-text-primary hover:bg-surface-alt'
                }`}
              >
                <Icon name="videocam" size={14} />
                {camMuted ? 'Camera off' : 'Camera on'}
              </button>
            </div>
          ) : null}
          <p className="mt-2 text-meta text-text-muted">
            {media === 'published'
              ? 'Broadcasting — this preview is what viewers see.'
              : 'Live without video — chat, lots and moderation still run.'}
          </p>

          <div className="mt-6">
            <HostLotBoard sessionId={session.id} live />
          </div>
        </div>

        <aside aria-label="Viewers and chat" className="flex w-full flex-col gap-6 border-t border-border-subtle pt-5 lg:w-85 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
          <HostViewerPanel
            viewerCount={viewerCount}
            chatters={chatters}
            muted={mutedViewers}
            onMute={muteViewer}
            onUnmute={unmuteViewer}
            onKick={kickViewer}
          />
          <HostLiveChat
            messages={messages}
            pinnedMessageId={pinnedMessageId}
            send={send}
            mutedIds={mutedIds}
            onMute={muteViewer}
            onUnmute={unmuteViewer}
            onKick={kickViewer}
            onPin={pinMessage}
          />
        </aside>
      </div>
    </div>
  );
}
