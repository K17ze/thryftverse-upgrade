'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ReactLenis, useLenis } from 'lenis/react';
import { setActiveLenis } from '@/lib/lenis';
import { isScrollLocked } from '@/lib/a11y/scrollLock';

/**
 * SmoothScroll — site-wide Lenis (https://github.com/darkroomengineering/lenis)
 * smooth scrolling for the App Router shell.
 *
 * Mounted once in the root layout inside <Providers>. `root` mode binds Lenis
 * to window/documentElement — no wrapper divs, so layout, sticky chrome and
 * native anchors (the skip link, hash deep-links) are untouched. `autoRaf`
 * drives the animation loop; reduced-motion users get the plain scroll path
 * untouched — the same gate the app's `reduce-motion` class applies to
 * every other animation in the tree.
 *
 * The app's accessibility pref adds `reduce-motion` to <html> at runtime
 * (and a live Settings toggle can add it without a reload), so the enabled
 * check watches both the OS media query AND that class via MutationObserver.
 *
 * `allowNestedScroll` lets wheel/touch gestures inside genuinely scrollable
 * descendants (sheets, chat panes, filter rails, dropdowns) scroll natively
 * until their edge, then chain to the page — without it Lenis swallows the
 * event and the page scrolls instead of the panel.
 */

function useSmoothScrollEnabled(): boolean {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const read = () =>
      setEnabled(
        !media.matches &&
          !document.documentElement.classList.contains('reduce-motion'),
      );
    read();
    media.addEventListener('change', read);
    // The Settings reduce-motion toggle mutates <html> classes, not the OS
    // media query — observe it so the gate follows live toggles.
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => {
      media.removeEventListener('change', read);
      observer.disconnect();
    };
  }, []);

  return enabled;
}

function RouteScrollReset() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lenis = useLenis();

  useEffect(() => {
    // By the time passive effects run, the router has already chosen this
    // navigation's scroll position — top for pushes, restored for
    // back/forward, untouched for `scroll: false` pushes and in-page
    // history syncs (facet toggles, ?page echoes). Adopt whatever it
    // settled on: syncing Lenis' target to the live position kills any
    // in-flight smooth scroll that would otherwise drag the page back to
    // the previous route's depth. Forcing top here instead would yank
    // users to the page head on every filter change.
    lenis?.scrollTo(window.scrollY, { immediate: true, force: true });
  }, [pathname, searchParams, lenis]);

  return null;
}

/** Publishes the live instance to lib/lenis so non-React callers (the
 *  scroll lock, scrollPageTo) can stop/jump it. A fresh instance born
 *  under an open overlay re-applies the stop the lock already issued. */
function LenisRegistry() {
  const lenis = useLenis();

  useEffect(() => {
    setActiveLenis(lenis ?? null);
    if (lenis && isScrollLocked()) lenis.stop();
    return () => setActiveLenis(null);
  }, [lenis]);

  return null;
}

export function SmoothScroll({ children }: { children: ReactNode }) {
  const enabled = useSmoothScrollEnabled();

  return (
    <>
      {enabled && (
        <ReactLenis root options={{ autoRaf: true, allowNestedScroll: true }}>
          {/* useSearchParams requires a Suspense boundary under the App Router. */}
          <Suspense fallback={null}>
            <RouteScrollReset />
            <LenisRegistry />
          </Suspense>
        </ReactLenis>
      )}
      {children}
    </>
  );
}
