'use client';

/**
 * useHeroScrolledOut — hero-out-of-viewport signal for the profile's
 * condensed rail identity (mobile parity: UserProfileScreen's collapsed
 * header appears once the hero scrolls away, so the compact bar never
 * duplicates on-screen content).
 *
 * Scroll-based rather than IntersectionObserver because the threshold is
 * the hero's bottom edge crossing the sticky site header — 56px below
 * md, 72px from md — which a resize-aware listener reads directly. The
 * ref is a callback so the listeners attach when the hero mounts, not
 * when the component does — the hero can land after an async profile
 * resolve.
 */

import { useCallback, useEffect, useState } from 'react';

export function useHeroScrolledOut<T extends HTMLElement = HTMLDivElement>() {
  const [heroEl, setHeroEl] = useState<T | null>(null);
  const [scrolledOut, setScrolledOut] = useState(false);

  const heroRef = useCallback((node: T | null) => setHeroEl(node), []);

  useEffect(() => {
    if (!heroEl) return;
    const update = () => {
      const headerH = window.matchMedia('(min-width: 768px)').matches ? 72 : 56;
      setScrolledOut(heroEl.getBoundingClientRect().bottom <= headerH);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [heroEl]);

  return { heroRef, scrolledOut };
}
