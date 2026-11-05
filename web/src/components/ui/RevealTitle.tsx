'use client';

/**
 * RevealTitle — the editorial h1 treatment shared by the brand surfaces
 * (onboarding intro, about, sustainability, buyer-protection): one
 * restrained SplitText rise on load. The vendored component only honours
 * the OS media query, so the app's `reduce-motion` class is gated here —
 * reduced sessions get the plain heading, same as every other motion
 * consumer in the tree (lib/motion policy).
 *
 * SplitText is lazy-imported: GSAP + ScrollTrigger + SplitText is ~130KB
 * raw that would otherwise sit in every consumer's first-load JS. The
 * Suspense fallback keeps a plain semantic h1 in the SSR HTML and first
 * paint; the animated split swaps in once the chunk arrives. Reduced-
 * motion sessions render the plain h1 after hydration (the lazy chunk
 * may still be fetched once during the hydration pass — bounded cost).
 */

import { lazy, Suspense } from 'react';
import { useReducedMotion } from '@/lib/motion';

const SplitText = lazy(() => import('@/components/react-bits/SplitText/SplitText'));

export function RevealTitle({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const reduced = useReducedMotion();

  if (reduced) {
    return <h1 className={className}>{text}</h1>;
  }

  return (
    <Suspense fallback={<h1 className={className}>{text}</h1>}>
      <SplitText
        tag="h1"
        text={text}
        className={className}
        textAlign="left"
        trigger="load"
        effect="rise"
        duration={0.9}
        delay={45}
      />
    </Suspense>
  );
}
