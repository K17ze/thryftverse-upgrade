'use client';

/**
 * useScrollDirection — committed window scroll direction for chrome that
 * yields the viewport: secondary pinned bars retreat on scroll-down and
 * return on scroll-up (Linear / Pinterest / eBay grammar). The masthead
 * itself never moves — this feeds `CollapsibleChrome`, which owns the
 * pin/translate logic on the element.
 *
 * Direction commits only after DIRECTION_DELTA_PX of travel in the new
 * direction — the dead zone is the hysteresis, so resting jitter and
 * micro-scrolls never flicker chrome. Rubber-band overscroll (negative
 * scrollY, or past the document's max on iOS) is swallowed without
 * committing. Returns `null` — chrome visible — until the first
 * committed direction, and resets on every route change.
 *
 * Passive listener, rAF-throttled: scrollY is read inside the frame and
 * the only write is the committed direction (state updates bail on
 * repeats) — nothing here can thrash layout. SSR-safe: no window reads
 * outside the effect.
 */

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

export type ScrollDirection = 'up' | 'down';

/** Travel (px) in the new direction required to commit a flip. */
const DIRECTION_DELTA_PX = 10;

export function useScrollDirection(): ScrollDirection | null {
  const pathname = usePathname();
  const [direction, setDirection] = useState<ScrollDirection | null>(null);

  // Pathname is a dep so route change resets to visible chrome and a
  // fresh `lastY` — one effect owns both subscription and reset.
  useEffect(() => {
    setDirection(null);
    let lastY = window.scrollY;
    let frame = 0;

    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const maxY = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      // Overscroll reports out-of-range positions — drop the sample
      // entirely so a bounce can't move `lastY` or fake a direction.
      if (y < 0 || y > maxY) return;
      const delta = y - lastY;
      if (Math.abs(delta) < DIRECTION_DELTA_PX) return;
      lastY = y;
      const next: ScrollDirection = delta > 0 ? 'down' : 'up';
      setDirection((prev) => (prev === next ? prev : next));
    };

    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return direction;
}
