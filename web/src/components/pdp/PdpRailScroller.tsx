'use client';

/**
 * PdpRailScroller — horizontal scroll container for the PDP's tile rails
 * (seller closet, similar items, recently viewed). A thin specialization
 * of the shared Rail: PDP tiles free-scroll (no snap) and keep the
 * pre-existing always-on edge fade — the mask renders on touch too,
 * which is this rail's established grammar. Hover-capable desktops add
 * the shared edge chevrons on top.
 */

import { Rail } from '@/components/ui/Rail';

interface PdpRailScrollerProps {
  /** Carousel region label — announced as "{label}, N items". */
  label: string;
  children: React.ReactNode;
  className?: string;
}

export function PdpRailScroller({ label, children, className = '' }: PdpRailScrollerProps) {
  return (
    <Rail
      label={label}
      edgeFade="always"
      scrollerClassName="gap-2 px-4 sm:px-6 [&_.group:hover_h3]:underline [&_.group:hover_h3]:underline-offset-2"
      className={className}
    >
      {children}
    </Rail>
  );
}
