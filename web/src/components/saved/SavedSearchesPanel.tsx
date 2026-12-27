'use client';

import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { StateGate } from '@/components/flagship/StateGate';
import { Switch } from '@/components/settings/Switch';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { ListEnd } from '@/components/ui/ListEnd';
import { Notice } from '@/components/ui/Notice';
import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import { fetchNotificationEvents, markNotificationRead } from '@/lib/api/services/notifications';
import { useOnlineStatus } from '@/lib/offline';
import { useSession } from '@/lib/session/SessionProvider';
import { describeFilters, hydrateSavedSearches, searchHref, useSavedSearches, type SavedSearch } from '@/lib/store/savedSearches';
import { timeAgo } from '@/lib/utils/format';

function SearchRowsSkeleton() {
  return (
    <div className="px-4 sm:px-6" role="status" aria-label="Loading saved searches" aria-busy>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3 border-b border-border-subtle py-[var(--density-row-py)]">
          <Skeleton className="h-4 w-4 shrink-0" />
          <div className="flex-1 space-y-2"><Skeleton className="h-5 w-40" /><Skeleton className="h-3 w-56 max-w-full" /></div>
          <Skeleton className="h-7 w-12 shrink-0" /><Skeleton className="h-4 w-4 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function SavedSearchesPanel() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const { isOffline } = useOnlineStatus();
  const searches = useSavedSearches((s) => s.searches);
  const readStatus = useSavedSearches((s) => s.readStatus);
  const syncError = useSavedSearches((s) => s.syncError);
  const stale = useSavedSearches((s) => s.stale);
  const pendingIds = useSavedSearches((s) => s.pendingIds);
  const toggleAlert = useSavedSearches((s) => s.toggleAlert);
  const togglePin = useSavedSearches((s) => s.togglePin);
  const removeSearch = useSavedSearches((s) => s.removeSearch);
  const live = DATA_MODE === 'live' && !isGuest;
  const waiting = live && (readStatus === 'idle' || readStatus === 'loading');
  const unavailable = live && (readStatus === 'error' || stale);
  const retry = () => { if (user?.id) void hydrateSavedSearches(user.id); };

  // Unread server events are the evidence for each match badge.
  const matchCounts = useQuery({
    queryKey: ['saved-search-match-counts', user?.id],
    enabled: live,
    staleTime: 60_000,
    queryFn: async () => {
      const page = await fetchNotificationEvents({ eventTypes: ['saved_search_match'], unread: true, limit: 100 });
      const bySearch = new Map<string, string[]>();
      for (const event of page.entries) {
        if (!event.savedSearchId) continue;
        const ids = bySearch.get(event.savedSearchId) ?? [];
        ids.push(event.id);
        bySearch.set(event.savedSearchId, ids);
      }
      return bySearch;
    },
  });
  const runSearch = (search: SavedSearch) => {
    const unreadIds = matchCounts.data?.get(search.id);
    if (unreadIds?.length) {
      void Promise.allSettled(unreadIds.map((id) => markNotificationRead(id))).then(() => matchCounts.refetch());
    }
    router.push(searchHref(search));
  };

  if (isGuest && DATA_MODE === 'live') {
    return <EmptyState icon="lock" title="Sign in to see your saved searches" actionLabel="Sign in" onAction={() => router.push('/auth')} compact />;
  }
  if (isOffline && searches.length === 0 && (waiting || unavailable)) {
    return <EmptyState icon="warning" title="You're offline" subtitle="Reconnect to load your saved searches." compact />;
  }

  return (
    <StateGate
      domain="search"
      isLoading={waiting && searches.length === 0}
      isError={unavailable && !waiting && searches.length === 0}
      skeleton={<SearchRowsSkeleton />}
      onRetry={retry}
      copy={{ error: 'Couldn’t load saved searches', errorRecovery: 'Try again to see your searches.', offline: 'Reconnect to load your saved searches.' }}
      compact
    >
      {(syncError || unavailable || isOffline) && searches.length > 0 ? (
        <Notice tone="warning" edge="band" icon={isOffline ? 'warning' : 'refresh'} role="status" className="mb-2"
          action={!isOffline && !waiting && user?.id ? <button type="button" onClick={retry} disabled={pendingIds.size > 0} className="pressable min-h-11 text-caption font-semibold disabled:opacity-50">Refresh</button> : undefined}>
          {isOffline ? 'You’re offline. Your saved searches may be out of date.' : readStatus === 'error' ? 'Couldn’t refresh your searches. Your available searches are shown below.' : syncError ? 'Couldn’t confirm your changes. Refresh to check your saved searches.' : 'Your searches may be out of date. Refresh to check them.'}
        </Notice>
      ) : syncError && searches.length === 0 ? (
        <Notice tone="warning" edge="band" icon="refresh" role="status" className="mb-2"
          action={user?.id ? <button type="button" onClick={retry} disabled={waiting || isOffline || pendingIds.size > 0} className="pressable min-h-11 text-caption font-semibold disabled:opacity-50">Refresh</button> : undefined}>
          Couldn’t confirm your changes. Refresh to check your saved searches.
        </Notice>
      ) : null}
      {waiting && searches.length > 0 ? <p role="status" className="px-4 pb-2 text-caption text-text-muted sm:px-6">Refreshing searches…</p> : null}
      {searches.length === 0 ? (
        <EmptyState icon="search" title="No saved searches" subtitle="Save a search from the results page to find it here later." actionLabel="Search" onAction={() => router.push('/search')} compact />
      ) : (
        <>
          <ul className="px-4 sm:px-6">
            {searches.map((search) => {
              const busy = pendingIds.has(search.id);
              const controlsDisabled = busy || waiting || unavailable || isOffline;
              const isVisual = search.kind === 'visual';
              // One badge grammar per row, each from a real server signal:
              // unread alert events when alerts are on (consumed on run);
              // for alerts-off rows — which never generate events — the
              // server's persisted match counter (newItemCount: listings
              // matching the search since it was last touched) is the only
              // truthful "new" evidence, so the badge falls through to it.
              const newMatches = search.alertsOn
                ? matchCounts.data?.get(search.id)?.length ?? 0
                : search.newItemCount ?? 0;
              const meta = [describeFilters(search.filters), search.lastNotifiedAt ? `Last match ${timeAgo(search.lastNotifiedAt)}` : null].filter(Boolean).join(' · ');
              return (
                <li key={search.id} className="border-b border-border-subtle last:border-0">
                  <div className="flex items-center gap-3 py-[var(--density-row-py)]">
                    <button type="button" onClick={() => runSearch(search)} className="pressable flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left" aria-label={`Run search${search.query ? ` “${search.query}”` : ''}`}>
                      <Icon name={isVisual ? 'camera' : 'search'} size={18} className="shrink-0 text-text-muted" />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="clamp-1 text-item-title text-text-primary">{search.query || 'All items'}</span>
                          {newMatches > 0 ? <span className="shrink-0 rounded-full bg-brand px-1.5 py-px text-meta font-semibold text-text-inverse" aria-label={`${newMatches} new match${newMatches === 1 ? '' : 'es'}`}>{newMatches} new</span> : null}
                        </span>
                        {meta ? <span className="clamp-1 block text-caption text-text-muted">{meta}</span> : null}
                      </span>
                      <Icon name="forward" size={14} className="shrink-0 text-text-muted" />
                    </button>
                    {busy ? <span className="text-caption text-text-muted" role="status">Updating…</span> : null}
                    {/* Pin — the eBay PinSearchMutation grammar (round 5): one
                        pin action per row, filled glyph = pinned, S1 feedback
                        (state only, no ceremony). The store re-orders pinned
                        first on the optimistic flip; the server's stamp wins
                        on confirm. */}
                    <button
                      type="button"
                      disabled={controlsDisabled}
                      onClick={() => togglePin(search.id)}
                      aria-pressed={search.pinnedAt != null}
                      aria-label={`${search.pinnedAt != null ? 'Unpin' : 'Pin'} saved search${search.query ? ` “${search.query}”` : ''}`}
                      className={`pressable -my-1 flex h-11 w-11 shrink-0 items-center justify-center transition-colors disabled:opacity-50 ${search.pinnedAt != null ? 'text-brand' : 'text-text-muted hover:text-text-primary'}`}
                    >
                      <Icon name="pin" size={18} filled={search.pinnedAt != null} />
                    </button>
                    <Switch checked={search.alertsOn} disabled={controlsDisabled} onChange={() => toggleAlert(search.id)} aria-label={`Alerts for${search.query ? ` “${search.query}”` : ' this search'}${isVisual ? ' — matches new listings against the detected details' : ''}`} />
                    <button type="button" disabled={controlsDisabled} onClick={() => removeSearch(search.id)} aria-label={`Delete saved search${search.query ? ` “${search.query}”` : ''}`} className="pressable -my-1 flex h-11 w-11 shrink-0 items-center justify-center text-text-muted transition-colors hover:text-danger-text disabled:opacity-50">
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {!waiting && !unavailable && !isOffline ? <ListEnd /> : null}
        </>
      )}
    </StateGate>
  );
}
