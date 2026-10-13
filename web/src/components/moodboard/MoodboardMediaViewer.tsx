'use client';

import { useState } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { isUsableUri } from '@/lib/utils/media';
import type { MoodboardCanvasObject } from './moodboardCanvasModel';

export function MoodboardMediaPreview({
  object,
  priority,
  sizes,
}: {
  object: MoodboardCanvasObject;
  priority?: boolean;
  sizes?: string;
}) {
  const ratio = Number.isFinite(object.aspectRatio) && object.aspectRatio > 0 ? object.aspectRatio : 0.8;
  return (
    <div className="relative" style={{ aspectRatio: String(ratio) }}>
      {object.unavailable || (object.kind === 'video' && !isUsableUri(object.imageUri)) ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-alt px-2 text-text-secondary">
          <Icon name={object.kind === 'video' ? 'play' : 'image'} size={24} />
          <span className="text-meta">{object.unavailable ? 'Source unavailable' : 'Video'}</span>
        </div>
      ) : (
        <AppImage src={object.imageUri} alt={object.title} aspectRatio={ratio} priority={priority} sizes={sizes} />
      )}
      {object.kind === 'video' && isUsableUri(object.imageUri) && !object.unavailable ? (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 text-meta text-scrim-text-primary drop-scrim"
        >
          <Icon name="play" size={20} />
          Video
        </span>
      ) : null}
    </div>
  );
}

export function MoodboardMediaViewer({
  object,
  onClose,
}: {
  object: MoodboardCanvasObject | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={object !== null} onClose={onClose} title={object?.title || 'Board media'} maxWidth={900}>
      {object ? <MediaContent key={`${object.id}:${object.videoUri ?? object.imageUri}`} object={object} /> : null}
    </Sheet>
  );
}

function MediaContent({ object }: { object: MoodboardCanvasObject }) {
  const video = object.kind === 'video';
  const uri = video ? object.videoUri : object.imageUri;
  const usable = !object.unavailable && isUsableUri(uri);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ratio = Number.isFinite(object.aspectRatio) && object.aspectRatio > 0 ? object.aspectRatio : 0.8;
  const retry = () => {
    setLoaded(false);
    setFailed(false);
    setAttempt((v) => v + 1);
  };

  return (
    <div className="p-4 sm:p-6">
      <div
        className="relative mx-auto flex max-h-[65dvh] items-center justify-center overflow-hidden"
        style={{ aspectRatio: String(ratio), maxWidth: `min(100%, ${ratio * 65}dvh)` }}
      >
        {usable && !failed ? (
          video ? (
            <video
              key={attempt}
              src={uri}
              poster={isUsableUri(object.imageUri) ? object.imageUri : undefined}
              controls
              playsInline
              preload="metadata"
              aria-label={object.title}
              className="h-full max-h-[65dvh] w-full object-contain"
              onLoadedData={() => setLoaded(true)}
              onLoadedMetadata={() => setLoaded(true)}
              onError={() => setFailed(true)}
            />
          ) : (
            // Full-source inspection bypasses image cropping and preserves native load/error events.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={attempt}
              src={uri}
              alt={object.title}
              className="h-full max-h-[65dvh] w-full object-contain"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              ref={(element) => {
                if (element?.complete && element.naturalWidth > 0) setLoaded(true);
              }}
            />
          )
        ) : (
          <div className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-3 bg-surface-alt px-4 text-center">
            <Icon name={video ? 'videocam' : 'image'} size={32} className="text-text-muted" />
            <p role="alert" className="text-body text-text-secondary">
              {usable ? `${video ? 'Video' : 'Image'} could not load.` : `${video ? 'Video' : 'Image'} unavailable.`}
            </p>
            {usable ? (
              <button
                type="button"
                onClick={retry}
                className="pressable min-h-11 px-4 text-body font-medium text-text-primary"
              >
                Retry
              </button>
            ) : null}
          </div>
        )}
        {usable && !failed && !loaded ? (
          <span className="pointer-events-none absolute left-3 top-3 text-meta text-text-secondary" role="status">
            Loading {video ? 'video' : 'image'}…
          </span>
        ) : null}
      </div>
    </div>
  );
}
