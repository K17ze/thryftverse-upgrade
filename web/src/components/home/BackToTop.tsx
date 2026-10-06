import { useEffect, useState } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { prefersReducedMotion } from '@/lib/motion';

/**
 * BackToTop — quiet floating control that appears after ~2 viewports of
 * scroll (Pinterest/Vinted deep-feed grammar). Reduced-motion sessions
 * jump instead of smooth-scrolling; the button mounts only when useful,
 * so it never sits in the tab order at the top of the feed.
 */
export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const update = () => setVisible(window.scrollY > window.innerHeight * 2);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  if (!visible) return null;

  return (
    <IconButton
      elevated
      name="arrowUp"
      size={20}
      aria-label="Back to top"
      onClick={() =>
        window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
      }
      className="fade-in fixed bottom-22 right-4 z-sticky md:bottom-6 md:right-6"
    />
  );
}
