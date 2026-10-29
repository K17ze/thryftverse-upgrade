import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { fetchPosterStories, type PosterStory } from '../services/postersApi';

/**
 * Shared data source for the poster-story rail rendered by Home and Inbox
 * (HomeStoryRail). Fetches active stories on screen focus — which covers
 * the initial mount — so newly published stories and seen-state changes
 * picked up in PosterViewer are reflected when the user returns.
 *
 * Failures are silent: stories are an enrichment rail, so a failed fetch
 * simply renders no rail rather than an error surface.
 */
export function usePosterStories() {
  const [posters, setPosters] = useState<PosterStory[]>([]);
  const [postersLoading, setPostersLoading] = useState(false);
  const mountedRef = useRef(true);
  // Mirrors whether we have ever held real story data. Reading `posters`
  // inside `refresh` would capture a stale value — the callback is memoized
  // once and refires on every focus.
  const hasDataRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    // Loading state is cold-start-only. On refocus refreshes the rail keeps
    // its previous stories mounted — flipping postersLoading here would
    // swap in the skeleton, unmount the rail, and shift layout on every
    // focus. The new items land via setPosters when the fetch resolves.
    if (!hasDataRef.current) setPostersLoading(true);
    fetchPosterStories({ active: true, limit: 20 })
      .then((res) => {
        if (mountedRef.current) {
          hasDataRef.current = res.items.length > 0;
          setPosters(res.items);
        }
      })
      .catch(() => { /* optional enrichment — the rail hides on failure */ })
      .finally(() => {
        if (mountedRef.current) setPostersLoading(false);
      });
  }, []);

  // Refetch on every focus — covers the initial mount and returns from
  // PosterViewer/creator flows where stories are published or marked seen.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return { posters, postersLoading, refresh };
}
