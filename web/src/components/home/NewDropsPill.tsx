import React from 'react';
import { prefersReducedMotion } from '@/lib/motion';

/** Shared jump-to-head for every new-drops affordance — the floating
 *  pill below lg and the control bar's docked count at lg+. */
export function scrollToFeedTop() {
  window.scrollTo({
    top: 0,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
}

/**
 * "N new drops" pill — appears when a refresh lands new units while
 * the user is down-feed; tapping scrolls home and clears it. Mobile
 * grammar only: at lg+ the same affordance docks inside HomeControlBar,
 * so the floating pill drops out of the composition entirely.
 */
export function NewDropsPill({
  newDrops,
  onDismiss,
}: {
  newDrops: number;
  onDismiss: () => void;
}) {
  if (newDrops <= 0) return null;

  return (
    <button
      type="button"
      onClick={() => {
        onDismiss();
        scrollToFeedTop();
      }}
      className="pressable sticky top-26 z-elevated mx-auto mt-2 flex w-fit min-h-9 items-center gap-1.5 rounded-md bg-surface-elevated px-4 text-caption font-semibold text-text-primary shadow-modal border border-border lg:hidden"
    >
      {newDrops} new {newDrops === 1 ? 'drop' : 'drops'}
    </button>
  );
}
