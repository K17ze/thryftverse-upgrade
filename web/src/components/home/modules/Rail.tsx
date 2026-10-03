'use client';

/**
 * Rail — shared horizontal snap-scroll shelf for home module bands.
 * scroll-padding keeps the snapped first card at the page gutter;
 * desktop (hover-capable) rail hover/focus surfaces prev/next arrows
 * that page ~one viewport of cards. No autoplay, no fade mask.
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
import { IconButton } from '@/components/ui/IconButton';

interface RailProps {
  label: string;
  children: React.ReactNode;
  className?: string;
  /** Slide total for the accessible name — falls back to the rendered
   *  children count when the caller doesn't know it (e.g. a capped window
   *  of a larger set should pass the rendered length). */
  count?: number;
}

export function Rail({ label, children, className = '', count }: RailProps) {
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setEdges({
        left: el.scrollLeft > 8,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 8,
      });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  const page = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({
      left: dir * el.clientWidth * 0.85,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const itemCount = count ?? Children.count(children);

  return (
    /* APG carousel: the named group is the carousel region ("{label}, N
       items"), the scroller stays a real list, and each item announces as
       a slide with positional info. Callers already tag their items
       role="listitem" — cloneElement lays the "slide" roledescription on
       that same root node, so no wrapper div disturbs snap/gap (composite
       children that don't forward the prop simply keep their listitem
       role). */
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
        className={`no-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 sm:scroll-px-6 sm:px-6 ${className}`}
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
      {(['left', 'right'] as const).map((side) => (
        /* Tailwind v4 emits `flex`/`inline-flex` after `hidden`, so
           display-gating breaks — the arrows must be opacity +
           pointer-events gated. `[@media(hover:none)]:hidden` is safe
           (variant sorts after unconditionals). IconButton injects
           `disabled:opacity-40`, which sorts after `disabled:opacity-0`
           at equal specificity — the `!`s keep edge arrows at 0 at
           rest while hover/focus-within (higher-specificity
           !important) still reveals them. */
        <IconButton
          key={side}
          contained
          name={side === 'left' ? 'back' : 'forward'}
          aria-label={side === 'left' ? `Scroll ${label} back` : `Scroll ${label} forward`}
          aria-controls={listId}
          disabled={side === 'left' ? !edges.left : !edges.right}
          onClick={() => page(side === 'left' ? -1 : 1)}
          className={`absolute top-1/2 -translate-y-1/2 opacity-0 pointer-events-none transition-opacity disabled:opacity-0! [@media(hover:none)]:hidden [@media(hover:hover)]:group-hover/rail:opacity-100! [@media(hover:hover)]:group-hover/rail:pointer-events-auto [@media(hover:hover)]:group-focus-within/rail:opacity-100! [@media(hover:hover)]:group-focus-within/rail:pointer-events-auto ${
            side === 'left' ? 'left-2' : 'right-2'
          }`}
        />
      ))}
    </div>
  );
}
