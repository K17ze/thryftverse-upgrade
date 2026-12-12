import { ApiRequestError, fetchJson } from '../lib/apiClient';
import type { AccountScope } from '../lib/accountScope';
import type {
  BlockedUserEntry,
  FollowListUser,
  MutedUserEntry,
  ProfileResponse,
  ProfileUser,
  PublicProfileAggregateResponse,
  PublicProfileAggregate,
  PublicProfileUser,
  RestrictedUserEntry,
  UpdateProfileInput,
  UserReportReason,
  UserSearchResult,
} from '../../../packages/contracts/profile';

// The profile/follow wire contract lives in packages/contracts/profile —
// re-exported here so existing imports keep working while the canonical
// types are the single source of truth (backend routes/users.ts).
export type {
  BlockedUserEntry,
  FollowListUser,
  MutedUserEntry,
  ProfileUser,
  PublicProfileUser,
  PublicProfileStats,
  PublicProfileViewer,
  PublicProfileAway,
  PublicProfileTrader,
  PublicProfileStorefrontSection,
  PublicProfileStorefrontSummary,
  PublicProfileAggregate,
  RestrictedUserEntry,
  UpdateProfileInput,
  UserSearchResult,
} from '../../../packages/contracts/profile';
export type ReportReason = UserReportReason;

/** The people-search page size, stated once. The endpoint caps at 20 rows, so
 *  every surface that reads people search asks for the same window. */
export const USER_SEARCH_PAGE_LIMIT = 20;

export async function fetchMyProfile(): Promise<ProfileUser> {
  const response = await fetchJson<ProfileResponse>('/users/me', { method: 'GET' });
  return response.user;
}

export async function updateMyProfile(input: UpdateProfileInput): Promise<ProfileUser> {
  const response = await fetchJson<ProfileResponse>('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return response.user;
}

/** Real-time handle availability for the edit-profile username field. */
export async function checkUsernameAvailability(username: string): Promise<boolean> {
  const response = await fetchJson<{ ok: boolean; available: boolean }>(
    `/users/me/username-availability?username=${encodeURIComponent(username)}`,
    { method: 'GET' },
  );
  return response.available;
}

/**
 * Public username → user id resolution (GET /users/by-username/:username).
 * Returns the user id when the handle exists, null on 404. Other failures
 * propagate — a network/server error is not "user not found".
 */
export async function resolveUserIdByUsername(username: string): Promise<string | null> {
  try {
    const response = await fetchJson<{ ok: boolean; user: { id: string } }>(
      `/users/by-username/${encodeURIComponent(username)}`,
      { method: 'GET' },
    );
    return response.user.id;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function fetchPublicProfile(userId: string): Promise<PublicProfileUser> {
  const response = await fetchJson<PublicProfileAggregateResponse>(`/users/${encodeURIComponent(userId)}/profile`, {
    method: 'GET',
  });
  return response.user;
}

export async function fetchPublicProfileAggregate(userId: string): Promise<PublicProfileAggregate> {
  const response = await fetchJson<PublicProfileAggregateResponse>(`/users/${encodeURIComponent(userId)}/profile`, {
    method: 'GET',
  });
  return {
    user: response.user,
    stats: response.stats,
    viewer: response.viewer,
    away: response.away,
    trader: response.trader,
    storefront: response.storefront,
  };
}

// ── Follow ───────────────────────────────────────────────────────────

export async function followUser(userId: string, accountScope?: AccountScope): Promise<{ isFollowing: boolean }> {
  const response = await fetchJson<{ ok: boolean; isFollowing: boolean }>(
    `/users/${encodeURIComponent(userId)}/follow`,
    { method: 'POST' },
    { accountScope, immediateWrite: true },
  );
  return { isFollowing: response.isFollowing };
}

export async function unfollowUser(userId: string, accountScope?: AccountScope): Promise<{ isFollowing: boolean }> {
  const response = await fetchJson<{ ok: boolean; isFollowing: boolean }>(
    `/users/${encodeURIComponent(userId)}/follow`,
    { method: 'DELETE' },
    { accountScope, immediateWrite: true },
  );
  return { isFollowing: response.isFollowing };
}

// ── Block / unblock ──────────────────────────────────────────────────

export async function blockUser(userId: string, reason?: string): Promise<{ isBlocked: boolean }> {
  const response = await fetchJson<{ ok: boolean; isBlocked: boolean }>(
    `/users/${encodeURIComponent(userId)}/block`,
    { method: 'POST', body: JSON.stringify({ reason: reason }) }
  );
  return { isBlocked: response.isBlocked };
}

export async function unblockUser(userId: string): Promise<{ isBlocked: boolean }> {
  const response = await fetchJson<{ ok: boolean; isBlocked: boolean }>(
    `/users/${encodeURIComponent(userId)}/unblock`,
    { method: 'POST' }
  );
  return { isBlocked: response.isBlocked };
}

export async function getBlockedUsers(): Promise<BlockedUserEntry[]> {
  const response = await fetchJson<{ ok: boolean; items: BlockedUserEntry[] }>(
    `/users/me/blocked-users`
  );
  return response.items;
}

// ── Mute / unmute ────────────────────────────────────────────────────
// Mute is silent — the target is never notified. It suppresses
// their-message notifications for the viewer.

export async function muteUser(userId: string): Promise<{ muted: boolean }> {
  const response = await fetchJson<{ muted: boolean }>(
    `/users/${encodeURIComponent(userId)}/mute`,
    { method: 'POST' }
  );
  return { muted: response.muted };
}

export async function unmuteUser(userId: string): Promise<{ muted: boolean }> {
  const response = await fetchJson<{ muted: boolean }>(
    `/users/${encodeURIComponent(userId)}/mute`,
    { method: 'DELETE' }
  );
  return { muted: response.muted };
}

export async function getMutedUsers(): Promise<MutedUserEntry[]> {
  const response = await fetchJson<{ users: MutedUserEntry[] }>(
    `/users/me/muted-users`
  );
  return response.users ?? [];
}

// ── Restrict / unrestrict ────────────────────────────────────────────
// Restrict is invisible to the target — their DMs land in the viewer's
// message requests and they get no read receipts or typing indicators.

export async function restrictUser(userId: string): Promise<{ restricted: boolean }> {
  const response = await fetchJson<{ restricted: boolean }>(
    `/users/${encodeURIComponent(userId)}/restrict`,
    { method: 'POST' }
  );
  return { restricted: response.restricted };
}

export async function unrestrictUser(userId: string): Promise<{ restricted: boolean }> {
  const response = await fetchJson<{ restricted: boolean }>(
    `/users/${encodeURIComponent(userId)}/restrict`,
    { method: 'DELETE' }
  );
  return { restricted: response.restricted };
}

export async function getRestrictedUsers(): Promise<RestrictedUserEntry[]> {
  const response = await fetchJson<{ users: RestrictedUserEntry[] }>(
    `/users/me/restricted-users`
  );
  return response.users ?? [];
}

// ── Appeal (DSA Article 20) ───────────────────────────────────────────

export interface DecisionSummary {
  id: string;
  decision: string;
  userReasonCode: string;
  summary: string;
  decidedAt: string;
  durationKind: 'permanent' | 'temporary';
  durationUntil: string | null;
  withinComplaintWindow: boolean;
}

export async function fetchDecisionSummary(decisionId: string): Promise<DecisionSummary> {
  const response = await fetchJson<{ ok: boolean; decision: DecisionSummary }>(
    `/appeals/${encodeURIComponent(decisionId)}`,
    { method: 'GET' },
  );
  return response.decision;
}

export async function appealDecisionOnApi(
  decisionId: string,
  grounds: string,
  evidenceUris?: string[],
): Promise<{ ok: boolean; appealId: string }> {
  const body: Record<string, unknown> = { decisionId, grounds };
  if (evidenceUris && evidenceUris.length > 0) body.evidence_uris = evidenceUris;
  return fetchJson<{ ok: boolean; appealId: string }>('/appeals', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

// ── Report ───────────────────────────────────────────────────────────

export async function reportUser(
  userId: string,
  reason: ReportReason,
  details?: string,
  evidenceUris?: string[],
  idempotencyKey?: string
): Promise<{ reportId: string }> {
  const response = await fetchJson<{ ok: boolean; reportId: string }>(
    `/users/${encodeURIComponent(userId)}/report`,
    {
      method: 'POST',
      body: JSON.stringify({
        reason,
        details: details ?? undefined,
        evidence_uris: evidenceUris,
        idempotencyKey,
      }),
    }
  );
  return { reportId: response.reportId };
}

// ── Follow counts / lists ────────────────────────────────────────────

export async function fetchFollowCounts(userId: string): Promise<{ followerCount: number; followingCount: number }> {
  const response = await fetchJson<{ ok: boolean; followerCount: number; followingCount: number }>(
    `/users/${encodeURIComponent(userId)}/follow-counts`
  );
  return { followerCount: response.followerCount, followingCount: response.followingCount };
}

export async function fetchFollowers(userId: string, cursor?: string): Promise<{ items: FollowListUser[]; nextCursor: string | null }> {
  const params = new URLSearchParams();
  params.set('limit', '40');
  if (cursor) params.set('cursor', cursor);
  const response = await fetchJson<{ items: FollowListUser[]; nextCursor: string | null }>(
    `/users/${encodeURIComponent(userId)}/followers?${params.toString()}`
  );
  return { items: response.items ?? [], nextCursor: response.nextCursor ?? null };
}

export async function fetchFollowing(userId: string, cursor?: string): Promise<{ items: FollowListUser[]; nextCursor: string | null }> {
  const params = new URLSearchParams();
  params.set('limit', '40');
  if (cursor) params.set('cursor', cursor);
  const response = await fetchJson<{ items: FollowListUser[]; nextCursor: string | null }>(
    `/users/${encodeURIComponent(userId)}/following?${params.toString()}`
  );
  return { items: response.items ?? [], nextCursor: response.nextCursor ?? null };
}

/** One page of the people-search window. `nextCursor: null` means the server
 *  has no more matches — it is not "the page happened to be short". */
export interface UserSearchPage {
  items: UserSearchResult[];
  nextCursor: string | null;
}

export async function searchUsersPage(options: {
  query: string;
  limit?: number;
  cursor?: string | null;
  signal?: AbortSignal;
}): Promise<UserSearchPage> {
  const trimmed = options.query.trim();
  if (trimmed.length < 2) return { items: [], nextCursor: null };
  const params = new URLSearchParams();
  params.set('q', trimmed);
  // The endpoint caps people search at 20 rows; asking for more would be a
  // request the server answers by clamping, so the cap is stated here instead.
  params.set('limit', String(Math.min(options.limit ?? USER_SEARCH_PAGE_LIMIT, USER_SEARCH_PAGE_LIMIT)));
  if (options.cursor) params.set('cursor', options.cursor);
  const response = await fetchJson<{
    ok: boolean;
    items?: UserSearchResult[] | null;
    nextCursor?: string | null;
  }>(`/users/search?${params.toString()}`, { signal: options.signal });
  const items = response.items ?? [];
  if (typeof response.nextCursor !== 'string' && response.nextCursor !== null) {
    // A people-search response without a cursor field is not an end of results;
    // it is an answer we cannot page from.
    throw new Error('People search response is missing a pagination cursor');
  }
  return { items, nextCursor: response.nextCursor };
}

/**
 * Top-N people for a picker (mention, recipient, group-member). Those surfaces
 * legitimately want the best few matches, not an infinite rail, so they read
 * the first window and stop — but through the same single window owner, never
 * a second copy of the request.
 */
export async function searchUsers(query: string, limit?: number): Promise<UserSearchResult[]> {
  return (await searchUsersPage({ query, limit })).items;
}
