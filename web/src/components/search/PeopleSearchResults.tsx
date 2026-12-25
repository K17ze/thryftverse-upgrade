'use client';

/**
 * PeopleSearchResults — the search "People" scope (Pinterest's typed-result
 * grammar: a query resolves into Items / People, each a real result set).
 *
 * The People set is GET /users/search — the same endpoint the mobile
 * discovery People rail reads (tiered matching: exact > prefix > contains,
 * blocked/erased/invisible users excluded, auth required, 20-row window).
 * The web search surface never read it before; a buyer looking for a SELLER
 * had no way to find one from search.
 *
 * Honesty rules:
 *  - the endpoint caps at 20 rows and the service does not page it — the
 *    list states that cap instead of pretending to be exhaustive;
 *  - a guest sees the real gate (sign in), never a fabricated empty set —
 *    the request is never fired for an unauthenticated viewer;
 *  - loading/error/empty are each designed states; a failed read offers a
 *    retry, not a silent collapse.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { usePathname, useSearchParams } from 'next/navigation';
import { Avatar } from '@/components/ui/Avatar';
import { DATA_MODE } from '@/lib/api/client';
import { searchUsers } from '@/lib/api/services/users';
import { useSession } from '@/lib/session/SessionProvider';
import { withReturnTo } from '@/components/auth/returnTo';

interface PeopleSearchResultsProps {
  /** The live query (trim ≥ 2 to fire, matching the endpoint's contract). */
  query: string;
}

export function PeopleSearchResults({ query }: PeopleSearchResultsProps) {
  const { user, isGuest } = useSession();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const trimmed = query.trim();
  const canSearch = DATA_MODE === 'live' && trimmed.length >= 2 && !isGuest && user != null;

  const {
    data: people,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['search-people', trimmed],
    queryFn: ({ signal }) => searchUsers(trimmed, signal),
    enabled: canSearch,
    staleTime: 60_000,
    retry: 1,
    placeholderData: (previous) => previous,
  });

  // ── Guest gate — the real auth wall, with a real way through it ──
  if (DATA_MODE === 'live' && (isGuest || user == null) && trimmed.length >= 2) {
    // Resume the exact search after sign-in — the auth stack's ?next=
    // contract (returnTo.ts), absolute path only.
    const qs = searchParams.toString();
    const returnTo = qs ? `${pathname}?${qs}` : pathname;
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-body font-medium text-text-primary">Sign in to search people</p>
        <p className="max-w-sm text-body text-text-secondary">
          People search covers sellers and creators in your network. Sign in to find them.
        </p>
        <Link
          href={withReturnTo('/auth/login', returnTo)}
          className="pressable inline-flex h-11 items-center rounded-lg bg-brand px-5 text-body font-semibold text-text-inverse hover:bg-brand-pressed"
        >
          Sign in
        </Link>
      </div>
    );
  }

  // ── Query too short — the same floor the endpoint enforces ──
  if (trimmed.length < 2) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-body text-text-secondary">
          Type at least two characters to search people.
        </p>
      </div>
    );
  }

  if (isLoading || isFetching) {
    return (
      <div role="status" aria-label="Loading people" className="flex flex-col">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
            <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-surface-alt" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="h-3.5 w-40 animate-pulse rounded bg-surface-alt" />
              <div className="h-3 w-24 animate-pulse rounded bg-surface-alt" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-body font-medium text-text-primary">Couldn&apos;t load people</p>
        <p className="text-body text-text-secondary">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="pressable inline-flex h-9 items-center rounded-md px-3.5 text-caption font-medium text-text-primary hover:bg-brand-subtle"
        >
          Try again
        </button>
      </div>
    );
  }

  const rows = people ?? [];
  if (rows.length === 0) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-body font-medium text-text-primary">No people match &ldquo;{trimmed}&rdquo;</p>
        <p className="mt-1 text-body text-text-secondary">
          Try a different name, or search items instead.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Flat hairline rows — the ClosetsToFollow grammar: avatar, @handle,
          display name. The identity half is the link to the real profile. */}
      <ul aria-label={`People matching ${trimmed}`} className="flex flex-col">
        {rows.map((person) => (
          <li key={person.id}>
            <Link
              href={`/u/${encodeURIComponent(person.username)}`}
              className="pressable flex items-center gap-3 border-b border-border-subtle px-4 py-3"
            >
              <Avatar src={person.avatar} name={person.username} size={40} decorative />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body font-medium text-text-primary">
                  @{person.username}
                </span>
                {person.displayName ? (
                  <span className="truncate text-meta text-text-secondary">
                    {person.displayName}
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {/* The endpoint's real ceiling — stated, never implied exhaustive. */}
      <p className="px-4 py-3 text-meta text-text-muted">
        Showing up to {rows.length} {rows.length === 1 ? 'person' : 'people'} — the closest
        matches for &ldquo;{trimmed}&rdquo;.
      </p>
    </div>
  );
}
