/**
 * livestreamUtils — pure display helpers for the live stream viewer
 * surface. Shared by the lot dock, sheets and stage caption so the mapping
 * rules live in exactly one place.
 */

import { useEffect, useState } from 'react';
import type { ThemeColors } from '../../theme/ThemeContext';
import type { LiveKitConnectionState } from '../../platform/streaming/useLiveKitRoom';
import type { LiveLot, LiveStreamChatMessage, LotStatus } from '../../services/liveShoppingApi';

export type LiveStreamTranslate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Seconds until the server-set closes_at deadline — ticks once a second while
 * the lot is active. Returns null when the lot carries no deadline (host
 * closes manually) so no countdown is ever fabricated.
 */
export function useServerCountdown(closesAt: string | null | undefined, active: boolean): number | null {
  const [remaining, setRemaining] = useState<number | null>(null);
  useEffect(() => {
    if (!active || !closesAt) {
      setRemaining(null);
      return;
    }
    const target = Date.parse(closesAt);
    if (!Number.isFinite(target)) {
      setRemaining(null);
      return;
    }
    const tick = () => setRemaining(Math.max(0, Math.floor((target - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [closesAt, active]);
  return remaining;
}

export function lotStatusLabel(status: LotStatus, currentPrice: number, t: LiveStreamTranslate): string {
  switch (status) {
    case 'scheduled':
      return t('lotStatus.comingUp');
    case 'open':
      return t('lotStatus.openForBidding');
    case 'closing':
      return t('lotStatus.closingSoon');
    case 'sold':
      return t('lotStatus.sold', { price: currentPrice });
    case 'passed':
      return t('lotStatus.passed');
    case 'cancelled':
      return t('lotStatus.cancelled');
  }
}

export function lotStatusColor(status: LotStatus, colors: ThemeColors): string {
  switch (status) {
    case 'open':
    case 'sold':
      return colors.scrimDeltaPositive;
    case 'closing':
      // On the scrim/overlay the themed warningText fails worst-case AA
      // (~2.3:1 on bright media); scrimWarning is the on-media rung (4.6:1).
      return colors.scrimWarning;
    default:
      return colors.scrimTextSecondary;
  }
}

export function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Live-lot anti-snipe budget — mirrors the fixed server constant
 *  LIVE_LOT_ANTI_SNIPE_MAX_EXTENSIONS (backend/api/src/routes/
 *  liveLotEngine.ts). The wire contract carries only the spent count
 *  (extensionCount); the budget itself is not a per-lot field. */
export const LIVE_LOT_MAX_EXTENSIONS = 5;

/** Dock-countdown suffix for the anti-snipe budget: 'ext n/max' while
 *  extensions remain, 'final' once the budget is exhausted, null before
 *  the first extension so an un-extended lot stays quiet. Resolves
 *  through the catalogue — no English is written into the source. */
export function formatExtensionBudget(
  extensionCount: number | null | undefined,
  t: LiveStreamTranslate,
): string | null {
  if (extensionCount == null || extensionCount <= 0) return null;
  return extensionCount >= LIVE_LOT_MAX_EXTENSIONS
    ? t('extension.final')
    : t('extension.remaining', { count: extensionCount, max: LIVE_LOT_MAX_EXTENSIONS });
}

/** Screen-reader phrasing for the anti-snipe budget — fuller grammar than
 *  the compressed 'ext n/max' dock suffix. */
export function describeExtensionBudget(
  extensionCount: number | null | undefined,
  t: LiveStreamTranslate,
): string | null {
  if (extensionCount == null || extensionCount <= 0) return null;
  return extensionCount >= LIVE_LOT_MAX_EXTENSIONS
    ? t('extension.a11yFinal')
    : t('extension.a11yRemaining', { count: extensionCount, max: LIVE_LOT_MAX_EXTENSIONS });
}

export function formatViewerCount(count: number): string | number {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}K` : count;
}

/** Maps the realtime lot status onto the viewer-facing LotStatus enum. */
export function deriveLotStatus(currentLot: LiveLot | null): LotStatus | null {
  if (!currentLot) return null;
  if (currentLot.status === 'upcoming') return 'scheduled';
  if (currentLot.status === 'active') {
    if (currentLot.timeRemaining != null && currentLot.timeRemaining <= 10) return 'closing';
    return 'open';
  }
  if (currentLot.status === 'sold') return 'sold';
  if (currentLot.status === 'passed') return 'passed';
  return null;
}

/** Quick-bid ladder shown in the bid sheet. Suggestions must satisfy the
 *  lot's min_increment — a rung below it would be rejected server-side.
 *  Falls back to the fixed ladder when the lot carries no increment. */
export function suggestedBidAmounts(base: number, minIncrementMinor?: number | null): number[] {
  const inc = minIncrementMinor != null && minIncrementMinor > 0
    ? minIncrementMinor / 100
    : null;
  if (inc == null) {
    return [base + 1, base + 5, base + 10, base + 20];
  }
  const ladder = [inc, inc * 2, inc * 5, inc * 10].map((delta) => base + delta);
  // Round to 2dp to avoid float noise in minor-unit arithmetic.
  return [...new Set(ladder.map((v) => Math.round(v * 100) / 100))];
}

/** True only for the winning viewer of a sold lot. The real contract
 *  carries `winnerId` (the winner's user id) on `lot.sold`; 'You' is the
 *  demo-path marker kept for mock sessions. */
export function isWinningViewer(currentLot: LiveLot | null, viewerUserId?: string | null): boolean {
  if (currentLot?.status !== 'sold') return false;
  if (currentLot.winnerId) {
    return currentLot.winnerId === viewerUserId || currentLot.winnerId === 'me';
  }
  return currentLot.currentHighBidder === 'You';
}

/** Stage caption — honest about what the live feed is doing. The session
 *  resnapshot state wins: while the realtime transport recovers, bids, chat
 *  and the lot are stale regardless of whether video still plays. Null when
 *  video is playing or when the session simply carries no credentials (the
 *  stage then degrades without a message). */
export function resolveStageCaption(args: {
  hasVideoCredentials: boolean;
  roomState: LiveKitConnectionState;
  hasRemoteVideo: boolean;
  /** True while the session's realtime feed is reconnecting or
   *  resnapshotting — the data on stage is stale until it clears. */
  sessionReconnecting?: boolean;
  t: LiveStreamTranslate;
}): string | null {
  const { hasVideoCredentials, roomState, hasRemoteVideo, sessionReconnecting, t } = args;
  if (sessionReconnecting) return t('session.reconnecting');
  if (!hasVideoCredentials) return null;
  if (roomState === 'connecting' || roomState === 'reconnecting') {
    return t('video.connecting');
  }
  if (roomState === 'error') return t('video.unavailable');
  if (roomState === 'connected' && !hasRemoteVideo) return t('video.waitingForHost');
  return null;
}

/**
 * Whether a chat row may be reported.
 *
 * The long-press and the screen-reader hint that describes it have to agree, so
 * the rule lives here next to the rest of the live-viewer mapping rules rather
 * than inline in the list. A signed-in viewer can report another person's chat
 * message: system, bid and purchase rows carry no author to report, and a
 * viewer reporting their own message is not a report.
 */
export function canReportChatMessage(
  viewerUserId: string | null | undefined,
  message: Pick<LiveStreamChatMessage, 'userId' | 'type'>,
): boolean {
  if (!viewerUserId) return false;
  if (message.type !== 'message') return false;
  return message.userId !== viewerUserId;
}
