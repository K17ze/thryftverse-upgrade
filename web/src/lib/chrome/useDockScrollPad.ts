'use client';

import { useEffect } from 'react';

/**
 * WCAG 2.4.11 — scroll-padding is global CSS and cannot split per
 * route, so a surface whose pinned bottom dock is taller than the
 * shared 68px pad raises it here: the dock sets `--chrome-dock-bottom`
 * on <html> for the pad shortfall while it is mounted, and the base
 * rule folds it into scroll-padding-bottom. Restored on unmount.
 *
 * extraPx = occupied bottom union − base pad, e.g. a 75px dock floating
 * over the 68px tab bar occupies 143px → extra 75; the enclosed
 * checkout bar occupying 77px over a 68px pad → extra 9.
 */
export function useDockScrollPad(extraPx: number, active = true) {
  useEffect(() => {
    if (!active) return;
    const el = document.documentElement;
    el.style.setProperty('--chrome-dock-bottom', `${extraPx}px`);
    return () => {
      el.style.removeProperty('--chrome-dock-bottom');
    };
  }, [extraPx, active]);
}
