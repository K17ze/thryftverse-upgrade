'use client';

import { DATA_MODE } from '@/lib/api/client';
import { useRouter } from 'next/navigation';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useToast } from '@/components/ui/Toast';
import type { ListingFilters } from '@/components/filters/filterTypes';
import { savedSearchKey, useSavedSearches } from '@/lib/store/savedSearches';

/** Save-search affordance shared by /search, /browse and /category/[slug]
 *  (native BrowseScreen parity — the category scope is saveable too).
 *
 *  `query` is the text leg — '' on category-scoped surfaces, where the
 *  category slug rides `filters.categories` so the saved row replays to
 *  /search?category=… with the exact same scope (a text match on the
 *  display name would silently return a different result set). */
export function useSaveSearch(query: string) {
  const router = useRouter();
  const toast = useToast();
  const { requireAuth } = useSignupWall();
  const saveSearch = useSavedSearches((s) => s.saveSearch);
  const searches = useSavedSearches((s) => s.searches);
  const viewSavedSearches = {
    label: 'View searches',
    onPress: () => router.push('/saved?section=searches'),
  };

  // Same normalized key the save path dedupes on — the toolbar chip and
  // the "Already saved" guard can never disagree.
  const isSaved = (filters: ListingFilters) =>
    searches.some(
      (s) => savedSearchKey(s.query, s.filters) === savedSearchKey(query, filters),
    );

  const save = (filters: ListingFilters) => {
    if (!requireAuth('save_item')) return;
    const duplicate = useSavedSearches
      .getState()
      .searches.find(
        (s) =>
          savedSearchKey(s.query, s.filters) === savedSearchKey(query, filters),
      );
    if (duplicate) {
      toast.show('Search already saved', 'info', viewSavedSearches);
      return;
    }
    if (DATA_MODE === 'live') toast.show('Saving search…', 'info');
    saveSearch(query, filters, {
      onSaved: (saved) =>
        toast.show(
          DATA_MODE !== 'live'
            ? 'Search saved on this device'
            : saved.alertsOn
              ? 'Search saved — alerts on'
              : 'Search saved',
          'success',
          viewSavedSearches,
        ),
      // The store rolls the optimistic row back — without this the
      // 'Saving…' toast would be the last word the user hears.
      onError: () =>
        toast.show("Couldn't save the search — try again", 'error'),
    });
  };

  return { save, isSaved };
}
