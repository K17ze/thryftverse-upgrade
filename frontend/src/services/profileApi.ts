import { ApiRequestError, fetchJson } from '../lib/apiClient';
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

export async function followUser(userId: string): Promise<{ isFollowing: boolean }> {
  const response = await fetchJson<{ ok: boolean; isFollowing: boolean }>(
    `/users/${encodeURIComponent(userId)}/follow`,
    { method: 'POST' }
  );
  return { isFollowing: response.isFollowing };
}

export async function unfollowUser(userId: string): Promise<{ isFollowing: boolean }> {
  const response = await fetchJson<{ ok: boolean; isFollowing: boolean }>(
    `/users/${encodeURIComponent(userId)}/follow`,
    { method: 'DELETE' }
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

export async function searchUsers(query: string, limit?: number): Promise<UserSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const params = new URLSearchParams();
  params.set('q', trimmed);
  if (limit) params.set('limit', String(Math.min(limit, 20)));
  const response = await fetchJson<{ ok: boolean; items: UserSearchResult[] }>(
    `/users/search?${params.toString()}`
  );
  return response.items;
}
