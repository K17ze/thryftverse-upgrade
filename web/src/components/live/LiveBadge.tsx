'use client';

/**
 * LIVE badge — red chip with a pulsing presence dot. The only badge on
 * the live surface; everything else is media + type. The ping drops
 * entirely under reduced motion (the in-app preference isn't reachable
 * by a CSS media query — the JS gate covers both signals).
 */

import { useReducedMotion } from '@/lib/motion';

export function LiveBadge({ className = '' }: { className?: string }) {
  const reducedMotion = useReducedMotion();
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md bg-danger px-2 py-1 text-meta font-semibold uppercase tracking-wide text-scrim-text-primary ${className}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {reducedMotion ? null : (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-scrim-text-primary opacity-80" />
        )}
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-scrim-text-primary" />
      </span>
      Live
    </span>
  );
}
