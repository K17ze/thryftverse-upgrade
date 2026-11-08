/**
 * Profile & social-graph wire contracts — the `/users/*` profile, follow,
 * block/mute/restrict and search surface shared by the mobile app, the web
 * app and the API.
 *
 * Source of truth: backend/api/src/routes/users.ts —
 *  - GET/PATCH /users/me (~L106/L161)
 *  - GET /users/:userId/profile (~L1722) — the public aggregate
 *  - POST/DELETE /users/:userId/follow, /follow-counts, /followers, /following
 *  - /block, /unblock, /mute, /restrict and the /users/me/*-users lists
 *  - GET /users/search, /users/by-username/:username
 *
 * Type-only module: consumers use `import type`.
 */

// ── Self profile (GET/PATCH /users/me) ──────────────────────────────────────

/** The authenticated user's own profile row — the owner-only projection
 *  (email, phone, 2FA state, locale/currency/region preferences). */
export interface ProfileUser {
  id: string;
  username: string;
  email: string | null;
  displayName: string | null;
  bio: string | null;
  pronouns?: string | null;
  gender?: string | null;
  isAiCreator?: boolean | null;
  location: string | null;
  website: string | null;
  phone: string | null;
  avatar: string | null;
  coverPhoto: string | null;
  coverVideo: string | null;
  role: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  /** Identity/KYC verification — separate from email verification. */
  identityVerified?: boolean;
  /** Seller standards verification — separate from email/identity. */
  sellerVerified?: boolean;
  /** Server-persisted locale preference (PATCH /users/me/locale). Null when
   *  the user never chose one — callers fall back to the on-device locale. */
  locale?: string | null;
  /** Server-persisted fiat currency preference. */
  currencyCode?: string | null;
  /** Server-persisted region code. */
  regionCode?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** PATCH /users/me request body — every field optional. Avatar/cover may
 *  be legacy URLs (must reference your own upload) or verified media asset
 *  ids (avatarAssetId/coverAssetId — the backend verifies ownership). */
export interface UpdateProfileInput {
  pronouns?: string;
  gender?: string;
  isAiCreator?: boolean;
  displayName?: string;
  username?: string;
  bio?: string;
  location?: string;
  website?: string;
  phone?: string;
  avatar?: string | null;
  coverPhoto?: string | null;
  coverVideo?: string | null;
  avatarAssetId?: string;
  coverAssetId?: string;
}

export interface ProfileResponse {
  ok: true;
  user: ProfileUser;
}

export interface UsernameAvailabilityResponse {
  ok: boolean;
  available: boolean;
}

/** GET /users/by-username/:username — public handle → id resolution. */
export interface UserByUsernameResponse {
  ok: true;
  user: { id: string };
}

// ── Public profile aggregate (GET /users/:userId/profile) ───────────────────

/** The public projection of a user — no email/phone/2FA; trust flags are
 *  fail-closed (absent evidence emits nothing). */
export interface PublicProfileUser {
  id: string;
  username: string;
  displayName: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  avatar: string | null;
  coverPhoto: string | null;
  coverVideo: string | null;
  role: string;
  emailVerified: boolean;
  pronouns?: string | null;
  /** Whether this user is an AI-assisted creator. */
  isAiCreator?: boolean | null;
  identityVerified?: boolean;
  sellerVerified?: boolean;
  createdAt: string;
}

export interface PublicProfileStats {
  activeListingCount: number;
  soldListingCount: number;
  publishedLookCount: number;
  followerCount: number;
  followingCount: number;
  reviewCount: number;
  ratingAverage: number | null;
}

/** Viewer-scoped relationship state on the public aggregate. Block state
 *  is checked in both directions — a target who blocked the viewer gets a
 *  404, not a profile. */
export interface PublicProfileViewer {
  isSelf: boolean;
  isFollowing: boolean;
  isBlocked: boolean;
  isBlockedByTarget: boolean;
  /** Graduated moderation ladder — the viewer has muted this user (silent;
   *  suppresses their-message notifications for the viewer). */
  isMuted?: boolean;
  /** Graduated moderation ladder — the viewer has restricted this user
   *  (their DMs land in requests; no read receipts/typing flow back). */
  isRestricted?: boolean;
  canMessage: boolean;
  /** Whether the viewer can see social content (Looks, creations). False for
   *  non-followers viewing a private profile. Shop is always visible. */
  canViewSocialContent?: boolean;
  /** Whether the viewer can see the shop. Always true (commerce obligation). */
  canViewShop?: boolean;
}

/** Authoritative away state — only present when holiday mode is on. */
export interface PublicProfileAway {
  holidayMode: boolean;
  awayMessage: string | null;
  /** Seller-declared return instant (ISO-8601) — only present while the
   *  seller is effectively away and a real return date was set. */
  holidayModeUntil?: string | null;
}

/** DSA Article 30 trader disclosure. Legally required in the EU/UK. */
export interface PublicProfileTrader {
  classification: 'trader' | 'non_trader';
  /** Legal name of the business — only disclosed for verified traders. */
  legalName: string | null;
  contactEmail: string | null;
  registrationNumber: string | null;
  address: string | null;
  vatNumber: string | null;
}

export interface PublicProfileStorefrontSection {
  kind: string;
  title: string;
  sortOrder: number;
}

/** Published storefront summary — only present when a published storefront
 *  exists. Enough for the profile to render the shop module without a
 *  separate /storefronts/:sellerId call. */
export interface PublicProfileStorefrontSummary {
  announcement: string | null;
  policies: {
    shipping: string | null;
    returns: string | null;
    additional: string | null;
  };
  sections: PublicProfileStorefrontSection[];
  featuredListingIds: string[];
}

/** GET /users/:userId/profile response — flat envelope (not wrapped under
 *  `profile`). Optional blocks are simply absent when they don't apply. */
export interface PublicProfileAggregateResponse {
  ok: true;
  user: PublicProfileUser;
  stats: PublicProfileStats;
  viewer: PublicProfileViewer;
  away?: PublicProfileAway;
  trader?: PublicProfileTrader;
  storefront?: PublicProfileStorefrontSummary;
}

/** The aggregate minus the `ok` envelope flag — what clients consume after
 *  unwrapping the response. */
export type PublicProfileAggregate = Omit<PublicProfileAggregateResponse, 'ok'>;

// ── Follow graph ────────────────────────────────────────────────────────────

/** POST/DELETE /users/:userId/follow response. */
export interface FollowMutationResponse {
  ok: boolean;
  isFollowing: boolean;
}

export interface FollowCountsResponse {
  ok: true;
  followerCount: number;
  followingCount: number;
}

/** One row of GET /users/:userId/followers|following `items`. */
export interface FollowListUser {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  /** Whether the authenticated viewer currently follows this user. */
  isFollowing?: boolean;
  /** Whether the viewer and this user follow each other (mutual).
   *  Declared for client-side derivation; the backend does not emit it. */
  isMutual?: boolean;
}

export interface FollowListResponse {
  items: FollowListUser[];
  nextCursor: string | null;
}

// ── Block / mute / restrict ─────────────────────────────────────────────────

export interface BlockUserResponse {
  ok: boolean;
  isBlocked: boolean;
}

/** GET /users/me/blocked-users row. */
export interface BlockedUserEntry {
  userId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  blockedAt: string;
  reason: string | null;
}

export interface BlockedUsersResponse {
  ok?: boolean;
  items: BlockedUserEntry[];
}

/** POST/DELETE /users/:userId/mute|restrict response — no `ok` flag on the
 *  wire; the verb result is the payload. */
export interface MuteMutationResponse {
  muted: boolean;
}

export interface RestrictMutationResponse {
  restricted: boolean;
}

/** GET /users/me/muted-users|restricted-users row — note the `id` key is
 *  the TARGET user's id (not a relationship-row id). */
export interface MutedUserEntry {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  mutedAt: string;
}

export interface RestrictedUserEntry {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  restrictedAt: string;
}

export interface MutedUsersResponse {
  users: MutedUserEntry[];
}

export interface RestrictedUsersResponse {
  users: RestrictedUserEntry[];
}

// ── Search & reports ────────────────────────────────────────────────────────

/** GET /users/search row. */
export interface UserSearchResult {
  id: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  /** Present on authenticated search responses; optional for local adapters. */
  isFollowing?: boolean;
}

export interface UserSearchResponse {
  ok: boolean;
  items: UserSearchResult[];
}

/** POST /users/:userId/report reason vocabulary. */
export type UserReportReason =
  | 'spam'
  | 'inappropriate'
  | 'counterfeit'
  | 'unresponsive'
  | 'harassment'
  | 'off_platform'
  | 'hate_speech'
  | 'prohibited'
  | 'scam'
  | 'misinformation'
  | 'privacy'
  | 'impersonation'
  | 'minor_safety'
  | 'other';

export interface ReportUserResponse {
  ok: boolean;
  reportId: string;
}
