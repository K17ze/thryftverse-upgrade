'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';

type ProfileCoverVideoProps = {
  src: string;
  poster?: string;
  username: string;
};

export function ProfileCoverVideo({
  src,
  poster,
  username,
}: ProfileCoverVideoProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || failed) return;
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            if (entries.some((entry) => !entry.isIntersecting)) video.pause();
          });
    observer?.observe(video);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') video.pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      video.pause();
    };
  }, [failed]);

  const toggle = async () => {
    const video = videoRef.current;
    if (!video || failed) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    try {
      await video.play();
    } catch {
      return;
    }
  };

  if (failed) return null;
  return (
    <>
      <video
        ref={videoRef}
        src={src}
        poster={poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onError={() => setFailed(true)}
        className="absolute inset-0 h-full w-full object-cover lg:object-[50%_35%]"
      />
      {/* Top-right — the band's floating-control zone (the top scrim
          exists for contrast here). Bottom-left sits under the -mt-12
          avatar overlap at ≤1024px; bottom-right is the edit camera. */}
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={`${isPlaying ? 'Pause' : 'Play'} cover video for ${username}`}
        className="pressable absolute right-2 top-2 z-10 flex h-11 w-11 items-center justify-center"
      >
        <Icon
          name={isPlaying ? 'pause' : 'play'}
          size={20}
          className="text-scrim-text-primary drop-scrim"
        />
      </button>
    </>
  );
}
