'use client';

import { type RefObject } from 'react';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { LivePlayer } from '@/components/live/LivePlayer';
import { Icon } from '@/components/ui/Icon';

/** LivePlayer's live-track attach points — a replay never mounts them,
 *  so the callbacks are inert by contract, not stubbed-over bugs. */
const attachNothing = () => {};

/** The chapter on the stage — one lot's CONFIRMED clip (egress 'ended' +
 *  a persisted URL). The caller derives it; this component never infers
 *  playability from the lot's status. */
export interface ReplayStageClip {
  url: string;
  lotLabel: string;
}

interface ReplayStageProps {
  stageRef: RefObject<HTMLDivElement | null>;
  session: LiveSession;
  playbackFailed: boolean;
  playbackAttempt: number;
  onRetryPlayback: () => void;
  /** Chapter mode — this lot's clip plays on the stage instead of the
   *  full recording (the native replay's chapter model: one player, the
   *  escape is "Back to full show"). Null plays the full recording. */
  clip?: ReplayStageClip | null;
}

export function ReplayStage({
  stageRef,
  session,
  playbackFailed,
  playbackAttempt,
  onRetryPlayback,
  clip = null,
}: ReplayStageProps) {
  return (
    <div
      ref={stageRef}
      className="relative aspect-video w-full overflow-hidden rounded-xl bg-scrim-ink"
    >
      {playbackFailed ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <Icon name="warning" size={32} className="text-scrim-text-secondary" />
          <p className="text-body font-semibold text-scrim-text-primary">
            Couldn’t play this {clip ? 'clip' : 'replay'}
          </p>
          <p className="max-w-bubble text-caption text-scrim-text-secondary">
            The {clip ? 'clip' : 'recording'} link may have expired — fetching
            it again usually fixes it.
          </p>
          <button
            type="button"
            onClick={onRetryPlayback}
            className="pressable mt-1 inline-flex h-10 items-center gap-2 rounded-md bg-scrim-text-primary px-5 text-caption font-semibold text-scrim-ink"
          >
            <Icon name="refresh" size={14} />
            Retry
          </button>
        </div>
      ) : clip ? (
        /* Chapter mode — the stage plays this lot's confirmed clip through
           the same player anatomy as the full recording (one player, a
           fresh element per chapter/attempt so a retry is a fresh watch
           attempt, not a resume of the failed source). */
        <video
          key={`lot:${playbackAttempt}`}
          src={clip.url}
          controls
          playsInline
          preload="metadata"
          poster={session.coverUri || undefined}
          aria-label={`${clip.lotLabel} clip`}
          className="absolute inset-0 h-full w-full bg-scrim-ink object-contain"
        />
      ) : (
        <LivePlayer
          key={playbackAttempt}
          session={session}
          state="ended"
          endSummary={null}
          attachVideo={attachNothing}
          attachAudio={attachNothing}
          onRetry={onRetryPlayback}
        />
      )}
    </div>
  );
}