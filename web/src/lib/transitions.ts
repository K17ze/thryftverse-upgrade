'use client';

/**
 * transitions.ts — the app's single View Transition seam.
 *
 * Primary in-app navigation (masthead departments + utilities, tab bar,
 * PDP back/breadcrumb, tile → PDP) routes through here so a route swap
 * reads as one quiet crossfade instead of a hard cut. The seam is
 * deliberately narrow: call sites opt in per interaction, and the grammar
 * in globals.css animates opacity only — the ::view-transition group
 * never moves geometry, so nothing slides, grows or morphs.
 *
 * Policy (mirrors the reduced-motion contract in lib/motion):
 *   - `document.startViewTransition` absent (Firefox/Safari <18.4, older
 *     WebViews) or reduced motion requested → plain navigation, zero
 *     ceremony. The stylesheet carries a matching squash as backstop.
 *   - The update callback stays open for ~2 frames after `router.push`
 *     returns. App Router commits route changes asynchronously (React
 *     transition), so releasing immediately would let the browser
 *     snapshot the *departing* page as the "new" state; two frames covers
 *     the commit for routes whose payload is already prefetched — which
 *     is exactly the primary-nav surface this seam serves. A 150ms race
 *     cap guarantees a suspended frame loop can never stall a navigation.
 *   - Repeated clicks while a transition is mid-flight are safe: the API
 *     skips the running transition and captures fresh state.
 */

import { useCallback, useMemo } from 'react';
import type { MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import { prefersReducedMotion } from '@/lib/motion';
import { recordViewTransitionFreeze } from '@/lib/vitals';

type AppRouter = ReturnType<typeof useRouter>;

/** Whether a same-document view transition can actually run right now. */
export function canViewTransition(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function' &&
    !prefersReducedMotion()
  );
}

/** ~2 frames — long enough for React to commit a prefetched route before
 *  the browser captures the "new" snapshot; bounded by a timeout so the
 *  update callback always settles even if frame callbacks are paused. */
function afterTwoFrames(): Promise<void> {
  return Promise.race([
    new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 150)),
  ]);
}

/**
 * Run `update` inside a subtle crossfade view transition. Any failure or
 * unsupported environment falls back to running `update` synchronously —
 * a transition must never be the reason a navigation doesn't happen.
 */
export function runViewTransition(update: () => void): void {
  if (!canViewTransition()) {
    update();
    return;
  }
  try {
    const vt = document.startViewTransition(async () => {
      update();
      await afterTwoFrames();
    });
    // Freeze telemetry (F1): between `updateCallbackDone` and `ready` the
    // page cannot paint and the whole gap is charged to the interaction's
    // INP — the seam's own cost, measured per opted-in navigation. A
    // skipped or interrupted transition rejects one of the promises; the
    // catch keeps instrumentation from ever touching the nav itself.
    vt.updateCallbackDone
      .then(() => {
        const callbackDoneAt = performance.now();
        return vt.ready.then(() =>
          recordViewTransitionFreeze(performance.now() - callbackDoneAt),
        );
      })
      .catch(() => {});
  } catch {
    update();
  }
}

/**
 * Drop-in `useRouter` whose push/replace/back/forward ride the seam.
 * Call sites opt in by swapping the hook — prefetch/refresh pass through
 * untouched since they produce no paint.
 */
export function useTransitionRouter(): AppRouter {
  const router = useRouter();
  return useMemo<AppRouter>(
    () => ({
      ...router,
      push: (href, options) => runViewTransition(() => router.push(href, options)),
      replace: (href, options) =>
        runViewTransition(() => router.replace(href, options)),
      back: () => runViewTransition(() => router.back()),
      forward: () => runViewTransition(() => router.forward()),
    }),
    [router],
  );
}

/**
 * Click handler factory for `<Link>`: returns a stable
 * `(event, href) => void` that intercepts only an unmodified
 * primary-button click while transitions are live. Modifier clicks
 * (new tab/window), already-prevented events and no-API/reduced-motion
 * environments fall through to Link's own navigation, so accessibility
 * and browser semantics are never narrowed.
 */
export function useTransitionLink() {
  const router = useRouter();
  return useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey ||
        !canViewTransition()
      ) {
        return;
      }
      event.preventDefault();
      runViewTransition(() => router.push(href));
    },
    [router],
  );
}
