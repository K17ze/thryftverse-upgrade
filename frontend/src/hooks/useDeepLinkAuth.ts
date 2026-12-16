import { useEffect, useRef } from 'react';
import * as Linking from 'expo-linking';
import { useStore } from '../store/useStore';
import { trackRaw } from '../analytics/track';
import { isAppDeepLink, isAuthRequiredDeepLinkPath } from '../navigation/deepLinkGate';

/**
 * The stored deep-link destination, kept in a module-level ref so it
 * survives re-renders and is accessible from the post-login replay effect.
 */
interface PendingDeepLink {
  url: string;
  path: string;
}

let pendingDeepLink: PendingDeepLink | null = null;

/**
 * Get the current pending deep-link destination (if any).
 *
 * Exposed so the login flow can check whether a redirect is queued after
 * authentication succeeds.
 */
export function getPendingDeepLink(): PendingDeepLink | null {
  return pendingDeepLink;
}

/**
 * Clear the pending deep-link destination. Called after the destination
 * has been replayed or when the user manually navigates elsewhere.
 */
export function clearPendingDeepLink(): void {
  pendingDeepLink = null;
}

/**
 * Authentication-aware deep-link queue.
 *
 * Mount this once at the app root (inside the NavigationContainer tree).
 * It listens for incoming deep links and, when the user is not
 * authenticated and the target route requires auth, stores the intended
 * destination URL + path for a post-login replay.
 *
 * The BLOCKING half of that contract lives in `linking.ts` (see
 * `deepLinkGate.ts`): a guest deep link to an auth-required path resolves
 * to AuthLanding instead of the linked screen's internals, so this hook
 * only owns the queue. Source-verified (@react-navigation/native v7,
 * useLinking.native): a resolved deep-link state becomes the container's
 * initial state and REPLACES the navigator's initialRouteName — which is
 * exactly why the redirect has to happen in `getStateFromPath` rather
 * than here; this hook runs above the container and cannot intercept a
 * resolution the container has already made.
 *
 *   1. Capture: store the intended destination (cold start or warm link).
 *   2. The linking config resolves the URL — for a guest on an auth-
 *      required path that resolution IS AuthLanding, so the user sees the
 *      sign-in surface, never the linked screen's internals.
 *   3. After the user logs in, the replay effect re-injects the stored
 *      URL through the same linking pipeline and clears the entry.
 *
 * For public routes (product detail, user profile, explore, live), the
 * hook does nothing — React Navigation resolves the link directly. Under
 * the browse-first front door (AppNavigator, 2026-12-16) an unauthenticated
 * cold start lands on the guest MainTabs.
 *
 * A cold link arriving while the ENTRY-gate chain (age → onboarding →
 * biometric) is unresolved is held before it ever reaches this hook
 * (linking.ts's `filter` + `deepLinkGate`); the held link replays when the
 * gate chain clears, and re-enters this queue from there if it is
 * auth-required and the user is still a guest.
 *
 * Group-invite URLs are excluded here because they are already handled
 * manually in `App.tsx` (join + navigate to Chat). The `linking.ts`
 * `filter` function also excludes them from React Navigation's parser.
 */
export function useDeepLinkAuth(): void {
  const isAuthenticated = useStore((state) => state.isAuthenticated);
  // Track whether we've already captured the initial URL so we don't
  // double-process it via the `url` event listener.
  const initialUrlProcessedRef = useRef(false);

  // ── Capture: intercept incoming deep links when unauthenticated ──────
  useEffect(() => {
    const captureIfAuthRequired = (url: string | null) => {
      if (!url || !isAppDeepLink(url)) return;
      // Group invites are handled separately in App.tsx.
      if (/group-invite/i.test(url)) return;

      // If already authenticated, nothing to do — React Navigation
      // resolves the link directly.
      if (useStore.getState().isAuthenticated) return;

      const parsed = Linking.parse(url);
      const path = parsed.path ?? '';

      if (!isAuthRequiredDeepLinkPath(path)) return;

      // Store the intended destination for post-login replay.
      pendingDeepLink = { url, path };

      if (!__DEV__) {
        trackRaw('deep_link_auth_redirect', {
          path,
          reason: 'unauthenticated',
        });
      }
    };

    // Process the initial URL (cold start) once.
    if (!initialUrlProcessedRef.current) {
      initialUrlProcessedRef.current = true;
      void Linking.getInitialURL().then((initialUrl) => {
        captureIfAuthRequired(initialUrl);
      });
    }

    const subscription = Linking.addEventListener('url', ({ url }) => {
      captureIfAuthRequired(url);
    });

    return () => {
      subscription.remove();
    };
  }, []);

  // ── Replay: navigate to the stored destination after login ───────────
  useEffect(() => {
    if (!isAuthenticated) return;
    if (!pendingDeepLink) return;

    const destination = pendingDeepLink;
    pendingDeepLink = null;

    // Defer to the next tick so the navigator has time to switch from
    // AuthLanding to MainTabs before we push the deep-linked screen.
    const timer = setTimeout(() => {
      // Use the openURL approach so React Navigation's linking config
      // parses the stored URL and navigates to the correct screen with
      // the correct params. This reuses the same parsing + legacy-rewrite
      // pipeline as the initial deep link.
      void Linking.openURL(destination.url).catch(() => {
        // If openURL fails (e.g. the URL format isn't recognised by the
        // OS as an app-internal link), the pending destination is lost.
        // This is acceptable — the user is already authenticated and on
        // the main app surface.
      });
    }, 100);

    return () => clearTimeout(timer);
  }, [isAuthenticated]);
}
