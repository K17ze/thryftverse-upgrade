'use client';

import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { formatScheduled } from '@/components/live/UpcomingRail';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { HostLotBoard } from '../HostLotBoard';

interface HostBroadcastBackstageProps {
  session: LiveSession;
  attachPreview: (el: HTMLVideoElement | null) => void;
  cameraCheck: 'idle' | 'requesting' | 'on' | 'denied';
  startCameraCheck: () => Promise<void>;
  stopCameraCheck: () => void;
  goLive: () => Promise<void>;
  goingLive: boolean;
  goLiveError: string | null;
}

export function HostBroadcastBackstage({
  session,
  attachPreview,
  cameraCheck,
  startCameraCheck,
  stopCameraCheck,
  goLive,
  goingLive,
  goLiveError,
}: HostBroadcastBackstageProps) {
  return (
    <div className="mx-auto w-full max-w-compact px-4 pb-16 pt-4 sm:px-6 lg:max-w-content">
      <div className="flex items-center gap-2">
        <IconButton
          name="back"
          href="/live"
          aria-label="Back to live hub"
          className="-ml-2"
        />
        <h1 className="clamp-1 min-w-0 flex-1 text-section-title font-semibold text-text-primary">
          {session.title}
        </h1>
        {/* Quiet status word — only LIVE earns the badge. */}
        <span className="shrink-0 text-label text-text-muted">
          {session.scheduledAt ? 'Scheduled' : 'Not live'}
        </span>
      </div>

      <div className="mt-5 lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-10">
        <div className="min-w-0">
          {/* Camera check — a local getUserMedia preview. The caption
              carries the honesty: nothing leaves the device. */}
          <div className="relative aspect-hero w-full overflow-hidden rounded-xl bg-surface-alt">
            <video
              ref={attachPreview}
              muted
              playsInline
              autoPlay
              aria-label="Local camera preview"
              className={`h-full w-full object-cover ${
                cameraCheck === 'on' ? '' : 'hidden'
              }`}
            />
            {cameraCheck !== 'on' ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <Icon name="videocam" size={32} className="text-text-muted" />
                <p className="max-w-bubble text-caption text-text-secondary">
                  {cameraCheck === 'denied'
                    ? 'Camera access was denied — allow it in the browser, or skip ahead and go live anyway.'
                    : 'Check your framing before you go live. The preview is local — nothing is broadcast yet.'}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  icon="camera"
                  onClick={() => void startCameraCheck()}
                >
                  {cameraCheck === 'denied' ? 'Try again' : 'Check camera & mic'}
                </Button>
              </div>
            ) : (
              <IconButton
                name="close"
                onMediaFilled
                onClick={stopCameraCheck}
                aria-label="Stop camera preview"
                size={18}
                className="absolute right-3 top-3"
              />
            )}
          </div>

          <div className="mt-6">
            <HostLotBoard sessionId={session.id} live={false} />
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-20">
          {session.scheduledAt ? (
            <p className="mt-5 text-body text-text-secondary lg:mt-0">
              Airing {formatScheduled(session.scheduledAt)} — it sits under
              Coming up on web and mobile until you start.
            </p>
          ) : (
            <p className="mt-5 text-body text-text-secondary lg:mt-0">
              The room is ready — go live when you are. Followers and
              reminder-holders get notified on start.
            </p>
          )}
          <Button
            variant="danger"
            size="lg"
            fullWidth
            onClick={() => void goLive()}
            disabled={goingLive}
            className="mt-4"
          >
            {goingLive ? 'Going live…' : 'Go live now'}
          </Button>
          {goLiveError ? (
            <p role="alert" className="mt-2 text-caption text-danger-text">
              {goLiveError}
            </p>
          ) : null}
          <p className="mt-3 text-meta text-text-muted">
            Going live opens the broadcast room and asks for camera and mic
            access — the session still runs chat and lots if you decline.
          </p>
        </div>
      </div>
    </div>
  );
}
