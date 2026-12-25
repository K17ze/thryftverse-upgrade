'use client';

/**
 * /inbox/saved — the saved-messages collection.
 *
 * The save toggle lives on every message bubble; this page is where saved
 * ones are found: the viewer's own saved messages across every conversation,
 * newest save first, keyset-paginated (GET /chat/messages/saved). Tapping a
 * row opens its conversation — the collection is a pointer back to the
 * thread, not a second copy of the message surface.
 *
 * Truthful UI (AGENTS.md §11): delete-for-everyone tombstones leave the
 * collection server-side, so a row here is always a message that still
 * exists. No counts, no "N saved" badges — the list IS the state.
 */

import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { fetchWebSavedMessages } from '@/lib/api/services/chat';
import { DATA_MODE } from '@/lib/api/client';
import { useSession } from '@/lib/session/SessionProvider';
import { timeAgo } from '@/lib/utils/format';

export default function SavedMessagesPage() {
  const { user } = useSession();
  const signedIn = DATA_MODE === 'live' && !!user?.id;

  const query = useInfiniteQuery({
    queryKey: ['chat-saved-messages', user?.id ?? 'guest'],
    enabled: signedIn,
    initialPageParam: undefined as { before: string; beforeId: string } | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchWebSavedMessages({
        limit: 50,
        ...(pageParam ?? {}),
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const rows = query.data?.pages.flatMap((page) => page.messages) ?? [];

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-screen-title text-text-primary">Saved messages</h1>
        <Link
          href="/inbox"
          className="pressable text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          Back to inbox
        </Link>
      </div>
      <p className="mt-1 text-body text-text-secondary">
        Messages you saved from any conversation — newest save first.
      </p>

      {!signedIn ? (
        <p className="mt-8 text-body text-text-secondary">
          <Link href="/auth/login" className="font-semibold text-text-primary underline-offset-2 hover:underline">
            Sign in
          </Link>{' '}
          to see the messages you saved.
        </p>
      ) : query.isPending ? (
        <div className="mt-8 flex flex-col gap-4" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-md bg-surface-alt" />
          ))}
        </div>
      ) : query.isError ? (
        <div className="mt-8 flex flex-col items-start gap-3">
          <p role="alert" className="text-body text-text-secondary">
            Couldn&apos;t load your saved messages.
          </p>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="pressable rounded-md border border-border px-4 py-2 text-body font-semibold text-text-primary hover:bg-surface-alt"
          >
            Retry
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-8 flex flex-col gap-1">
          <p className="text-body font-semibold text-text-primary">No saved messages yet</p>
          <p className="text-body text-text-muted">
            Save a message from any conversation and it stays here.
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 flex flex-col" aria-label="Saved messages">
            {rows.map((row) => {
              const contextLabel =
                row.conversationTitle?.trim() ||
                row.senderUsername?.trim() ||
                row.senderDisplayName?.trim() ||
                'Conversation';
              const senderLabel =
                row.senderDisplayName?.trim() || row.senderUsername?.trim() || null;
              return (
                <li key={row.id}>
                  <Link
                    href={`/inbox/${row.conversationId}`}
                    className="pressable flex flex-col gap-0.5 border-b border-border-subtle py-4 hover:bg-surface-alt"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-body font-semibold text-text-primary">
                        {contextLabel}
                      </span>
                      <span className="shrink-0 text-meta text-text-muted">
                        Saved {timeAgo(row.savedAt) || 'earlier'}
                      </span>
                    </span>
                    {senderLabel ? (
                      <span className="truncate text-meta text-text-secondary">{senderLabel}</span>
                    ) : null}
                    <span className="line-clamp-2 text-body text-text-secondary">{row.body}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {query.hasNextPage ? (
            <button
              type="button"
              onClick={() => void query.fetchNextPage()}
              disabled={query.isFetchingNextPage}
              className="pressable mt-6 w-full rounded-md border border-border px-4 py-2.5 text-body font-semibold text-text-primary hover:bg-surface-alt disabled:opacity-50"
            >
              {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
          ) : null}
        </>
      )}
    </main>
  );
}