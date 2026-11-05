/**
 * lenis — process-wide handle on the active Lenis instance.
 *
 * ReactLenis owns the instance inside the React tree (components reach it
 * through useLenis); non-React callers — the refcounted body-scroll lock
 * and imperative scroll helpers — need the same object, so SmoothScroll
 * registers it here on mount. `null` whenever smooth scroll is off
 * (reduced-motion sessions never mount ReactLenis).
 */

import type Lenis from 'lenis';
import { prefersReducedMotion } from '@/lib/motion';

let active: Lenis | null = null;

export function setActiveLenis(lenis: Lenis | null): void {
  active = lenis;
}

export function getActiveLenis(): Lenis | null {
  return active;
}

/**
 * Programmatic page scroll. Routes through Lenis when smooth scroll is
 * live so an in-flight wheel animation can't fight the jump; falls back
 * to native scrollTo — instant under reduced motion (Lenis would already
 * be unmounted, and prefersReducedMotion covers the in-app class too).
 */
export function scrollPageTo(top: number): void {
  if (active) {
    active.scrollTo(top);
    return;
  }
  window.scrollTo({
    top,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
}

/**
 * Scroll an element into view on the page scroller. Lenis honours the
 * chrome's scroll-padding-top when it owns the scroll; the native
 * fallback keeps block semantics and collapses to instant under
 * reduced motion — a bare scrollIntoView({behavior:'smooth'}) ignores
 * both the in-app preference and Lenis' in-flight animation.
 *
 * Lenis has no block:'center' equivalent, so 'center' is expressed as an
 * offset: element centre lands at viewport centre (scroll-padding still
 * applies through Lenis' own target math). 'start' is the default;
 * 'end'/'nearest' fall back to native — no call site needs them.
 */
export function scrollElementTo(el: HTMLElement, block: ScrollLogicalPosition = 'start'): void {
  if (active) {
    if (block === 'center') {
      const padding = Number.parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingTop,
      );
      const offset =
        el.offsetHeight / 2 -
        window.innerHeight / 2 +
        (Number.isNaN(padding) ? 0 : padding);
      active.scrollTo(el, { offset });
      return;
    }
    if (block === 'start') {
      active.scrollTo(el);
      return;
    }
  }
  el.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block,
  });
}
