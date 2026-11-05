/**
 * scrollLock — refcounted body-scroll lock for overlay primitives.
 *
 * `document.body.style.overflow = 'hidden'` is the scroll lock every
 * overlay shares (Sheet, PdpLightbox, …). Written naively it breaks when
 * overlays stack: closing the top one restores `overflow: ''` while a
 * sibling underneath is still open, so the page scrolls behind a modal.
 *
 * Each overlay acquires a lock on mount and releases it on cleanup —
 * the body unlocks only when the last owner releases. Releases are
 * idempotent so double-cleanup (StrictMode, conditional portals) is safe.
 *
 * Lenis smooth-scrolls the window independently of body overflow, so the
 * first acquire also stops the active instance (wheel input is swallowed
 * instead of scrolling a locked page) and the last release restarts it.
 */

import { getActiveLenis } from '@/lib/lenis';

let lockCount = 0;
let savedOverflow: string | null = null;

/** True while at least one overlay holds the lock — SmoothScroll re-applies
 *  lenis.stop() when a fresh instance registers under an open overlay. */
export function isScrollLocked(): boolean {
  return lockCount > 0;
}

/** Lock body scrolling; returns an idempotent release function. */
export function lockBodyScroll(): () => void {
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    getActiveLenis()?.stop();
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow ?? '';
      savedOverflow = null;
      getActiveLenis()?.start();
    }
  };
}
