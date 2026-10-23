'use client';

/**
 * PosterHeartBurst — double-tap love marker. The web equivalent of the
 * mobile particle burst is deliberately quieter: one heart that scales
 * in and fades (the `poster-heart` keyframe), at the tap point.
 * Coordinates are client coords — the glyph is `position: fixed` so it
 * lands exactly under the tap regardless of the stage box.
 */

import { Icon } from '@/components/ui/Icon';

interface PosterHeartBurstProps {
  x: number;
  y: number;
}

export function PosterHeartBurst({ x, y }: PosterHeartBurstProps) {
  return (
    <span
      aria-hidden
      className="poster-heart pointer-events-none fixed z-[70] text-scrim-text-primary"
      style={{ left: x, top: y }}
    >
      <Icon name="heart" filled size={48} />
    </span>
  );
}
