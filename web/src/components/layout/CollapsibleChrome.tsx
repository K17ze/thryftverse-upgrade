'use client';

/**
 * CollapsibleChrome — the shared scroll-away wrapper for secondary
 * pinned chrome: the home feed control bar, the profile tab rail, the
 * closet filter toolbar, the results toolbar. Committed scroll-down
 * slides the bar up behind the opaque z-sticky masthead (bars sit one
 * tier down at z-elevated); committed scroll-up or nearing the top
 * returns it. The masthead itself never moves.
 *
 * Zero layout shift: the element keeps its sticky slot and flow space —
 * only a transform moves, so nothing reflows and sticky positioning is
 * untouched. `visibility:hidden` lands a beat after the slide ends so
 * hidden chrome is also unfocusable — no tab stops into offscreen
 * controls — and lifts instantly on reveal.
 *
 * Two measured details keep the mechanism identical on every surface:
 *  - `clearance` — how far below the masthead the bar pins — comes from
 *    the element's own computed `top`, so a bar stacked under another
 *    (closet filters pinned under the profile tab rail) travels the
 *    extra pixels to fully clear the header rather than hover mid-gap.
 *  - the bar retreats only once it's actually pinned — in-flow chrome
 *    inside a page head or hero never slides away early.
 *
 * Reduced motion needs no branch: the global transition squash (the OS
 * `prefers-reduced-motion` block in globals.css plus the
 * `html.reduce-motion` rules from AccessibilityPrefs) makes the swap
 * instant. Non-sticky callers render inert.
 */

import {
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type RefObject,
} from 'react';
import { useScrollDirection } from '@/lib/hooks/useScrollDirection';

/** Masthead height — h-14 below md, h-18 from md (layout/Header.tsx). */
function headerHeight(): number {
  return window.matchMedia('(min-width: 768px)').matches ? 72 : 56;
}

/** scrollY below which chrome is always visible — the near-top zone. */
const NEAR_TOP_PX = 8;

// Frame-locked motion tokens (UPX-1): short-3 is the default interaction
// duration; --ease-standard stays the shared app curve.
const SLIDE = 'transform var(--motion-duration-short-3) var(--ease-standard)';

export function CollapsibleChrome({
  className = '',
  style,
  children,
  ref: forwardedRef,
  onFocusCapture,
  onBlurCapture,
  ...rest
}: ComponentPropsWithRef<'div'>) {
  const direction = useScrollDirection();
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [pinned, setPinned] = useState(false);
  const [clearance, setClearance] = useState(0);
  const [focusWithin, setFocusWithin] = useState(false);

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    let sticky = false;
    let stickyTop = 0;

    const check = () => {
      // A transformed bar's rect already sits above its pin point, so
      // `pinned` stays latched while hidden — it clears only when the
      // transform is off and the element is back in flow near the top.
      setPinned(
        sticky &&
          window.scrollY > NEAR_TOP_PX &&
          el.getBoundingClientRect().top <= stickyTop + 1,
      );
    };

    const measure = () => {
      const cs = getComputedStyle(el);
      sticky = cs.position === 'sticky';
      stickyTop = parseFloat(cs.top) || 0;
      // Bars pinned flush under the masthead need only their own height;
      // bars stacked under a sibling rail add the gap so they clear the
      // header's bottom edge too.
      setClearance(Math.max(0, stickyTop - headerHeight()));
      check();
    };

    measure();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Scrolling must not remove the control a keyboard user is operating.
  // Keep the bar present until focus moves outside its controls.
  const hidden = pinned && direction === 'down' && !focusWithin;

  return (
    <div
      {...rest}
      onFocusCapture={(event) => {
        setFocusWithin(true);
        onFocusCapture?.(event);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusWithin(false);
        }
        onBlurCapture?.(event);
      }}
      ref={(node: HTMLDivElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          (forwardedRef as RefObject<HTMLDivElement | null>).current = node;
        }
      }}
      className={`will-change-transform ${className}`}
      style={{
        ...style,
        transform: hidden
          ? `translateY(calc(-100% - ${clearance}px))`
          : undefined,
        // Delayed on hide so the slide finishes before the bar leaves the
        // a11y tree/tab order; instant on reveal. The delay is the same
        // token as the slide duration so they can't drift apart.
        visibility: hidden ? 'hidden' : undefined,
        transition: hidden
          ? `${SLIDE}, visibility 0s var(--motion-duration-short-3)`
          : SLIDE,
      }}
    >
      {children}
    </div>
  );
}
