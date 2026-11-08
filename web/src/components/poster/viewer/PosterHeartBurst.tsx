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
      // Transient feedback sits on the elevated stratum — above stage
      // content, never above persistent chrome or a dialog: a tap marker
      // must not out-rank the shell it was tapped inside.
      className="poster-heart pointer-events-none fixed z-elevated text-scrim-text-primary"
      style={{ left: x, top: y }}
    >
      <Icon name="heart" filled size={48} />
    </span>
  );
}
