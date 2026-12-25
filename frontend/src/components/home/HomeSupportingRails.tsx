import React from 'react';
import { HomeStoryRail } from './HomeStoryRail';
import { RecentlyViewedRail } from './RecentlyViewedRail';
import { HomeEvergreenRail } from './HomeEvergreenRail';
import type { PosterStory } from '../../services/postersApi';
import type { RecentListingEntry } from '../../hooks/useRecentlyViewed';
import type { EvergreenCategory } from '../../services/evergreenApi';

/**
 * The row above the grid: poster stories, then what you looked at recently.
 *
 * The feed carries this as one marker row (`composeHomeFeed` inserts a support
 * marker when there is anything to draw, and HomeMasonryFeed renders that marker
 * with the content it was handed). The screen's part is deciding what data this
 * account may be shown — a guest has no recently-viewed history, and an entry
 * list that is still being hydrated is not yet a history. Deciding *whether and
 * how* the rails appear, and composing the rails themselves, belongs here.
 *
 * Until now the screen held that composition inline, in a `useMemo` returning a
 * fragment: the only place to read what the row does was inside a 780-line
 * orchestrator, and the two rails had no name of their own.
 *
 * `React.memo` keeps what the screen's memo used to give: when the data has not
 * changed, the row is the same element, and FlashList's re-render of the marker
 * does not re-render the rails.
 */
export interface HomeSupportingRailsProps {
  /** Poster stories as fetched. While they load, the rail draws its skeleton. */
  stories: PosterStory[];
  storiesLoading: boolean;
  /** Recently-viewed listings for this account, already filtered by the screen. */
  recentEntries: RecentListingEntry[];
  /** Clears the person's own history. The rail offers it; the work is the store's. */
  onClearRecentEntries: () => void;
  /** Whole-catalogue department aggregate (GET /feed/evergreen) for the
   *  zero-intent "Popular categories" block. Empty/absent → the rail is
   *  absent — the screen decides visibility exactly like the history. */
  evergreenCategories?: EvergreenCategory[];
}

/**
 * A stable "nothing to draw" list, so a caller that has nothing for this account
 * passes the same value every render instead of a new array — that is what keeps
 * the memo below from re-drawing the rails on every screen render. Treat it as
 * read-only.
 */
export const NO_RECENT_ENTRIES: RecentListingEntry[] = [];

/** A stable "no aggregate" list — the same memo discipline as
 *  NO_RECENT_ENTRIES: a caller with nothing passes the same value every
 *  render so the memo below never re-draws on an unrelated screen render. */
export const NO_EVERGREEN_CATEGORIES: EvergreenCategory[] = [];

function HomeSupportingRailsImpl({ stories, storiesLoading, recentEntries, onClearRecentEntries, evergreenCategories }: HomeSupportingRailsProps) {
  const hasStories = !storiesLoading && stories.length > 0;
  const hasHistory = recentEntries.length > 0;
  const hasEvergreen = (evergreenCategories?.length ?? 0) > 0;
  if (!hasStories && !hasHistory && !hasEvergreen) return null;

  return (
    <>
      {hasStories ? <HomeStoryRail postersLoading={false} posters={stories} /> : null}
      {/* The department rail leads the row — Vinted's zero-intent grammar
          puts the catalogue's shape before session memory. */}
      {hasEvergreen ? <HomeEvergreenRail categories={evergreenCategories ?? NO_EVERGREEN_CATEGORIES} /> : null}
      {hasHistory ? <RecentlyViewedRail entries={recentEntries} onClear={onClearRecentEntries} /> : null}
    </>
  );
}

export const HomeSupportingRails = React.memo(HomeSupportingRailsImpl);
