import React from 'react';
import { HomeStoryRail } from './HomeStoryRail';
import { RecentlyViewedRail } from './RecentlyViewedRail';
import type { PosterStory } from '../../services/postersApi';
import type { RecentListingEntry } from '../../hooks/useRecentlyViewed';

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
}

/**
 * A stable "nothing to draw" list, so a caller that has nothing for this account
 * passes the same value every render instead of a new array — that is what keeps
 * the memo below from re-drawing the rails on every screen render. Treat it as
 * read-only.
 */
export const NO_RECENT_ENTRIES: RecentListingEntry[] = [];

function HomeSupportingRailsImpl({ stories, storiesLoading, recentEntries, onClearRecentEntries }: HomeSupportingRailsProps) {
  const hasStories = !storiesLoading && stories.length > 0;
  const hasHistory = recentEntries.length > 0;
  if (!hasStories && !hasHistory) return null;

  return (
    <>
      {hasStories ? <HomeStoryRail postersLoading={false} posters={stories} /> : null}
      {hasHistory ? <RecentlyViewedRail entries={recentEntries} onClear={onClearRecentEntries} /> : null}
    </>
  );
}

export const HomeSupportingRails = React.memo(HomeSupportingRailsImpl);
