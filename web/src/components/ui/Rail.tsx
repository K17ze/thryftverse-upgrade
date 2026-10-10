'use client';

/**
 * Rail — shared horizontal scroll shelf (APG carousel). The named group
 * is the carousel region, the scroller stays a real list, and each item
 * announces as a slide. Scroll-padding keeps the snapped first card at
 * the page gutter.
 *
 * Desktop affordances (capability-gated to hover-capable pointers, like
 * quick-actions): a clipped edge carries a subtle mask fade — the
 * trailing edge while content continues, the leading edge once scrolled
 * — and rail hover surfaces prev/next chevrons that page ~one viewport.
 * Keyboard focus reveals the same controls on every pointer capability;
 * ordinary touch keeps native swipe with no buttons or desktop mask.
 * Reduced motion collapses the smooth scroll and the fades
 * resolve instantly. Chevrons disable at the scroll ends, so a rail
 * that fits shows nothing.
 */

import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { prefersReducedMotion } from '@/lib/motion';
import { useMediaQuery } from '@/components/filters/useMediaQuery';
import { IconButton } from '@/components/ui/IconButton';

interface RailProps {
  label: string;
  children: React.ReactNode;
  /** Extra classes appended to the scroller (margins, padding-y). */
  className?: string;
  /** Slide total for the accessible name — falls back to the rendered
   *  children count when the caller doesn't know it (e.g. a capped window
   *  of a larger set should pass the rendered length). */
  count?: number;
  /** Replaces the default scroller geometry (`snap-x snap-mandatory
   *  scroll-px-4 gap-3 px-4 sm:scroll-px-6 sm:px-6`) for rails with
   *  bespoke gutters, gaps, bleed margins, or no snap. The base
   *  `no-scrollbar flex overflow-x-auto` always applies. */
  scrollerClassName?: string;
  /** Edge-fade reach. 'desktop' (default) fades clipped edges only on
   *  hover-capable pointers; 'always' fades on touch too — the PDP's
   *  pre-existing rail grammar (PdpRailScroller). */
  edgeFade?: 'desktop' | 'always';
}

const FADE = 44; // px of edge fade — enough to read as "more this way"

const SCROLLER_BASE = 'no-scrollbar flex overflow-x-auto';
const SCROLLER_GEOMETRY =
  'snap-x snap-mandatory scroll-px-4 gap-3 px-4 sm:scroll-px-6 sm:px-6';

export function Rail({
  label,
  children,
  className = '',
  count,
  scrollerClassName,
  edgeFade = 'desktop',
}: RailProps) {
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [edges, setEdges] = useState({ left: false, right: false });
  const hoverCapable = useMediaQuery('(hover: hover)');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 8;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
      setEdges((previous) => {
        if (previous.left === left && previous.right === right) return previous;
        return { left, right };
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    // The viewport can stay the same size while fetched cards or loaded
    // media change its scrollable width. Observe those objects too.
    for (const child of el.children) ro.observe(child);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [children]);

  const page = (dir: 1 | -1) => {
    if (dir === -1 ? !edges.left : !edges.right) return;
    const el = ref.current;
    if (!el) return;
    el.scrollBy({
      left: dir * el.clientWidth * 0.85,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const itemCount = count ?? Children.count(children);

  // The fade is content-honest: an edge only fades while the scroller
  // clips past it, so a rail that fits (or sits flush at an end) stays
  // unmasked. Touch pointers get no mask at all unless the rail opts in.
  const fadeOn = edgeFade === 'always' || hoverCapable;
  const mask = !fadeOn
    ? undefined
    : edges.left && edges.right
      ? `linear-gradient(to right, transparent 0, black ${FADE}px, black calc(100% - ${FADE}px), transparent 100%)`
      : edges.right
        ? `linear-gradient(to right, black 0, black calc(100% - ${FADE}px), transparent 100%)`
        : edges.left
          ? `linear-gradient(to right, transparent 0, black ${FADE}px, black 100%)`
          : undefined;

  return (
    /* The named group is the carousel region ("{label}, N items"), the
       scroller stays a real list, and each item announces as a slide
       with positional info. Callers already tag their items
       role="listitem" — cloneElement lays the "slide" roledescription on
       that same root node, so no wrapper div disturbs snap/gap
       (composite children that don't forward the prop simply keep their
       listitem role). */
    <div
      className="group/rail relative"
      role="group"
      aria-roledescription="carousel"
      aria-label={itemCount > 0 ? `${label}, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}` : label}
    >
      <div
        ref={ref}
        id={listId}
        role="list"
        className={`${SCROLLER_BASE} ${scrollerClassName ?? SCROLLER_GEOMETRY} ${className}`}
        style={mask ? { WebkitMaskImage: mask, maskImage: mask } : undefined}
      >
        {Children.map(children, (child) =>
          isValidElement(child) && child.type !== Fragment
            ? cloneElement(
                child as ReactElement<{ 'aria-roledescription'?: string }>,
                { 'aria-roledescription': 'slide' },
              )
            : child,
        )}
      </div>
      {(edges.left || edges.right) && (['left', 'right'] as const).map((side) => (
        <div
          key={side}
          className={`absolute top-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity group-has-[:focus-visible]/rail:opacity-100 group-has-[:focus-visible]/rail:pointer-events-auto [@media(hover:hover)]:group-hover/rail:opacity-100 [@media(hover:hover)]:group-hover/rail:pointer-events-auto ${
            side === 'left' ? 'left-2' : 'right-2'
          }`}
        >
          {/* Quiet edge control — a bare chevron at the rail's edge, not
              a floating circled button. The mask fade already clears the
              clipped media under it; hover/disabled/disclosure state all
              live on the wrapper + IconButton's own grammar. */}
          <IconButton
            quiet
            name={side === 'left' ? 'back' : 'forward'}
            aria-label={side === 'left' ? `Scroll ${label} back` : `Scroll ${label} forward`}
            aria-controls={listId}
            aria-disabled={side === 'left' ? !edges.left : !edges.right}
            className={(side === 'left' ? !edges.left : !edges.right) ? 'opacity-40' : undefined}
            onClick={() => page(side === 'left' ? -1 : 1)}
          />
        </div>
      ))}
    </div>
  );
}
