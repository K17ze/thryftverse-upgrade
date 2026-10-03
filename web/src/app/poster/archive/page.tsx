'use client';

/**
 * Poster archive — the member's own story history, ported from
 * PosterArchiveScreen: a 9:16 media grid of active + archived stories with
 * status / view / frame pills, segmented filters with honest counts, a
 * caption search, per-story delete (confirmed), and the Highlights lane —
 * seeded + member-created sets that open the highlight viewer. Stories
 * are the member's own, so every card opens the same viewer chrome used
 * for feed posters.
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { BackBar } from '@/components/profile/BackBar';
import { SegmentedControl } from '@/components/feed/SegmentedControl';
import {
  ArchiveHighlightCard,
  ArchiveStoryCard,
} from '@/components/poster/ArchiveCards';
import { CreateHighlightSheet } from '@/components/poster/CreateHighlightSheet';
import { ConfirmSheet, type ConfirmSheetState } from '@/components/orders/ConfirmSheet';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { usePosterArchive } from '@/lib/store/posterArchive';
import {
  POSTER_ARCHIVE,
  POSTER_HIGHLIGHTS,
  type PosterArchiveStory,
  type PosterHighlight,
} from '@/lib/data/fixtures-posters';

type Filter = 'all' | 'active' | 'archived' | 'highlights';

const tick = (ms = 280) => new Promise((r) => setTimeout(r, ms));

export default function PosterArchivePage() {
  const router = useRouter();
  const { show } = useToast();
  const { user, isGuest, sessionLoading } = useSession();
  const hydrated = useHydrated();
  const queryClient = useQueryClient();
  const isLive = DATA_MODE === 'live';

  const removedStoryIds = usePosterArchive((s) => s.removedStoryIds);
  const archivedStoryIds = usePosterArchive((s) => s.archivedStoryIds);
  const createdHighlights = usePosterArchive((s) => s.highlights);
  const removeStory = usePosterArchive((s) => s.removeStory);

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSheetState | null>(null);

  // Live mode reads the owner archive + the member's real highlights off
  // the wire; fixture mode keeps the bundled set with session-store
  // mutations overlaid (the query is a no-op there, kept for the loading
  // affordance parity with live).
  const { data: liveData, isLoading, isError, refetch } = useQuery({
    queryKey: ['poster-archive', DATA_MODE, user?.id ?? 'guest'],
    enabled: !isLive || !!user,
    queryFn: async (): Promise<{
      stories: PosterArchiveStory[];
      highlights: PosterHighlight[];
    } | null> => {
      if (!isLive) {
        await tick();
        return null;
      }
      const [archive, ownerHighlights] = await Promise.all([
        socialService.fetchPosterStoryArchive({ includeActive: true }),
        // Highlights are a secondary lane — a failure there must not sink
        // the story grid, so it degrades to an empty set.
        socialService
          .fetchPosterHighlights(user!.id)
          .catch(() => [] as socialService.ApiPosterHighlight[]),
      ]);
      return {
        stories: archive.map(socialService.mapPosterStoryToArchive),
        highlights: ownerHighlights,
      };
    },
  });

  // Effective stories — live reads the wire projection; fixture applies
  // persisted mutations post-hydration (same gate as the board overlays).
  const stories = useMemo<PosterArchiveStory[]>(() => {
    if (isLive) return liveData?.stories ?? [];
    const removed = hydrated ? new Set(removedStoryIds) : new Set<string>();
    const archived = hydrated ? new Set(archivedStoryIds) : new Set<string>();
    return POSTER_ARCHIVE.filter((s) => !removed.has(s.id)).map((s) =>
      archived.has(s.id) ? { ...s, status: 'archived' as const } : s,
    );
  }, [isLive, liveData, hydrated, removedStoryIds, archivedStoryIds]);

  const highlights = useMemo<PosterHighlight[]>(() => {
    if (isLive) return liveData?.highlights ?? [];
    return hydrated
      ? [...createdHighlights, ...POSTER_HIGHLIGHTS]
      : POSTER_HIGHLIGHTS;
  }, [isLive, liveData, hydrated, createdHighlights]);

  const activeCount = stories.filter((s) => s.status === 'active').length;
  const archivedCount = stories.length - activeCount;

  const filtered = useMemo(() => {
    let list = stories;
    if (filter === 'active') list = list.filter((s) => s.status === 'active');
    if (filter === 'archived') list = list.filter((s) => s.status !== 'active');
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      s.frames.some((f) => f.caption?.toLowerCase().includes(q)),
    );
  }, [stories, filter, query]);

  const askDelete = (story: PosterArchiveStory) =>
    setConfirm({
      title: 'Delete story?',
      message: 'This will permanently remove this poster story from your archive.',
      confirmLabel: 'Delete',
      variant: 'destructive',
      onConfirm: () => {
        if (isLive) {
          void (async () => {
            try {
              await socialService.deletePosterStory(story.id);
              setConfirm(null);
              show('Story deleted', 'info');
              void queryClient.invalidateQueries({ queryKey: ['poster-stories'] });
              void queryClient.removeQueries({ queryKey: ['poster', story.id] });
              void refetch();
            } catch {
              show('Could not delete the story', 'error');
            }
          })();
          return;
        }
        removeStory(story.id);
        setConfirm(null);
        show('Story deleted', 'info');
      },
    });

  // Live mode: hold the skeleton while the stored session resolves — the
  // archive is owner-scoped, so isGuest before hydration is undecided, not
  // truth. The BackBar sits outside the gate — it renders in every state.
  if (isLoading || isError || (isLive && sessionLoading)) {
    return (
      <div className="mx-auto max-w-[1200px] pb-16">
        <BackBar />
        <StateGate
          domain="profile"
          isLoading={isLoading || (isLive && sessionLoading)}
          isError={isError}
          skeleton={
            <div aria-busy aria-label="Loading archive">
              <div className="flex items-center justify-between px-4 pt-2 sm:px-6">
                <Skeleton className="h-8 w-44" />
                <Skeleton className="h-9 w-32" />
              </div>
              <div className="mt-5 px-4 sm:px-6">
                <Skeleton className="h-9 w-72 rounded-full" />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div key={i}>
                    <Skeleton className="aspect-[9/16] w-full rounded-lg" />
                    <Skeleton className="mt-2 h-3.5 w-16" />
                  </div>
                ))}
              </div>
            </div>
          }
          onRetry={() => void refetch()}
          copy={{
            error: 'Could not load archive',
            errorRecovery: 'Check your connection and try again.',
          }}
        >
          {null}
        </StateGate>
      </div>
    );
  }

  if (isGuest) {
    return (
      <div className="mx-auto max-w-[1200px]">
        <BackBar />
        <EmptyState
          icon="images"
          title="Your poster archive lives here"
          subtitle="Sign in to see the stories you've published and saved highlights."
          actionLabel="Sign in"
          onAction={() => router.push('/auth')}
        />
      </div>
    );
  }

  const emptyTitle =
    query.trim().length > 0
      ? `No stories match '${query.trim()}'`
      : filter === 'active'
        ? 'No active stories'
        : filter === 'archived'
          ? 'No archived stories'
          : filter === 'highlights'
            ? 'No highlights yet'
            : 'No stories yet';
  const emptySubtitle =
    query.trim().length > 0
      ? 'Try a different search.'
      : filter === 'highlights'
        ? 'Save frames from your stories into a highlight that stays on your profile.'
        : 'Poster stories you publish appear here for 24h, then move to the archive.';

  return (
    <div className="mx-auto max-w-[1200px] pb-16">
      <BackBar
        actions={
          <Button
            variant="outline"
            size="sm"
            icon="plus"
            onClick={() => setCreateOpen(true)}
          >
            New highlight
          </Button>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-2 sm:px-6">
        <h1 className="text-screen-title text-text-primary">
          Poster archive
        </h1>
        <p className="text-meta text-text-muted">
          Signed in as @{user?.username ?? 'you'} · your stories only
        </p>
      </div>

      <div className="mt-4 px-4 sm:px-6">
        <SegmentedControl<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: stories.length },
            { value: 'active', label: 'Active', count: activeCount },
            { value: 'archived', label: 'Archived', count: archivedCount },
            { value: 'highlights', label: 'Highlights', count: highlights.length },
          ]}
          className="max-w-full overflow-x-auto no-scrollbar"
        />
      </div>

      {filter !== 'highlights' ? (
        <div className="mt-3 px-4 sm:px-6">
          {/* Search stays a field, not a stretched sheet edge-to-edge. */}
          <div className="flex h-11 items-center gap-2 rounded-lg border border-border bg-input px-3 lg:max-w-md">
            <Icon name="search" size={18} className="shrink-0 text-text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stories"
              aria-label="Search stories"
              className="min-w-0 flex-1 bg-transparent text-body text-input-text outline-none placeholder:text-text-muted"
            />
            {query.length > 0 ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="pressable -mr-2 flex h-11 w-11 items-center justify-center text-text-muted"
              >
                <Icon name="closeCircle" filled size={18} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {filter === 'highlights' ? (
        highlights.length === 0 ? (
          <EmptyState
            icon="bookmark"
            title={emptyTitle}
            subtitle={emptySubtitle}
            actionLabel="New highlight"
            onAction={() => setCreateOpen(true)}
            compact
          />
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
            {highlights.map((h) => (
              <ArchiveHighlightCard key={h.id} highlight={h} />
            ))}
          </div>
        )
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={query.trim().length > 0 ? 'search' : 'images'}
          title={emptyTitle}
          subtitle={emptySubtitle}
          compact
        />
      ) : (
        <div className="mt-5 grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4 xl:grid-cols-5">
          {filtered.map((story) => (
            <ArchiveStoryCard key={story.id} story={story} onDelete={askDelete} />
          ))}
        </div>
      )}

      <CreateHighlightSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        stories={stories}
        onCreated={() => {
          setCreateOpen(false);
          setFilter('highlights');
          // Live mode just wrote POST /poster-highlights — re-read so the
          // lane renders the server row, not a local echo.
          if (isLive) void refetch();
        }}
      />

      <ConfirmSheet sheet={confirm} onDismiss={() => setConfirm(null)} />
    </div>
  );
}
