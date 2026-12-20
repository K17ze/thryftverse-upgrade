import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { getOrCreateComplianceProfile } from '../lib/compliance.js';
import { resolveCountryCapabilities } from '../lib/countryCapabilities.js';
import { isEffectivelyAway } from '../lib/sellerAway.js';
import { isUserOnline, markPresenceHidden, unmarkPresenceHidden } from '../lib/presenceRegistry.js';
import { publishPresenceTransition } from './realtime.js';
import { logger } from '../lib/logger.js';
import { recordConsumerReport } from '../lib/safetyCaseService.js';
import { isProtectedChangeHoldActive } from '../lib/accountTakeoverService.js';
import {
  loadListingMedia,
  listingImageUrls,
} from '../lib/media/listingMediaProjection.js';
import { normalizeStorefrontPolicies } from '../lib/storefrontPolicies.js';
import { currentUkTaxYear, ukTaxYearPeriod } from '../lib/ukTaxYear.js';
import { listingHoldOf } from '../../../../packages/domain/listingHold.js';
import type {
  WishlistMembershipResponse,
  WishlistVersionRequired,
  WishlistMembershipConflict,
} from '../../../../packages/contracts/wishlist.js';

// ── ProfileUserRow (mirrors the type in index.ts) ────────────────────
type ProfileUserRow = {
  id: string;
  username: string;
  email: string | null;
  display_name: string | null;
  bio: string | null;
  pronouns?: string | null;
  gender?: string | null;
  is_ai_creator?: boolean | null;
  location: string | null;
  website: string | null;
  phone: string | null;
  avatar: string | null;
  cover_photo: string | null;
  cover_video: string | null;
  // Locale preference columns — optional: only the self-profile queries
  // select them; the public-profile query leaves them unselected.
  locale?: string | null;
  currency_code?: string | null;
  region_code?: string | null;
  role: string;
  email_verified_at: string | null;
  two_factor_enabled: boolean;
  created_at: string;
  updated_at: string;
};

type UserRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  readDb: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest, requestedUserId?: string) => string;
  ensureUserExists: (userId: string) => Promise<void>;
  toProfilePayload: (row: ProfileUserRow) => Record<string, unknown>;
  toPublicProfilePayload: (row: ProfileUserRow & { identity_verified?: boolean | null; seller_verified?: boolean | null }) => Record<string, unknown>;
  queueUserNotification: (input: {
    userId: string;
    title: string;
    body: string;
    payload?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    eventType?: string;
    actorUserId?: string;
    imageUrl?: string;
    route?: Record<string, unknown>;
    idempotencyKey?: string;
  }) => Promise<string | null>;
};

// ── /users/search window cursor ──────────────────────────────────────
// People search is ordered on (match tier, username): the tier IS the ranking,
// and usernames interleave across tiers. A cursor carrying only the username
// therefore seeks correctly inside one tier and incorrectly across them — page 2
// silently drops every match that ranks in a later tier with a username sorting
// below the last row of page 1. The cursor carries the same pair the ORDER BY
// uses, encoded as base64 JSON like every other windowed list in this API.
type UserSearchCursor = { tier: number; username: string };

function decodeUserSearchCursor(raw: string | undefined): UserSearchCursor | null {
  if (!raw) return null;
  try {
    const decoded = JSON.parse(Buffer.from(raw, 'base64').toString('utf-8')) as {
      tier?: unknown;
      username?: unknown;
    };
    if (typeof decoded.tier !== 'number' || typeof decoded.username !== 'string') return null;
    return { tier: decoded.tier, username: decoded.username };
  } catch {
    // An unreadable cursor is not a partial window. Re-reading the first page
    // is the only answer that cannot show the user a slice of nothing.
    return null;
  }
}

function encodeUserSearchCursor(row: { match_tier: number; username: string }): string {
  return Buffer.from(JSON.stringify({ tier: row.match_tier, username: row.username })).toString('base64');
}

// ── Profile social-content privacy gate ─────────────────────────────
// The predicate and its SQL mirror live in lib/socialPrivacyGate.ts — the
// dependency-free shared authority every gated read imports. They stay
// re-exported here so the profile surface keeps its historical authority
// export; the lib module exists so route modules that need only the gate
// (search, feeds) never drag this route graph — and its dotenv side
// effects — into their importers.
export {
  canViewPrivateSocialContent,
  privateProfileGateConditionSql,
} from '../lib/socialPrivacyGate.js';
import { canViewPrivateSocialContent } from '../lib/socialPrivacyGate.js';

/**
 * Loads the privacy-gate inputs for a profile surface that does not already
 * hold the users row — follow-counts, followers, following. One query: the
 * target's private flag plus whether the viewer follows them. Fail-closed:
 * a missing users row (unknown or deleted target) reads as private, so an
 * unknown target receives the gated projection, never the raw follow graph.
 */
async function loadSocialPrivacyGate(
  readDb: Pool,
  targetUserId: string,
  viewerUserId: string | null
): Promise<{ isSelf: boolean; privateProfile: boolean; isFollowing: boolean; canViewSocialContent: boolean }> {
  const result = await readDb.query<{ private_profile: boolean | null; is_following: boolean | null }>(
    `SELECT u.private_profile,
            EXISTS (
              SELECT 1 FROM user_follows uf
              WHERE uf.follower_id = $2 AND uf.following_id = u.id
            ) AS is_following
     FROM users u
     WHERE u.id = $1
     LIMIT 1`,
    [targetUserId, viewerUserId]
  );
  const row = result.rows[0];
  const isSelf = viewerUserId !== null && viewerUserId === targetUserId;
  const privateProfile = row ? row.private_profile === true : true;
  const isFollowing = row?.is_following === true;
  return {
    isSelf,
    privateProfile,
    isFollowing,
    canViewSocialContent: canViewPrivateSocialContent({ isSelf, privateProfile, isFollowing }),
  };
}

export const registerUserRoutes = ({
  app,
  db,
  readDb,
  resolveAuthenticatedUserId,
  ensureUserExists,
  toProfilePayload,
  toPublicProfilePayload,
  queueUserNotification,
}: UserRouteDependencies): void => {
app.get('/users/:userId/capabilities', async (request, reply) => {
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);

  const actorUserId = resolveAuthenticatedUserId(request, userId);
  await ensureUserExists(actorUserId);

  const profile = await getOrCreateComplianceProfile(db, actorUserId);
  const capabilities = resolveCountryCapabilities({
    countryCode: profile.countryCode,
    residencyCountryCode: profile.residencyCountryCode,
  });

  return {
    ok: true,
    userId: actorUserId,
    profile: {
      countryCode: profile.countryCode,
      residencyCountryCode: profile.residencyCountryCode,
      kycStatus: profile.kycStatus,
    },
    capabilities,
  };
});

/* â”€â”€â”€ Profile endpoints â”€â”€â”€ */

app.get('/users/me', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<ProfileUserRow>(
    `
      SELECT
        id, username, email, display_name, bio, location, website, phone, avatar, cover_photo, cover_video,
        role, email_verified_at, two_factor_enabled, pronouns, gender, is_ai_creator,
        locale, currency_code, region_code, created_at, updated_at
      FROM users
      WHERE id = $1
      LIMIT 1
    `,
    [request.authUser.userId]
  );

  const user = result.rows[0];
  if (!user) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    user: toProfilePayload(user),
  };
});

/**
 * GET /users/me/username-availability?username=X
 * Real-time handle availability for the edit-profile field. Case-insensitive
 * via the LOWER(username) index. No uniqueness constraint exists at the DB
 * level, so this check is also enforced at PATCH time (409).
 */
app.get('/users/me/username-availability', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const querySchema = z.object({ username: z.string().trim().min(3).max(32) });
  const parsed = querySchema.safeParse(request.query);
  if (!parsed.success) {
    reply.code(400);
    return { ok: false, error: 'username must be 3-32 characters' };
  }
  const taken = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2 LIMIT 1`,
    [parsed.data.username, request.authUser.userId],
  );
  return { ok: true, username: parsed.data.username, available: (taken.rowCount ?? 0) === 0 };
});

app.patch('/users/me', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    displayName: z.string().trim().min(1).max(120).optional(),
    username: z.string().trim().min(3).max(32).optional(),
    bio: z.string().trim().max(500).optional(),
    pronouns: z.string().trim().max(60).optional(),
    gender: z.string().trim().max(80).optional(),
    isAiCreator: z.boolean().optional(),
    location: z.string().trim().max(120).optional(),
    website: z.string().trim().max(255).optional(),
    phone: z.string().trim().max(30).optional(),
    // Media fields accept either a verified asset ID (preferred) or a URL
    // string (legacy). When an asset ID is provided, the backend verifies
    // ownership and publishable status before persisting. When a URL string
    // is provided, it is validated against the user's own upload_finalizations
    // to prevent binding another user's media or an external URL.
    avatar: z.union([z.string().trim().max(2048), z.null()]).optional(),
    coverPhoto: z.union([z.string().trim().max(2048), z.null()]).optional(),
    coverVideo: z.union([z.string().trim().max(2048), z.null()]).optional(),
    avatarAssetId: z.string().min(2).max(200).optional(),
    coverAssetId: z.string().min(2).max(200).optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  // â”€â”€ Resolve media URLs from verified assets when asset IDs are provided â”€â”€
  // This is the authoritative path: the backend verifies that the asset
  // belongs to the user and is in a publishable state, then resolves the
  // canonical URL. The user cannot bind another owner's asset or an
  // external URL.
  let resolvedAvatarUrl: string | null | undefined;
  let resolvedCoverUrl: string | null | undefined;

  if (payload.avatarAssetId !== undefined) {
    const assetResult = await db.query<{
      canonical_url: string | null;
      original_object_url: string;
      status: string;
      media_kind: string;
    }>(
      `SELECT canonical_url, original_object_url, status, media_kind
       FROM media_assets
       WHERE id = $1 AND owner_id = $2
       LIMIT 1`,
      [payload.avatarAssetId, request.authUser.userId]
    );
    const asset = assetResult.rows[0];
    if (!asset) {
      reply.code(422);
      return { ok: false, error: 'Avatar asset not found or not owned by you' };
    }
    if (asset.media_kind !== 'image') {
      reply.code(422);
      return { ok: false, error: 'Avatar must be an image' };
    }
    // Accept publishable or published status. For non-gated environments,
    // integrity_verified is also accepted (the asset exists and is owned).
    if (asset.status === 'rejected' || asset.status === 'quarantined' || asset.status === 'revoked') {
      reply.code(422);
      return { ok: false, error: 'Avatar asset is not in a usable state', code: 'MEDIA_NOT_USABLE' };
    }
    resolvedAvatarUrl = asset.canonical_url ?? asset.original_object_url;
  } else if (payload.avatar !== undefined) {
    // Legacy URL path: validate the URL belongs to the user's own uploads.
    // Null clears the avatar. Empty/external URLs are rejected.
    if (payload.avatar === null) {
      resolvedAvatarUrl = null;
    } else {
      const urlCheck = await db.query<{ id: string }>(
        `SELECT uf.id FROM upload_finalizations uf
         LEFT JOIN media_assets ma ON ma.id = uf.media_asset_id
         WHERE uf.owner_id = $1 AND (uf.public_url = $2 OR ma.canonical_url = $2)
         LIMIT 1`,
        [request.authUser.userId, payload.avatar]
      );
      if ((urlCheck.rowCount ?? 0) === 0) {
        reply.code(422);
        return {
          ok: false,
          error: 'Avatar URL must reference your own uploaded media. Use avatarAssetId for verified binding.',
          code: 'MEDIA_NOT_OWNED',
        };
      }
      resolvedAvatarUrl = payload.avatar;
    }
  }

  if (payload.coverAssetId !== undefined) {
    const assetResult = await db.query<{
      canonical_url: string | null;
      original_object_url: string;
      status: string;
      media_kind: string;
    }>(
      `SELECT canonical_url, original_object_url, status, media_kind
       FROM media_assets
       WHERE id = $1 AND owner_id = $2
       LIMIT 1`,
      [payload.coverAssetId, request.authUser.userId]
    );
    const asset = assetResult.rows[0];
    if (!asset) {
      reply.code(422);
      return { ok: false, error: 'Cover asset not found or not owned by you' };
    }
    if (asset.media_kind !== 'image' && asset.media_kind !== 'video') {
      reply.code(422);
      return { ok: false, error: 'Cover must be an image or video' };
    }
    if (asset.status === 'rejected' || asset.status === 'quarantined' || asset.status === 'revoked') {
      reply.code(422);
      return { ok: false, error: 'Cover asset is not in a usable state', code: 'MEDIA_NOT_USABLE' };
    }
    resolvedCoverUrl = asset.canonical_url ?? asset.original_object_url;
  } else if (payload.coverPhoto !== undefined) {
    if (payload.coverPhoto === null) {
      resolvedCoverUrl = null;
    } else {
      const urlCheck = await db.query<{ id: string }>(
        `SELECT uf.id FROM upload_finalizations uf
         LEFT JOIN media_assets ma ON ma.id = uf.media_asset_id
         WHERE uf.owner_id = $1 AND (uf.public_url = $2 OR ma.canonical_url = $2)
         LIMIT 1`,
        [request.authUser.userId, payload.coverPhoto]
      );
      if ((urlCheck.rowCount ?? 0) === 0) {
        reply.code(422);
        return {
          ok: false,
          error: 'Cover URL must reference your own uploaded media. Use coverAssetId for verified binding.',
          code: 'MEDIA_NOT_OWNED',
        };
      }
      resolvedCoverUrl = payload.coverPhoto;
    }
  }

  const allowed: Record<string, unknown> = {};
  if (payload.displayName !== undefined) allowed.display_name = payload.displayName;
  if (payload.username !== undefined) allowed.username = payload.username;
  if (payload.bio !== undefined) allowed.bio = payload.bio;
  if (payload.pronouns !== undefined) allowed.pronouns = payload.pronouns;
  if (payload.gender !== undefined) allowed.gender = payload.gender;
  if (payload.isAiCreator !== undefined) allowed.is_ai_creator = payload.isAiCreator;
  if (payload.location !== undefined) allowed.location = payload.location;
  if (payload.website !== undefined) allowed.website = payload.website;
  // Phone is a recovery channel — a protected-change hold (active
  // compromise case) must refuse the write, not just record it.
  if (payload.phone !== undefined && await isProtectedChangeHoldActive(request.authUser.userId)) {
    reply.code(423);
    return {
      ok: false,
      error: 'Account recovery is in progress — contact-detail changes are temporarily locked',
      code: 'PROTECTED_CHANGE_HELD',
    };
  }
  if (payload.phone !== undefined) allowed.phone = payload.phone;
  if (resolvedAvatarUrl !== undefined) allowed.avatar = resolvedAvatarUrl;
  if (resolvedCoverUrl !== undefined) allowed.cover_photo = resolvedCoverUrl;
  if (payload.coverVideo !== undefined) allowed.cover_video = payload.coverVideo;

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  // Username collision — the DB has a LOWER(username) lookup index but no
  // uniqueness constraint, so enforce it at the API boundary. Without this
  // the UPDATE silently allows duplicate handles.
  if (payload.username !== undefined) {
    const collision = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2 LIMIT 1`,
      [payload.username, request.authUser.userId],
    );
    if (collision.rowCount && collision.rowCount > 0) {
      reply.code(409);
      return { ok: false, error: 'Username is taken', code: 'USERNAME_TAKEN' };
    }
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  await db.query(
    `
      UPDATE users
      SET ${setClauses.join(', ')}, updated_at = NOW()
      WHERE id = $1
    `,
    [request.authUser.userId, ...values]
  );

  // â”€â”€ Record media bindings for verified assets â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // This creates an authoritative binding record in media_bindings, enabling
  // cache invalidation and lifecycle management (detach old binding when a
  // new one is set).
  if (payload.avatarAssetId) {
    try {
      await db.query(
        `INSERT INTO media_bindings (id, media_asset_id, owner_id, target_type, target_ref_id, role, sort_order)
         VALUES ($1, $2, $3, 'profile', $4, 'avatar', 0)
         ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
         DO UPDATE SET removed_at = NULL, sort_order = EXCLUDED.sort_order`,
        [`mbind_profile_${request.authUser.userId}_avatar`, payload.avatarAssetId, request.authUser.userId, request.authUser.userId]
      );
      // Soft-remove any previous avatar bindings from different assets.
      await db.query(
        `UPDATE media_bindings SET removed_at = NOW()
         WHERE target_type = 'profile' AND target_ref_id = $1 AND role = 'avatar'
           AND media_asset_id <> $2 AND removed_at IS NULL`,
        [request.authUser.userId, payload.avatarAssetId]
      );
    } catch { /* non-fatal — binding is a projection */ }
  }
  if (payload.coverAssetId) {
    try {
      await db.query(
        `INSERT INTO media_bindings (id, media_asset_id, owner_id, target_type, target_ref_id, role, sort_order)
         VALUES ($1, $2, $3, 'profile', $4, 'cover', 0)
         ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
         DO UPDATE SET removed_at = NULL, sort_order = EXCLUDED.sort_order`,
        [`mbind_profile_${request.authUser.userId}_cover`, payload.coverAssetId, request.authUser.userId, request.authUser.userId]
      );
      await db.query(
        `UPDATE media_bindings SET removed_at = NOW()
         WHERE target_type = 'profile' AND target_ref_id = $1 AND role = 'cover'
           AND media_asset_id <> $2 AND removed_at IS NULL`,
        [request.authUser.userId, payload.coverAssetId]
      );
    } catch { /* non-fatal — binding is a projection */ }
  }

  const result = await db.query<ProfileUserRow>(
    `
      SELECT
        id, username, email, display_name, bio, location, website, phone, avatar, cover_photo, cover_video,
        role, email_verified_at, two_factor_enabled, pronouns, gender, is_ai_creator,
        locale, currency_code, region_code, created_at, updated_at
      FROM users
      WHERE id = $1
      LIMIT 1
    `,
    [request.authUser.userId]
  );

  const user = result.rows[0];
  if (!user) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    user: toProfilePayload(user),
  };
});

app.patch('/users/me/preferences', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    holidayMode: z.boolean().optional(),
    // Seller-declared return date. ISO-8601; null clears it. When holiday
    // mode is on and this date passes, the away state expires at read time
    // (see lib/sellerAway.ts) — a stale pause can never outlive the date
    // the seller published.
    holidayModeUntil: z.string().datetime({ offset: true }).nullable().optional(),
    // Seller-authored note shown to buyers while away.
    awayMessage: z.string().max(500).nullable().optional(),
    privateProfile: z.boolean().optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const allowed: Record<string, unknown> = {};
  if (payload.holidayMode !== undefined) allowed.holiday_mode = payload.holidayMode;
  if (payload.privateProfile !== undefined) allowed.private_profile = payload.privateProfile;
  if (payload.awayMessage !== undefined) {
    const trimmed = payload.awayMessage === null ? null : payload.awayMessage.trim();
    allowed.away_message = trimmed === '' ? null : trimmed;
  }

  // A return date is only stored while holiday mode stays on (or is being
  // enabled in the same write). Turning holiday mode off always clears the
  // date so a past "until" can never resurrect an away state later.
  const staysAway = payload.holidayMode ?? true;
  if (payload.holidayModeUntil !== undefined) {
    if (!staysAway || payload.holidayModeUntil === null) {
      allowed.holiday_mode_until = null;
    } else {
      const untilMs = Date.parse(payload.holidayModeUntil);
      if (untilMs <= Date.now()) {
        reply.code(400);
        return {
          ok: false,
          error: 'holidayModeUntil must be a future date — a past return date can never hold the shop paused',
        };
      }
      allowed.holiday_mode_until = new Date(untilMs).toISOString();
    }
  } else if (payload.holidayMode === false) {
    allowed.holiday_mode_until = null;
  }

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  // Away-window anchor (migration 293): the dispatch-deadline shift only
  // applies to orders paid while the seller was actually away, so the
  // pause needs a recorded start. Turning the flag on stamps it — a
  // re-save while already away keeps the original start (the CASE reads
  // the pre-update row); turning it off clears it so the next away period
  // starts fresh.
  if (payload.holidayMode === true) {
    setClauses.push(
      'holiday_mode_since = CASE WHEN holiday_mode THEN COALESCE(holiday_mode_since, NOW()) ELSE NOW() END',
    );
  } else if (payload.holidayMode === false) {
    setClauses.push('holiday_mode_since = NULL');
  }

  const result = await db.query<{
    holiday_mode: boolean;
    private_profile: boolean;
    holiday_mode_until: string | null;
    away_message: string | null;
  }>(
    `
      UPDATE users
      SET ${setClauses.join(', ')}, updated_at = NOW()
      WHERE id = $1
      RETURNING holiday_mode, private_profile, holiday_mode_until::text, away_message
    `,
    [request.authUser.userId, ...values]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    preferences: {
      holidayMode: row.holiday_mode,
      privateProfile: row.private_profile,
      holidayModeUntil: row.holiday_mode_until
        ? new Date(row.holiday_mode_until).toISOString()
        : null,
      awayMessage: row.away_message ?? null,
    },
  };
});

// GET /users/me/preferences — read side of the PATCH above. The client
// persists account preferences locally; this endpoint is how a fresh
// login rehydrates them so a stale cached holidayMode can never keep a
// shop visually paused (or unpaused) against the server truth.
app.get('/users/me/preferences', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    holiday_mode: boolean;
    private_profile: boolean;
    holiday_mode_until: string | null;
    away_message: string | null;
  }>(
    `SELECT holiday_mode, private_profile, holiday_mode_until::text, away_message
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [request.authUser.userId]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    preferences: {
      holidayMode: row.holiday_mode,
      privateProfile: row.private_profile,
      holidayModeUntil: row.holiday_mode_until
        ? new Date(row.holiday_mode_until).toISOString()
        : null,
      awayMessage: row.away_message ?? null,
    },
  };
});

// GET /users/me/postage â€” fetch the current user's postage settings
app.get('/users/me/postage', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    postage_carrier_key: string;
    postage_free_shipping: boolean;
    postage_bundle_discount: boolean;
    bundle_discount_pct: number | null;
    combined_postage: boolean;
  }>(
    `
      SELECT postage_carrier_key, postage_free_shipping, postage_bundle_discount,
             bundle_discount_pct, combined_postage
      FROM users
      WHERE id = $1
    `,
    [request.authUser.userId]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    postage: {
      carrierKey: row.postage_carrier_key,
      freeShipping: row.postage_free_shipping,
      bundleDiscount: row.postage_bundle_discount,
      // W26-B (migration 346): the seller's percent off the item subtotal
      // when a checkout bundles 2+ of their listings. 0 = no discount even
      // when the switch is on — the flag is the intent, the pct the rate.
      bundleDiscountPct: Number(row.bundle_discount_pct ?? 0),
      // W30-A (migration 354): opt-in to combined postage — a same-buyer
      // multi-item checkout bills the group's max single-item quote
      // instead of the per-item sum. Default off (per-item summation).
      combinedPostage: row.combined_postage === true,
    },
  };
});

app.patch('/users/me/postage', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    carrierKey: z.string().trim().min(1).max(64).optional(),
    freeShipping: z.boolean().optional(),
    bundleDiscount: z.boolean().optional(),
    // W26-B: integer percent 0–50 — the DB CHECK constraint owns the same
    // bound (users_bundle_discount_pct_check, migration 346).
    bundleDiscountPct: z.number().int().min(0).max(50).optional(),
    // W30-A: seller opt-in for combined postage (migration 354).
    combinedPostage: z.boolean().optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const allowed: Record<string, unknown> = {};
  if (payload.carrierKey !== undefined) allowed.postage_carrier_key = payload.carrierKey;
  if (payload.freeShipping !== undefined) allowed.postage_free_shipping = payload.freeShipping;
  if (payload.bundleDiscount !== undefined) allowed.postage_bundle_discount = payload.bundleDiscount;
  if (payload.bundleDiscountPct !== undefined) allowed.bundle_discount_pct = payload.bundleDiscountPct;
  if (payload.combinedPostage !== undefined) allowed.combined_postage = payload.combinedPostage;

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  const result = await db.query<{
    postage_carrier_key: string;
    postage_free_shipping: boolean;
    postage_bundle_discount: boolean;
    bundle_discount_pct: number | null;
    combined_postage: boolean;
  }>(
    `
      UPDATE users
      SET ${setClauses.join(', ')}, updated_at = NOW()
      WHERE id = $1
      RETURNING postage_carrier_key, postage_free_shipping, postage_bundle_discount,
                bundle_discount_pct, combined_postage
    `,
    [request.authUser.userId, ...values]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    postage: {
      carrierKey: row.postage_carrier_key,
      freeShipping: row.postage_free_shipping,
      bundleDiscount: row.postage_bundle_discount,
      bundleDiscountPct: Number(row.bundle_discount_pct ?? 0),
      combinedPostage: row.combined_postage === true,
    },
  };
});

// GET /users/me/sessions â€” list all active (non-revoked) sessions for the current user
app.get('/users/me/sessions', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    id: string;
    user_agent: string | null;
    ip_address: string | null;
    created_at: string;
    last_seen_at: string | null;
    revoked_at: string | null;
  }>(
    `
      SELECT id, user_agent, ip_address, created_at, last_seen_at, revoked_at
      FROM user_sessions
      WHERE user_id = $1 AND revoked_at IS NULL
      ORDER BY created_at DESC
    `,
    [request.authUser.userId]
  );

  const currentSessionId = request.authUser.sessionId ?? null;

  function parseDeviceInfo(userAgent: string | null): { deviceName: string; platform: string } {
    if (!userAgent) {
      return { deviceName: 'Unknown device', platform: 'Unknown' };
    }
    const ua = userAgent.toLowerCase();
    let platform = 'Unknown';
    if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ios')) {
      platform = 'iOS';
    } else if (ua.includes('android')) {
      platform = 'Android';
    } else if (ua.includes('mobile')) {
      platform = 'Mobile';
    } else if (ua.includes('mozilla') || ua.includes('chrome') || ua.includes('safari') || ua.includes('edge') || ua.includes('firefox')) {
      platform = 'Web';
    }

    let deviceName = 'Unknown device';
    if (platform === 'iOS') {
      if (ua.includes('ipad')) {
        deviceName = 'iPad';
      } else if (ua.includes('iphone')) {
        deviceName = 'iPhone';
      } else {
        deviceName = 'iOS device';
      }
    } else if (platform === 'Android') {
      deviceName = 'Android device';
    } else if (platform === 'Web') {
      if (ua.includes('edg/')) {
        deviceName = 'Edge browser';
      } else if (ua.includes('chrome/') && !ua.includes('edg/')) {
        deviceName = 'Chrome browser';
      } else if (ua.includes('firefox/')) {
        deviceName = 'Firefox browser';
      } else if (ua.includes('safari/') && !ua.includes('chrome/')) {
        deviceName = 'Safari browser';
      } else {
        deviceName = 'Web browser';
      }
    } else {
      deviceName = userAgent;
    }

    return { deviceName, platform };
  }

  const sessions = result.rows.map((row) => {
    const { deviceName, platform } = parseDeviceInfo(row.user_agent);
    return {
      id: row.id,
      userAgent: row.user_agent,
      ipAddress: row.ip_address,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      isCurrent: currentSessionId ? row.id === currentSessionId : false,
      deviceName,
      platform,
    };
  });

  return { ok: true, sessions };
});

// DELETE /users/me/sessions/:sessionId â€” revoke a specific session for the current user
app.delete('/users/me/sessions/:sessionId', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ sessionId: z.string().min(1) });
  const { sessionId } = paramsSchema.parse(request.params);

  const sessionResult = await db.query<{ id: string }>(
    `
      UPDATE user_sessions
      SET revoked_at = NOW()
      WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
      RETURNING id
    `,
    [sessionId, request.authUser.userId]
  );

  if (sessionResult.rows.length === 0) {
    const existing = await db.query<{ revoked_at: string | null }>(
      `SELECT revoked_at FROM user_sessions WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [sessionId, request.authUser.userId]
    );

    if (existing.rows.length === 0) {
      reply.code(404);
      return { ok: false, error: 'Session not found' };
    }

    reply.code(404);
    return { ok: false, error: 'Session already revoked' };
  }

  await db.query(
    `
      UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, NOW())
      WHERE session_id = $1 AND revoked_at IS NULL
    `,
    [sessionId]
  );

  return { ok: true };
});

// DELETE /users/me/sessions/others â€” revoke all other sessions (not the current one)
app.delete('/users/me/sessions/others', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  let keepSessionId: string | null = request.authUser.sessionId ?? null;

  if (!keepSessionId) {
    const latestResult = await db.query<{ id: string }>(
      `
        SELECT id FROM user_sessions
        WHERE user_id = $1 AND revoked_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [request.authUser.userId]
    );

    keepSessionId = latestResult.rows[0]?.id ?? null;
  }

  if (!keepSessionId) {
    return { ok: true, revokedCount: 0 };
  }

  const revokeResult = await db.query<{ id: string }>(
    `
      UPDATE user_sessions
      SET revoked_at = NOW()
      WHERE user_id = $1 AND revoked_at IS NULL AND id <> $2
      RETURNING id
    `,
    [request.authUser.userId, keepSessionId]
  );

  const revokedSessionIds = revokeResult.rows.map((row) => row.id);

  if (revokedSessionIds.length > 0) {
    await db.query(
      `
        UPDATE refresh_tokens
        SET revoked_at = COALESCE(revoked_at, NOW())
        WHERE user_id = $1
          AND revoked_at IS NULL
          AND session_id = ANY($2::text[])
      `,
      [request.authUser.userId, revokedSessionIds]
    );
  }

  return { ok: true, revokedCount: revokedSessionIds.length };
});

// GET /users/me/personalisation â€” retrieve the current user's feed personalisation preferences
app.get('/users/me/personalisation', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    personalisation_gender_filter: string[];
    personalisation_categories_pref: string;
    personalisation_brands_pref: string;
    personalisation_members_pref: string;
  }>(
    `
      SELECT personalisation_gender_filter, personalisation_categories_pref,
             personalisation_brands_pref, personalisation_members_pref
      FROM users WHERE id = $1 LIMIT 1
    `,
    [request.authUser.userId]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    personalisation: {
      genderFilter: row.personalisation_gender_filter,
      categoriesAndSizesPref: row.personalisation_categories_pref,
      brandsPref: row.personalisation_brands_pref,
      membersPref: row.personalisation_members_pref,
    },
  };
});

// PATCH /users/me/personalisation â€” sync feed personalisation preferences
app.patch('/users/me/personalisation', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    genderFilter: z.array(z.string()).min(0).max(20).optional(),
    categoriesAndSizesPref: z.string().trim().min(1).max(64).optional(),
    brandsPref: z.string().trim().min(1).max(64).optional(),
    membersPref: z.string().trim().min(1).max(64).optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const allowed: Record<string, unknown> = {};
  if (payload.genderFilter !== undefined) allowed.personalisation_gender_filter = payload.genderFilter;
  if (payload.categoriesAndSizesPref !== undefined) allowed.personalisation_categories_pref = payload.categoriesAndSizesPref;
  if (payload.brandsPref !== undefined) allowed.personalisation_brands_pref = payload.brandsPref;
  if (payload.membersPref !== undefined) allowed.personalisation_members_pref = payload.membersPref;

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  const result = await db.query<{
    personalisation_gender_filter: string[];
    personalisation_categories_pref: string;
    personalisation_brands_pref: string;
    personalisation_members_pref: string;
  }>(
    `
      UPDATE users
      SET ${setClauses.join(', ')}, updated_at = NOW()
      WHERE id = $1
      RETURNING personalisation_gender_filter, personalisation_categories_pref,
                personalisation_brands_pref, personalisation_members_pref
    `,
    [request.authUser.userId, ...values]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    personalisation: {
      genderFilter: row.personalisation_gender_filter,
      categoriesAndSizesPref: row.personalisation_categories_pref,
      brandsPref: row.personalisation_brands_pref,
      membersPref: row.personalisation_members_pref,
    },
  };
});

/* â”€â”€ Chat Privacy Sync â”€â”€ */

// GET /users/me/chat-privacy â€” retrieve chat privacy settings
app.get('/users/me/chat-privacy', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    read_receipts_enabled: boolean;
    allow_messages_from: string;
    offers_in_chat_enabled: boolean;
    order_updates_in_chat_enabled: boolean;
  }>(
    `SELECT read_receipts_enabled, allow_messages_from, offers_in_chat_enabled, order_updates_in_chat_enabled FROM users WHERE id = $1`,
    [request.authUser.userId]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    chatPrivacy: {
      readReceiptsEnabled: result.rows[0].read_receipts_enabled,
      allowMessagesFrom: result.rows[0].allow_messages_from,
      offersInChatEnabled: result.rows[0].offers_in_chat_enabled,
      orderUpdatesInChatEnabled: result.rows[0].order_updates_in_chat_enabled,
    },
  };
});

// PATCH /users/me/chat-privacy â€” update chat privacy settings
app.patch('/users/me/chat-privacy', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    readReceiptsEnabled: z.boolean().optional(),
    allowMessagesFrom: z.enum(['everyone', 'following', 'nobody']).optional(),
    offersInChatEnabled: z.boolean().optional(),
    orderUpdatesInChatEnabled: z.boolean().optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const allowed: Record<string, unknown> = {};
  if (payload.readReceiptsEnabled !== undefined) allowed.read_receipts_enabled = payload.readReceiptsEnabled;
  if (payload.allowMessagesFrom !== undefined) allowed.allow_messages_from = payload.allowMessagesFrom;
  if (payload.offersInChatEnabled !== undefined) allowed.offers_in_chat_enabled = payload.offersInChatEnabled;
  if (payload.orderUpdatesInChatEnabled !== undefined) allowed.order_updates_in_chat_enabled = payload.orderUpdatesInChatEnabled;

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  const result = await db.query<{ read_receipts_enabled: boolean; allow_messages_from: string; offers_in_chat_enabled: boolean; order_updates_in_chat_enabled: boolean }>(
    `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $1
     RETURNING read_receipts_enabled, allow_messages_from, offers_in_chat_enabled, order_updates_in_chat_enabled`,
    [request.authUser.userId, ...values]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    chatPrivacy: {
      readReceiptsEnabled: result.rows[0].read_receipts_enabled,
      allowMessagesFrom: result.rows[0].allow_messages_from,
      offersInChatEnabled: result.rows[0].offers_in_chat_enabled,
      orderUpdatesInChatEnabled: result.rows[0].order_updates_in_chat_enabled,
    },
  };
});

/* ── Chat Muted Words (wave 98) ── */

// The viewer's own word list (users.muted_words, migration 417). Receiver-
// side only: a message containing one of these words is never blocked,
// deleted or altered at send — the sender's message is real. The list
// decides what THIS viewer sees: the thread collapses the message behind a
// reveal, the inbox row and the push preview show the neutral line.
// Bounded at the API so the array column can never grow unbounded.
const MUTED_WORDS_LIMIT = 100;
const MUTED_WORD_MAX_LENGTH = 50;

// GET /users/me/muted-words — retrieve the viewer's muted words
app.get('/users/me/muted-words', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{ muted_words: string[] | null }>(
    `SELECT muted_words FROM users WHERE id = $1 LIMIT 1`,
    [request.authUser.userId]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    mutedWords: result.rows[0].muted_words ?? [],
  };
});

// PUT /users/me/muted-words — replace the viewer's muted words.
// Replace-wholesale, not add/remove: the list is small and bounded, the
// client owns the pending edit optimistically, and a whole-list write has
// no per-word idempotency or ordering edge cases. Last write wins across
// devices — the same posture the personalisation filters take.
app.put('/users/me/muted-words', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    words: z.array(z.string().trim().min(1).max(MUTED_WORD_MAX_LENGTH)),
  });

  // Limit checked before the array schema so an over-limit list gets the
  // definite denial code (the client's limit state keys off it) instead of
  // a generic invalid-payload 400.
  const raw = (request.body as { words?: unknown } | null | undefined)?.words;
  if (Array.isArray(raw) && raw.length > MUTED_WORDS_LIMIT) {
    reply.code(400);
    return {
      ok: false,
      error: `You can mute up to ${MUTED_WORDS_LIMIT} words`,
      code: 'MUTED_WORDS_LIMIT',
    };
  }

  const payload = bodySchema.parse(request.body ?? {});

  // Normalise before storing: trim, drop empties, de-duplicate
  // case-insensitively (keeping the first spelling seen), preserve order —
  // the stored list is what the fan-out preview check and the client fold
  // both read, so one canonical shape keeps the two in agreement.
  const seen = new Set<string>();
  const words: string[] = [];
  for (const word of payload.words) {
    const fold = word.toLowerCase();
    if (seen.has(fold)) continue;
    seen.add(fold);
    words.push(word);
  }

  const result = await db.query<{ muted_words: string[] }>(
    `UPDATE users SET muted_words = $2::text[], updated_at = NOW()
     WHERE id = $1
     RETURNING muted_words`,
    [request.authUser.userId, words]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    mutedWords: result.rows[0].muted_words ?? [],
  };
});

/* â”€â”€ Activity Status â”€â”€ */

// PATCH /users/me/activity-status â€” toggle online status visibility
app.patch('/users/me/activity-status', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({ visible: z.boolean() });
  const { visible } = bodySchema.parse(request.body ?? {});
  const userId = request.authUser.userId;

  const previous = await db.query<{ activity_status_visible: boolean }>(
    `SELECT activity_status_visible FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const wasVisible = previous.rows[0]?.activity_status_visible ?? true;

  await db.query(
    `UPDATE users SET activity_status_visible = $2, updated_at = NOW() WHERE id = $1`,
    [userId, visible]
  );

  // Mid-session true→false: live sockets keep heartbeating, so without an
  // explicit teardown the user ghosts online until the Redis TTL expires.
  // Drop every presence record + topic membership and mark the user
  // presence-hidden so heartbeats can't resurrect the record while the
  // flag is off, mark the fallback table offline, and push an offline
  // transition so subscribed peers update immediately.
  if (wasVisible && !visible) {
    await markPresenceHidden(userId);
    try {
      await db.query(
        `UPDATE user_presence SET is_online = FALSE, last_seen_at = NOW(), updated_at = NOW() WHERE user_id = $1`,
        [userId]
      );
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error.message : String(error), userId },
        '[presence] failed to mark user_presence offline on activity-status toggle'
      );
    }
    publishPresenceTransition(userId, false);
  } else if (!wasVisible && visible) {
    // false→true: clear the hidden mark so heartbeats can rebuild the
    // records. If live sockets already hold records, announce the online
    // transition now so peers do not wait for a reconnect.
    await unmarkPresenceHidden(userId);
    if (await isUserOnline(userId)) {
      publishPresenceTransition(userId, true);
    }
  }

  return { ok: true, activityStatusVisible: visible };
});

// GET /users/me/privacy-preferences — hydrate the privacy settings screen.
// The PATCH routes below have written these columns for a while, but the
// screen's mount fetch had no route — every visit rendered the error canvas.
app.get('/users/me/privacy-preferences', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    activity_status_visible: boolean;
    search_visibility: string;
  }>(
    `SELECT activity_status_visible, search_visibility FROM users WHERE id = $1 LIMIT 1`,
    [request.authUser.userId]
  );
  const row = result.rows[0];

  return {
    ok: true,
    privacyPreferences: {
      activityStatusVisible: row?.activity_status_visible ?? true,
      searchVisibility: row?.search_visibility === 'hidden' ? 'hidden' : 'visible',
    },
  };
});

/* â”€â”€ Search Visibility â”€â”€ */

// PATCH /users/me/search-visibility â€” toggle search visibility
app.patch('/users/me/search-visibility', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({ visibility: z.enum(['visible', 'hidden']) });
  const { visibility } = bodySchema.parse(request.body ?? {});

  await db.query(
    `UPDATE users SET search_visibility = $2, updated_at = NOW() WHERE id = $1`,
    [request.authUser.userId, visibility]
  );

  return { ok: true, searchVisibility: visibility };
});

/* â”€â”€ Locale Preferences â”€â”€ */

// PATCH /users/me/locale â€” sync language/currency/region preferences
app.patch('/users/me/locale', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    locale: z.string().trim().min(2).max(10).optional(),
    currencyCode: z.string().trim().length(3).optional(),
    regionCode: z.string().trim().min(2).max(5).optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const allowed: Record<string, unknown> = {};
  if (payload.locale !== undefined) allowed.locale = payload.locale;
  if (payload.currencyCode !== undefined) allowed.currency_code = payload.currencyCode.toUpperCase();
  if (payload.regionCode !== undefined) allowed.region_code = payload.regionCode;

  if (Object.keys(allowed).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(allowed).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(allowed);

  const result = await db.query<{ locale: string | null; currency_code: string; region_code: string | null }>(
    `UPDATE users SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $1
     RETURNING locale, currency_code, region_code`,
    [request.authUser.userId, ...values]
  );

  if (result.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  return {
    ok: true,
    locale: {
      locale: result.rows[0].locale,
      currencyCode: result.rows[0].currency_code,
      regionCode: result.rows[0].region_code,
    },
  };
});

/* â”€â”€ Connected Accounts â”€â”€ */

// GET /users/me/connected-accounts â€” list linked OAuth providers
app.get('/users/me/connected-accounts', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const [result, passwordRow] = await Promise.all([
    db.query<{
      id: string;
      provider: string;
      provider_email: string | null;
      linked_at: string;
      metadata: Record<string, unknown> | null;
    }>(
      `SELECT id, provider, provider_email, linked_at, metadata
       FROM user_connected_accounts
       WHERE user_id = $1 AND unlinked_at IS NULL
       ORDER BY linked_at ASC`,
      [request.authUser.userId]
    ),
    // The client needs to know whether password auth exists — OAuth-only
    // accounts must not be told "Email and password — Active".
    db.query<{ password_hash: string | null }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [request.authUser.userId]
    ),
  ]);

  return {
    ok: true,
    hasPassword: passwordRow.rows[0]?.password_hash != null,
    accounts: result.rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      providerEmail: row.provider_email,
      linkedAt: row.linked_at,
      metadata: row.metadata,
    })),
  };
});

// DELETE /users/me/connected-accounts/:id â€” unlink a connected account
app.delete('/users/me/connected-accounts/:id', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const paramsSchema = z.object({ id: z.string().min(1) });
  const { id } = paramsSchema.parse(request.params);

  // ATO hold: unlinking an auth method is a protected change while a
  // compromise case is active.
  if (await isProtectedChangeHoldActive(request.authUser.userId)) {
    reply.code(423);
    return {
      ok: false,
      error: 'Account recovery is in progress — security changes are temporarily locked',
      code: 'PROTECTED_CHANGE_HELD',
    };
  }

  // Check the user has another auth method (password or another connected account)
  const userResult = await db.query<{ password_hash: string | null }>(
    `SELECT password_hash FROM users WHERE id = $1`,
    [request.authUser.userId]
  );

  if (userResult.rows.length === 0) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  const otherAccountsResult = await db.query(
    `SELECT COUNT(*)::int AS count FROM user_connected_accounts
     WHERE user_id = $1 AND id != $2 AND unlinked_at IS NULL`,
    [request.authUser.userId, id]
  );

  const hasPassword = userResult.rows[0].password_hash != null;
  const hasOtherAccounts = otherAccountsResult.rows[0].count > 0;

  if (!hasPassword && !hasOtherAccounts) {
    reply.code(400);
    return {
      ok: false,
      error: 'Cannot unlink your only authentication method. Set a password first.',
    };
  }

  const result = await db.query(
    `UPDATE user_connected_accounts SET unlinked_at = NOW() WHERE id = $1 AND user_id = $2 AND unlinked_at IS NULL`,
    [id, request.authUser.userId]
  );

  if (result.rowCount === 0) {
    reply.code(404);
    return { ok: false, error: 'Connected account not found' };
  }

  return { ok: true };
});

/* â”€â”€ Email Notification Preferences â”€â”€ */

// GET /users/me/email-preferences â€” retrieve per-category email preferences
app.get('/users/me/email-preferences', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query(
    `SELECT * FROM user_email_preferences WHERE user_id = $1`,
    [request.authUser.userId]
  );

  if (result.rows.length === 0) {
    // Return defaults
    return {
      ok: true,
      preferences: {
        orderUpdates: true,
        messageNotifications: true,
        priceDropAlerts: true,
        newListingsFromFollowing: true,
        auctionAlerts: true,
        marketing: false,
        securityAlerts: true,
        distributionNotices: true,
        corporateActionNotices: true,
      },
    };
  }

  const row = result.rows[0] as Record<string, unknown>;
  return {
    ok: true,
    preferences: {
      orderUpdates: row.order_updates,
      messageNotifications: row.message_notifications,
      priceDropAlerts: row.price_drop_alerts,
      newListingsFromFollowing: row.new_listings_from_following,
      auctionAlerts: row.auction_alerts ?? true,
      marketing: row.marketing,
      securityAlerts: row.security_alerts,
      distributionNotices: row.distribution_notices,
      corporateActionNotices: row.corporate_action_notices,
    },
  };
});

// PUT /users/me/email-preferences â€” update per-category email preferences
app.put('/users/me/email-preferences', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    orderUpdates: z.boolean().optional(),
    messageNotifications: z.boolean().optional(),
    priceDropAlerts: z.boolean().optional(),
    newListingsFromFollowing: z.boolean().optional(),
    auctionAlerts: z.boolean().optional(),
    marketing: z.boolean().optional(),
    securityAlerts: z.boolean().optional(),
    distributionNotices: z.boolean().optional(),
    corporateActionNotices: z.boolean().optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const columns: Record<string, boolean> = {};
  if (payload.orderUpdates !== undefined) columns.order_updates = payload.orderUpdates;
  if (payload.messageNotifications !== undefined) columns.message_notifications = payload.messageNotifications;
  if (payload.priceDropAlerts !== undefined) columns.price_drop_alerts = payload.priceDropAlerts;
  if (payload.newListingsFromFollowing !== undefined) columns.new_listings_from_following = payload.newListingsFromFollowing;
  if (payload.auctionAlerts !== undefined) columns.auction_alerts = payload.auctionAlerts;
  if (payload.marketing !== undefined) columns.marketing = payload.marketing;
  if (payload.securityAlerts !== undefined) columns.security_alerts = payload.securityAlerts;
  if (payload.distributionNotices !== undefined) columns.distribution_notices = payload.distributionNotices;
  if (payload.corporateActionNotices !== undefined) columns.corporate_action_notices = payload.corporateActionNotices;

  if (Object.keys(columns).length === 0) {
    reply.code(400);
    return { ok: false, error: 'No fields provided to update' };
  }

  const setClauses = Object.keys(columns).map((key, idx) => `${key} = $${idx + 2}`);
  const values = Object.values(columns);

  await db.query(
    `INSERT INTO user_email_preferences (user_id, ${Object.keys(columns).join(', ')})
     VALUES ($1, ${values.map((_, idx) => `$${idx + 2}`).join(', ')})
     ON CONFLICT (user_id) DO UPDATE SET ${setClauses.join(', ')}, updated_at = NOW()`,
    [request.authUser.userId, ...values]
  );

  return { ok: true };
});

/* â”€â”€ Annual tax statements: shared UK tax-year picker grammar â”€â”€ */

// The years-with-activity leg caps the picker so a long history never
// produces an unbounded list. The cap truncates to the MOST RECENT years and
// the route states `yearsTruncated` beside the list — the picker may stop,
// but it never silently claims to be the whole history.
const TAX_STATEMENT_YEAR_CAP = 20;

/** Candidate tax years spanning the earliest/latest posted instants, oldest
 *  first; capped to the most recent TAX_STATEMENT_YEAR_CAP years. No rows →
 *  no candidates: an honest empty picker, never a fabricated year. */
function taxYearSpanForPicker(
  earliest: string | Date | null,
  latest: string | Date | null,
): { startYears: number[]; truncated: boolean } {
  if (!earliest || !latest) return { startYears: [], truncated: false };
  const first = currentUkTaxYear(earliest instanceof Date ? earliest : new Date(earliest));
  const last = currentUkTaxYear(latest instanceof Date ? latest : new Date(latest));
  if (last < first) return { startYears: [], truncated: false };
  const all: number[] = [];
  for (let year = first; year <= last; year++) all.push(year);
  const truncated = all.length > TAX_STATEMENT_YEAR_CAP;
  return {
    startYears: truncated ? all.slice(all.length - TAX_STATEMENT_YEAR_CAP) : all,
    truncated,
  };
}

/** One statement over the candidate bounds: which years actually hold a row.
 *  `activityPredicate` is caller-owned SQL evaluated per candidate year with
 *  `yb.start_inclusive` / `yb.end_exclusive` in scope — the SAME ukTaxYearPeriod
 *  instants the statement itself binds, so a year is listed iff the document
 *  for it would contain a row. Params bind [userId, then per candidate year
 *  (startYear, startInclusive, endExclusive)]. Returns tax-year labels
 *  (`"2025-2026"`), newest first. */
async function pickYearsWithActivity(
  db: Pool,
  activityPredicate: string,
  startYears: number[],
  userId: string,
): Promise<string[]> {
  if (startYears.length === 0) return [];
  const values: string[] = [];
  const params: unknown[] = [userId];
  startYears.forEach((startYear, index) => {
    const base = 2 + index * 3;
    values.push(`($${base}::int, $${base + 1}::timestamptz, $${base + 2}::timestamptz)`);
    const period = ukTaxYearPeriod(startYear);
    params.push(startYear, period.startInclusive, period.endExclusive);
  });
  const result = await db.query<{ start_year: string | number }>(
    `SELECT yb.start_year::int AS start_year
     FROM (VALUES ${values.join(', ')}) AS yb(start_year, start_inclusive, end_exclusive)
     WHERE ${activityPredicate}`,
    params,
  );
  return result.rows
    .map((row) => Number(row.start_year))
    .sort((a, b) => b - a)
    .map((startYear) => `${startYear}-${startYear + 1}`);
}

/* â”€â”€ Co-Own Tax Documents â”€â”€ */

// GET /users/me/co-own/tax-documents â€” generate annual tax statement
app.get('/users/me/co-own/tax-documents', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const querySchema = z.object({
    taxYear: z.string().regex(/^\d{4}-\d{4}$/).refine(value=>{const [start,end]=value.split('-').map(Number);return end===start+1;},'Tax year must span one calendar year').optional(),
  });
  const { taxYear } = querySchema.parse(request.query);

  // The statement is labelled as a UK tax year, so the half-open interval is
  // London civil time. Bind explicit instants to avoid inheriting DB/server TZ.
  const startYear=taxYear?Number(taxYear.slice(0,4)):currentUkTaxYear();
  const period=ukTaxYearPeriod(startYear);
  const {startDate,endDate}=period;

  // The settled Co-Own trade tape is the canonical transaction ledger.
  // C9: UK CGT acquisition cost includes fees and disposal proceeds are
  // net of fees — the buyer pays notional + fee, the seller receives
  // notional − fee (same convention the order path's tradeNet math uses),
  // so each leg folds fee_gbp into the right side of the document.
  const buysResult = await db.query<{
    asset_id: string;
    total_gbp_minor: string | number;
    fees_gbp_minor: string | number;
    units: string | number;
    execution_count: string | number;
  }>(
    `SELECT asset_id,
            SUM((notional_gbp + COALESCE(fee_gbp, 0)) * 100)::bigint AS total_gbp_minor,
            SUM(COALESCE(fee_gbp, 0) * 100)::bigint AS fees_gbp_minor,
            SUM(units)::int AS units,
            COUNT(*)::int AS execution_count
     FROM coown_trades
     WHERE buyer_id = $1 AND settlement_status = 'settled' AND created_at >= $2 AND created_at < $3
     GROUP BY asset_id`,
    [request.authUser.userId, period.startInclusive, period.endExclusive]
  );

  const sellsResult = await db.query<{
    asset_id: string;
    total_gbp_minor: string | number;
    fees_gbp_minor: string | number;
    units: string | number;
    execution_count: string | number;
  }>(
    `SELECT asset_id,
            SUM((notional_gbp - COALESCE(fee_gbp, 0)) * 100)::bigint AS total_gbp_minor,
            SUM(COALESCE(fee_gbp, 0) * 100)::bigint AS fees_gbp_minor,
            SUM(units)::int AS units,
            COUNT(*)::int AS execution_count
     FROM coown_trades
     WHERE seller_id = $1 AND settlement_status = 'settled' AND created_at >= $2 AND created_at < $3
     GROUP BY asset_id`,
    [request.authUser.userId, period.startInclusive, period.endExclusive]
  );

  // Get distributions in the tax year. C9: 'reinvest_failed' rows are
  // declared income whose reinvestment leg failed — they belong on the
  // document (as retained-cash-equivalent) rather than vanishing. The
  // per-status breakdown lets the summary surface the failed subset
  // honestly instead of merging it invisibly into the total.
  const distributionsResult = await db.query<{
    asset_id: string;
    status: string;
    total_gbp_minor: string | number;
    count: string | number;
  }>(
    `SELECT asset_id,
            status,
            SUM(amount_gbp_minor)::bigint AS total_gbp_minor,
            COUNT(*)::int AS count
     FROM coown_distributions
     WHERE recipient_user_id = $1 AND status IN ('settled', 'reinvested', 'retained_cash', 'reinvest_failed')
       AND settled_at >= $2 AND settled_at < $3
     GROUP BY asset_id, status`,
    [request.authUser.userId, period.startInclusive, period.endExclusive]
  );

  const distributionsByAsset = new Map<
    string,
    { totalGbpMinor: number; count: number; reinvestFailedGbpMinor: number; reinvestFailedCount: number }
  >();
  let totalReinvestFailedGbpMinor = 0;
  for (const row of distributionsResult.rows) {
    const entry = distributionsByAsset.get(row.asset_id) ?? {
      totalGbpMinor: 0,
      count: 0,
      reinvestFailedGbpMinor: 0,
      reinvestFailedCount: 0,
    };
    const amount = Number(row.total_gbp_minor);
    const count = Number(row.count);
    entry.totalGbpMinor += amount;
    entry.count += count;
    if (row.status === 'reinvest_failed') {
      entry.reinvestFailedGbpMinor += amount;
      entry.reinvestFailedCount += count;
      totalReinvestFailedGbpMinor += amount;
    }
    distributionsByAsset.set(row.asset_id, entry);
  }

  const totalBuys = buysResult.rows.reduce((sum, r) => sum + Number(r.total_gbp_minor), 0);
  const totalPurchaseFees = buysResult.rows.reduce((sum, r) => sum + Number(r.fees_gbp_minor), 0);
  const totalSells = sellsResult.rows.reduce((sum, r) => sum + Number(r.total_gbp_minor), 0);
  const totalSaleFees = sellsResult.rows.reduce((sum, r) => sum + Number(r.fees_gbp_minor), 0);
  const totalDistributions = [...distributionsByAsset.values()].reduce((sum, r) => sum + r.totalGbpMinor, 0);
  const realizedResult = await db.query<{ realized_pnl_gbp_minor: string | number }>(
    `WITH RECURSIVE movements AS (
       -- C9: fee rides each leg — buy cost basis is units×price + fee,
       -- sell proceeds are units×price − fee (the same net the order
       -- path's tradeNet math applies per side).
       SELECT asset_id, created_at, id, 'buy'::text AS side, units::numeric AS units,
              unit_price_gbp::numeric AS price, COALESCE(fee_gbp, 0)::numeric AS fee
       FROM coown_trades WHERE buyer_id = $1 AND settlement_status = 'settled'
       UNION ALL
       SELECT asset_id, created_at, id, 'sell'::text AS side, units::numeric AS units,
              unit_price_gbp::numeric AS price, COALESCE(fee_gbp, 0)::numeric AS fee
       FROM coown_trades WHERE seller_id = $1 AND settlement_status = 'settled'
     ), ordered AS (
       SELECT *, ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY created_at, id, side) AS seq
       FROM movements
     ), cost_walk AS (
       SELECT asset_id, seq, created_at, side, units,
              CASE WHEN side = 'buy' THEN units ELSE -units END AS units_after,
              CASE WHEN side = 'buy' THEN units * price + fee ELSE 0 END AS cost_after,
              0::numeric AS realized_minor
       FROM ordered WHERE seq = 1
       UNION ALL
       SELECT o.asset_id, o.seq, o.created_at, o.side, o.units,
              w.units_after + CASE WHEN o.side = 'buy' THEN o.units ELSE -o.units END,
              CASE WHEN o.side = 'buy' THEN w.cost_after + o.units * o.price + o.fee
                   WHEN w.units_after > 0 THEN w.cost_after - (w.cost_after / w.units_after) * o.units
                   ELSE w.cost_after END,
              CASE WHEN o.side = 'sell' AND w.units_after > 0
                   THEN (o.units * o.price - o.fee - (w.cost_after / w.units_after) * o.units) * 100 ELSE 0 END
       FROM cost_walk w JOIN ordered o ON o.asset_id = w.asset_id AND o.seq = w.seq + 1
     )
     SELECT COALESCE(SUM(realized_minor), 0)::bigint AS realized_pnl_gbp_minor
     FROM cost_walk WHERE side = 'sell' AND created_at >= $2 AND created_at < $3`,
    [request.authUser.userId, period.startInclusive, period.endExclusive],
  );
  const realizedPnl = Number(realizedResult.rows[0]?.realized_pnl_gbp_minor ?? 0);

  // Years with activity: the statement's own picker lists real years instead
  // of asking for free text. The span comes from the bearer's own settled
  // co-own activity (trades as buyer or seller, distributions as recipient —
  // the same statuses the document counts), bounded by the same
  // ukTaxYearPeriod instants the statement binds and capped like the
  // commerce leg's. Co-own legs stay inside this document; the commerce
  // tax-summary route never reads them.
  const coOwnActivityRange = await db.query<{ earliest: string | null; latest: string | null }>(
    `SELECT MIN(legs.ts) AS earliest, MAX(legs.ts) AS latest
     FROM (
       SELECT created_at AS ts FROM coown_trades
       WHERE (buyer_id = $1 OR seller_id = $1) AND settlement_status = 'settled'
       UNION ALL
       SELECT settled_at AS ts FROM coown_distributions
       WHERE recipient_user_id = $1 AND status IN ('settled', 'reinvested', 'retained_cash', 'reinvest_failed')
     ) legs`,
    [request.authUser.userId],
  );
  const coOwnSpan = taxYearSpanForPicker(
    coOwnActivityRange.rows[0]?.earliest ?? null,
    coOwnActivityRange.rows[0]?.latest ?? null,
  );
  const coOwnYears = await pickYearsWithActivity(
    db,
    `(EXISTS (
        SELECT 1 FROM coown_trades
        WHERE (buyer_id = $1 OR seller_id = $1) AND settlement_status = 'settled'
          AND created_at >= yb.start_inclusive AND created_at < yb.end_exclusive
      ) OR EXISTS (
        SELECT 1 FROM coown_distributions
        WHERE recipient_user_id = $1 AND status IN ('settled', 'reinvested', 'retained_cash', 'reinvest_failed')
          AND settled_at >= yb.start_inclusive AND settled_at < yb.end_exclusive
      ))`,
    coOwnSpan.startYears,
    request.authUser.userId,
  );

  return {
    ok: true,
    taxDocument: {
      taxYear: period.taxYear,
      startDate,
      endDate,
      timezone:period.timezone,
      currency: 'GBP',
      years: coOwnYears,
      yearsTruncated: coOwnSpan.truncated,
      summary: {
        totalPurchasesGbpMinor: totalBuys,
        totalSalesGbpMinor: totalSells,
        totalDistributionsGbpMinor: totalDistributions,
        realizedPnlGbpMinor: realizedPnl,
        // C9: fee transparency — purchases are grossed up by the fee the
        // buyer paid, sales are netted by the fee the seller paid, and
        // reinvest_failed distributions surface as their own subtotal.
        totalPurchaseFeesGbpMinor: totalPurchaseFees,
        totalSaleFeesGbpMinor: totalSaleFees,
        totalReinvestFailedGbpMinor,
      },
      purchases: buysResult.rows.map((r) => ({
        assetId: r.asset_id,
        totalGbpMinor: Number(r.total_gbp_minor),
        feesGbpMinor: Number(r.fees_gbp_minor),
        units: Number(r.units),
        executionCount: Number(r.execution_count),
      })),
      sales: sellsResult.rows.map((r) => ({
        assetId: r.asset_id,
        totalGbpMinor: Number(r.total_gbp_minor),
        feesGbpMinor: Number(r.fees_gbp_minor),
        units: Number(r.units),
        executionCount: Number(r.execution_count),
      })),
      distributions: [...distributionsByAsset.entries()].map(([assetId, r]) => ({
        assetId,
        totalGbpMinor: r.totalGbpMinor,
        count: r.count,
        reinvestFailedGbpMinor: r.reinvestFailedGbpMinor,
        reinvestFailedCount: r.reinvestFailedCount,
      })),
      generatedAt: new Date().toISOString(),
    },
  };
});

// GET /users/me/tax-summary â€” the seller's annual money statement (commerce leg).
//
// The co-own document above is the grammar model and stays a separate
// document: co-own legs are NEVER folded in here — different asset class,
// different statement, co-own has its own route. This route aggregates the
// seller's commerce money tape: the same user-owned ledger accounts the
// wallet balances, seller analytics and unified transaction history read,
// over the ukTaxYearPeriod instants (6 April London boundaries, DST-correct),
// in GBP minor units.
//
// Honesty rules (fail-closed, §37.5):
//  - every figure is a SUM over persisted ledger rows; zero rows are an
//    honest zero — the document is then an empty statement, never a
//    fabricated number;
//  - only the bearer's OWN accounts are read (owner_type = 'user',
//    owner_id = bearer). Buyer-side legs (buyer_charge / buyer_refund on
//    buyer_spend) and platform-owned legs (escrow, platform_revenue, the
//    postage/commission credits) never enter this document;
//  - reserve_hold legs are timing moves of money already counted as gross,
//    not income or expense — every figure's filter excludes them;
//  - payout fees come from the persisted statement columns (migration 411,
//    PAYOUT_REQUEST_FEE_STATEMENT). A year whose payout requests all carry
//    no fee statement reports null — unknown — never a fabricated zero;
//  - the document states figures. It is not tax advice and states no
//    thresholds. UK-only framing, matching the co-own document.
app.get('/users/me/tax-summary', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const querySchema = z.object({
    taxYear: z.string().regex(/^\d{4}-\d{4}$/).refine(value=>{const [start,end]=value.split('-').map(Number);return end===start+1;},'Tax year must span one calendar year').optional(),
  });
  const { taxYear } = querySchema.parse(request.query);

  // The statement is labelled as a UK tax year, so the half-open interval is
  // London civil time — the same binding the co-own document uses, never the
  // DB/server clock's own calendar.
  const startYear = taxYear ? Number(taxYear.slice(0, 4)) : currentUkTaxYear();
  const period = ukTaxYearPeriod(startYear);
  const { startDate, endDate } = period;
  const userId = request.authUser.userId;

  // The seller money tape, one statement over the user-owned seller accounts:
  //   gross       — escrow releases credited to seller_payable
  //                 (seller_payable_release, plus the legacy immediate
  //                 seller_payable_credit path);
  //   refunds     — refund debits on seller_payable (post-payout clawbacks
  //                 and seller_payable_recovery), the same filter seller
  //                 analytics nets its figures with;
  //   platformFee — order_payment platform_fee debits on seller_payable;
  //   shipping    — postage/shipping credits and debits on the user's own
  //                 accounts, if and when a rail ever posts them
  //                 seller-side (today the rail's postage legs are
  //                 platform-owned and read as zero — honestly);
  //   payoutsPaid — payout_paid debits on withdrawal_pending: money that
  //                 actually left for the bank this year.
  // amount_gbp is NULL on non-GBP rows, so the GBP framing filters currency.
  const tapeResult = await db.query<{
    gross_gbp_minor: string | number;
    refunds_gbp_minor: string | number;
    platform_fee_gbp_minor: string | number;
    shipping_collected_gbp_minor: string | number;
    shipping_paid_gbp_minor: string | number;
    payouts_paid_gbp_minor: string | number;
  }>(
    `SELECT
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'credit'
           AND le.line_type IN ('seller_payable_release', 'seller_payable_credit')
       ), 0) * 100)::bigint AS gross_gbp_minor,
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'debit'
           AND le.source_type = 'refund'
       ), 0) * 100)::bigint AS refunds_gbp_minor,
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'debit'
           AND le.source_type = 'order_payment'
           AND le.line_type = 'platform_fee'
       ), 0) * 100)::bigint AS platform_fee_gbp_minor,
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'credit'
           AND le.line_type IN ('postage_fee_credit', 'shipping_fee_credit')
       ), 0) * 100)::bigint AS shipping_collected_gbp_minor,
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'debit'
           AND le.line_type IN ('postage_fee_credit', 'shipping_fee_credit')
       ), 0) * 100)::bigint AS shipping_paid_gbp_minor,
       (COALESCE(SUM(le.amount_gbp) FILTER (
         WHERE le.direction = 'debit'
           AND le.line_type = 'payout_paid'
       ), 0) * 100)::bigint AS payouts_paid_gbp_minor
     FROM ledger_entries le
     INNER JOIN ledger_accounts la ON la.id = le.account_id
     WHERE la.owner_type = 'user' AND la.owner_id = $1
       AND la.account_code IN ('seller_payable', 'withdrawal_pending')
       AND le.currency = 'GBP'
       AND le.created_at >= $2 AND le.created_at < $3`,
    [userId, period.startInclusive, period.endExclusive],
  );
  const tape = tapeResult.rows[0];
  const grossSaleProceedsGbpMinor = Number(tape?.gross_gbp_minor ?? 0);
  const refundsNetGbpMinor = Number(tape?.refunds_gbp_minor ?? 0);
  const platformFeesGbpMinor = Number(tape?.platform_fee_gbp_minor ?? 0);
  const shippingFeesCollectedGbpMinor = Number(tape?.shipping_collected_gbp_minor ?? 0);
  const shippingFeesPaidGbpMinor = Number(tape?.shipping_paid_gbp_minor ?? 0);
  const payoutsPaidGbpMinor = Number(tape?.payouts_paid_gbp_minor ?? 0);

  // The payout fee statement (migration 411): the fee is a persisted column,
  // NULL on rows that predate it. A year whose payout requests ALL carry no
  // statement reports null — unknown — so the document never renders a
  // fabricated £0.00 fee it cannot evidence; a partially stated year sums
  // the stated rows and discloses the missing count beside them. Cancelled
  // requests never moved money, so their rows are not this year's tape.
  const payoutResult = await db.query<{
    payout_requests_count: string | number;
    fee_missing_count: string | number;
    fees_gbp_minor: string | number;
  }>(
    `SELECT
       COUNT(*)::int AS payout_requests_count,
       COUNT(*) FILTER (WHERE fee_amount_gbp IS NULL)::int AS fee_missing_count,
       (COALESCE(SUM(fee_amount_gbp) FILTER (WHERE fee_currency = 'GBP'), 0) * 100)::bigint AS fees_gbp_minor
     FROM payout_requests
     WHERE user_id = $1
       AND status <> 'cancelled'
       AND created_at >= $2 AND created_at < $3`,
    [userId, period.startInclusive, period.endExclusive],
  );
  const payoutRow = payoutResult.rows[0];
  const payoutRequestsCount = Number(payoutRow?.payout_requests_count ?? 0);
  const payoutFeeStatementsMissingCount = Number(payoutRow?.fee_missing_count ?? 0);
  const payoutFeesGbpMinor =
    payoutRequestsCount > 0 && payoutFeeStatementsMissingCount === payoutRequestsCount
      ? null
      : Number(payoutRow?.fees_gbp_minor ?? 0);

  // Years with activity — the picker lists real years, not blind text. The
  // span is the bearer's own posted money tape (the same accounts this
  // document reads), the probe reuses the same ukTaxYearPeriod instants, and
  // the cap truncates to the most recent years with the flag stated.
  const activityRange = await db.query<{ earliest: string | null; latest: string | null }>(
    `SELECT MIN(le.created_at) AS earliest, MAX(le.created_at) AS latest
     FROM ledger_entries le
     INNER JOIN ledger_accounts la ON la.id = le.account_id
     WHERE la.owner_type = 'user' AND la.owner_id = $1
       AND la.account_code IN ('seller_payable', 'withdrawal_pending')`,
    [userId],
  );
  const span = taxYearSpanForPicker(
    activityRange.rows[0]?.earliest ?? null,
    activityRange.rows[0]?.latest ?? null,
  );
  const years = await pickYearsWithActivity(
    db,
    `EXISTS (
       SELECT 1 FROM ledger_entries le
       INNER JOIN ledger_accounts la ON la.id = le.account_id
       WHERE la.owner_type = 'user' AND la.owner_id = $1
         AND la.account_code IN ('seller_payable', 'withdrawal_pending')
         AND le.created_at >= yb.start_inclusive AND le.created_at < yb.end_exclusive
     )`,
    span.startYears,
    userId,
  );

  // The stated identity of the document: trading net, in GBP, from the
  // figures above. Payout legs are deliberately NOT folded in — a payout is
  // a movement of gross already counted, and a payout fee is a bank-rail
  // charge stated on its own line; folding either in here would mislabel a
  // movement or a rail cost as a trading figure.
  const netToWalletGbpMinor =
    grossSaleProceedsGbpMinor - refundsNetGbpMinor - platformFeesGbpMinor
    + shippingFeesCollectedGbpMinor - shippingFeesPaidGbpMinor;

  return {
    ok: true,
    taxSummary: {
      taxYear: period.taxYear,
      startDate,
      endDate,
      timezone: period.timezone,
      currency: 'GBP',
      summary: {
        grossSaleProceedsGbpMinor,
        refundsNetGbpMinor,
        platformFeesGbpMinor,
        shippingFeesCollectedGbpMinor,
        shippingFeesPaidGbpMinor,
        // null = no persisted fee statement for this year's payouts: unknown,
        // never a fabricated zero (§37.5).
        payoutFeesGbpMinor,
        payoutFeeStatementsMissingCount,
        payoutRequestsCount,
        payoutsPaidGbpMinor,
        netToWalletGbpMinor,
      },
      years,
      yearsTruncated: span.truncated,
      generatedAt: new Date().toISOString(),
    },
  };
});

// Idempotent follow (POST /users/:userId/follow) â€” creates follow only if absent.
app.post('/users/:userId/follow', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const followerId = request.authUser.userId;

  if (followerId === userId) {
    reply.code(400);
    return { ok: false, error: 'Cannot follow yourself' };
  }

  // Check block state â€” cannot follow if blocked by target
  const blockedByTarget = await readDb.query<{ id: string }>(
    `SELECT id FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2 LIMIT 1`,
    [userId, followerId]
  );
  if ((blockedByTarget.rowCount ?? 0) > 0) {
    reply.code(403);
    return { ok: false, error: 'Cannot follow this user', code: 'BLOCKED_BY_TARGET' };
  }

  const followId = `follow_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO user_follows (id, follower_id, following_id, created_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (follower_id, following_id) DO NOTHING
     RETURNING id`,
    [followId, followerId, userId]
  );

  if ((inserted.rowCount ?? 0) > 0) {
    // Queue a follow notification to the followed user
    try {
      const followerRow = await readDb.query<{ username: string; display_name: string | null; avatar: string | null }>(
        `SELECT username, display_name, avatar FROM users WHERE id = $1 LIMIT 1`,
        [followerId]
      );
      const follower = followerRow.rows[0];
      const followerName = follower?.display_name || follower?.username || 'Someone';
      await queueUserNotification({
        userId,
        title: 'New follower',
        body: `${followerName} started following you`,
        eventType: 'new_follower',
        actorUserId: followerId,
        imageUrl: follower?.avatar ?? undefined,
        payload: { followerId },
        route: { screen: 'UserProfile', params: { userId: followerId } },
        idempotencyKey: `follow_received_${followerId}_${userId}`,
        metadata: { source: 'user_follow' },
      });
    } catch (notifErr) {
      app.log.error({ err: notifErr }, 'Failed to queue new_follower notification');
    }
  }

  return { ok: true, isFollowing: true };
});

// Idempotent unfollow (DELETE /users/:userId/follow) â€” removes follow only if present.
app.delete('/users/:userId/follow', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const followerId = request.authUser.userId;

  await db.query(
    `DELETE FROM user_follows WHERE follower_id = $1 AND following_id = $2`,
    [followerId, userId]
  );

  return { ok: true, isFollowing: false };
});

// Public username → id resolution (GET /users/by-username/:username).
// /u/[username] routes resolve a handle before loading the profile
// aggregate. Case-insensitive via the LOWER(username) index. Public —
// the profile route itself applies privacy/block semantics after.
app.get('/users/by-username/:username', async (request, reply) => {
  const paramsSchema = z.object({ username: z.string().trim().min(1).max(32) });
  const { username } = paramsSchema.parse(request.params);

  const result = await db.query<{ id: string }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [username]
  );
  const user = result.rows[0];
  if (!user) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }
  return { ok: true, user: { id: user.id } };
});

app.get('/users/:userId/profile', async (request, reply) => {
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);

  const viewerUserId = request.authUser?.userId ?? null;

  // â”€â”€ Fetch the target user row with privacy-relevant columns â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const result = await db.query<ProfileUserRow & {
    private_profile: boolean;
    holiday_mode: boolean;
    holiday_mode_until: string | null;
    away_message: string | null;
  }>(
    `
      SELECT
        u.id, u.username, u.email, u.display_name, u.bio, u.location, u.website, u.phone,
        u.avatar, u.cover_photo, u.cover_video, u.role, u.email_verified_at,
        u.two_factor_enabled, u.pronouns, u.is_ai_creator, u.created_at, u.updated_at,
        u.private_profile, u.holiday_mode, u.holiday_mode_until::text, u.away_message
      FROM users u
      WHERE u.id = $1
      LIMIT 1
    `,
    [userId]
  );

  const user = result.rows[0];
  if (!user) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  // â”€â”€ Block state (both directions) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // If the viewer blocked the target, the viewer chose not to see them â€”
  // we still return the profile but with restricted viewer permissions.
  // If the target blocked the viewer, the target's existence is not
  // disclosed to the viewer (404) unless the viewer is a moderator/admin.
  let blockedByViewer = false;
  let blockedByTarget = false;
  let mutedByViewer = false;
  let restrictedByViewer = false;

  if (viewerUserId && viewerUserId !== userId) {
    const blockResult = await readDb.query<{
      viewer_blocked: boolean;
      target_blocked: boolean;
      viewer_muted: boolean;
      viewer_restricted: boolean;
    }>(
      `SELECT
         EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2) AS viewer_blocked,
         EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = $2 AND blocked_id = $1) AS target_blocked,
         EXISTS (
           SELECT 1 FROM user_relationship_states
           WHERE owner_id = $1 AND target_id = $2 AND kind = 'mute'
             AND (expires_at IS NULL OR expires_at > NOW())
         ) AS viewer_muted,
         EXISTS (
           SELECT 1 FROM user_relationship_states
           WHERE owner_id = $1 AND target_id = $2 AND kind = 'restrict'
             AND (expires_at IS NULL OR expires_at > NOW())
         ) AS viewer_restricted`,
      [viewerUserId, userId]
    );
    const blockRow = blockResult.rows[0];
    blockedByViewer = blockRow?.viewer_blocked ?? false;
    blockedByTarget = blockRow?.target_blocked ?? false;
    mutedByViewer = blockRow?.viewer_muted ?? false;
    restrictedByViewer = blockRow?.viewer_restricted ?? false;
  }

  // If the target blocked the viewer, do not disclose the profile.
  // Return 404 â€” existence disclosure is not allowed for blocked viewers.
  if (blockedByTarget) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  // â”€â”€ Determine viewer relationship â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const isSelf = viewerUserId === userId;
  let isFollowing = false;
  if (viewerUserId && !isSelf) {
    const followResult = await readDb.query<{ id: string }>(
      `SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2 LIMIT 1`,
      [viewerUserId, userId]
    );
    isFollowing = (followResult.rowCount ?? 0) > 0;
  }

  // â”€â”€ Privacy policy: private_profile â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // A private profile hides social content (Looks, creations) and detailed
  // stats from non-followers. Identity, shop listings, and basic counts
  // remain visible because they are commerce-obligated (DSA traceability).
  // Self-viewers see everything regardless of the private preference.
  const isPrivate = user.private_profile === true;
  // One predicate, shared with follow-counts / followers / following and the
  // looks routes — see canViewPrivateSocialContent.
  const canViewSocialContent = canViewPrivateSocialContent({ isSelf, privateProfile: isPrivate, isFollowing });
  const canViewShop = true; // Shop is always visible (commerce obligation)

  // â”€â”€ Compute stats â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Active and sold listing counts are commerce-obligated and always visible.
  // Follower/following counts are visible unless the profile is private and
  // the viewer is not following.
  const statsResult = await readDb.query<{
    active_listings: string;
    sold_listings: string;
    published_looks: string;
    followers: string;
    following: string;
    review_count: string;
    avg_rating: string | null;
  }>(
    `SELECT
       (SELECT COUNT(*)::text FROM listings WHERE seller_id = $1 AND status = 'active') AS active_listings,
       (SELECT COUNT(*)::text FROM listings WHERE seller_id = $1 AND status = 'sold') AS sold_listings,
       (SELECT COUNT(*)::text FROM looks WHERE creator_id = $1 AND status = 'published') AS published_looks,
       (SELECT COUNT(*)::text FROM user_follows WHERE following_id = $1) AS followers,
       (SELECT COUNT(*)::text FROM user_follows WHERE follower_id = $1) AS following,
       (SELECT COUNT(*)::text FROM order_reviews WHERE seller_id = $1) AS review_count,
       (SELECT AVG(rating)::numeric(3,2) FROM order_reviews WHERE seller_id = $1) AS avg_rating`,
    [userId]
  );

  const statsRow = statsResult.rows[0];
  const activeListingCount = Number(statsRow?.active_listings ?? '0');
  const soldListingCount = Number(statsRow?.sold_listings ?? '0');
  const publishedLookCount = canViewSocialContent
    ? Number(statsRow?.published_looks ?? '0')
    : 0;
  const followerCount = canViewSocialContent
    ? Number(statsRow?.followers ?? '0')
    : 0;
  const followingCount = canViewSocialContent
    ? Number(statsRow?.following ?? '0')
    : 0;
  const reviewCount = Number(statsRow?.review_count ?? '0');
  const ratingAverage = statsRow?.avg_rating ? Number(statsRow.avg_rating) : null;

  // â”€â”€ Trust evidence (fail-closed) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Only active, non-expired evidence rows produce verification flags.
  // No evidence â†’ undefined (not false, to distinguish "not checked" from
  // "checked and failed"). The frontend renders nothing for undefined.
  let identityVerified = false;
  let sellerVerified = false;
  // DSA Article 30 trader classification â€” projected from compliance records.
  // This is a legally required disclosure: buyers must know whether they are
  // transacting with a trader (business) or a non-trader (private individual).
  // The classification is derived from user_compliance_profiles.kyc_status
  // and the trader_type field, not from self-attestation.
  let traderClassification: 'trader' | 'non_trader' | null = null;
  let traderLegalName: string | null = null;
  let traderContactEmail: string | null = null;
  let traderRegistrationNumber: string | null = null;
  let traderAddress: string | null = null;
  let traderVatNumber: string | null = null;

  if (canViewShop) {
    const evidenceResult = await readDb.query<{ code: string }>(
      `SELECT code FROM seller_trust_evidence
       WHERE seller_id = $1 AND state = 'active'
         AND (expires_at IS NULL OR expires_at > NOW())`,
      [userId]
    );
    for (const row of evidenceResult.rows) {
      if (row.code === 'identity_checked') identityVerified = true;
      if (row.code === 'trader_verified' || row.code === 'top_rated') sellerVerified = true;
    }

    // â”€â”€ DSA Article 30: Trader disclosure from compliance records â”€â”€â”€â”€â”€â”€
    // Only traders (verified businesses) have their legal details disclosed.
    // Non-traders (private individuals) are classified as such without
    // exposing any personal details. The classification is authoritative â€”
    // derived from KYC verification, not self-attestation.
    const complianceResult = await readDb.query<{
      trader_type: string | null;
      kyc_status: string;
      legal_name: string | null;
      contact_email: string | null;
      registration_number: string | null;
      business_address: string | null;
      vat_number: string | null;
    }>(
      `SELECT trader_type, kyc_status, legal_name, contact_email,
              registration_number, business_address, vat_number
       FROM user_compliance_profiles
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId]
    );
    const compliance = complianceResult.rows[0];
    if (compliance) {
      // A user is classified as a trader when:
      // 1. trader_type is explicitly 'business'/'trader', OR
      // 2. KYC status is 'verified' and trader_type is not 'private'.
      if (compliance.trader_type === 'business' || compliance.trader_type === 'trader') {
        traderClassification = 'trader';
        // Only disclose legal details for verified traders.
        if (compliance.kyc_status === 'verified') {
          traderLegalName = compliance.legal_name;
          traderContactEmail = compliance.contact_email;
          traderRegistrationNumber = compliance.registration_number;
          traderAddress = compliance.business_address;
          traderVatNumber = compliance.vat_number;
        }
      } else if (compliance.trader_type === 'private' || compliance.trader_type === 'individual') {
        traderClassification = 'non_trader';
      }
    }
  }

  // â”€â”€ Can message? â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Can message if: authenticated, not self, not blocked by viewer, and
  // not blocked by target (already returned 404 above if blocked by target).
  const canMessage = Boolean(
    viewerUserId &&
    !isSelf &&
    !blockedByViewer &&
    !blockedByTarget
  );

  // â”€â”€ Build the public profile payload â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const publicUser = toPublicProfilePayload({
    ...user,
    identity_verified: identityVerified,
    seller_verified: sellerVerified,
  });

  return {
    ok: true,
    user: publicUser,
    stats: {
      activeListingCount,
      soldListingCount,
      publishedLookCount,
      followerCount,
      followingCount,
      reviewCount,
      ratingAverage,
    },
    viewer: {
      isSelf,
      isFollowing,
      isBlocked: blockedByViewer,
      isBlockedByTarget: blockedByTarget,
      // Graduated moderation: mute/restrict are silent — they never change
      // profile visibility (that 404 semantics belongs to block only).
      isMuted: mutedByViewer,
      isRestricted: restrictedByViewer,
      canMessage,
      canViewSocialContent,
      canViewShop,
    },
    // â”€â”€ DSA Article 30: Trader disclosure â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Legally required disclosure of trader status. 'trader' = business,
    // 'non_trader' = private individual. Legal details are only disclosed
    // for verified traders. Null when no compliance record exists.
    trader: traderClassification
      ? {
          classification: traderClassification,
          legalName: traderLegalName,
          contactEmail: traderContactEmail,
          registrationNumber: traderRegistrationNumber,
          address: traderAddress,
          vatNumber: traderVatNumber,
        }
      : undefined,
    // Authoritative away state â€” only present when holiday mode is on.
    // The frontend uses this to show the away banner with the seller's
    // message and, when set, the real return date. Present only while the
    // seller is effectively away — a published return date that has passed
    // already expired the state (lib/sellerAway.ts).
    away: isEffectivelyAway(user.holiday_mode, user.holiday_mode_until)
      ? {
          holidayMode: true,
          awayMessage: user.away_message ?? null,
          // Seller-declared return instant — surfaced so buyers see a real
          // "back on" date, never a fabricated one. A past date already
          // expired the away state above, so this is always future.
          holidayModeUntil: user.holiday_mode_until
            ? new Date(user.holiday_mode_until).toISOString()
            : null,
        }
      : undefined,
    // â”€â”€ Storefront summary (published only) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Included when the seller has a published storefront. Draft/paused
    // storefronts are owner-only and never appear in the public projection.
    // The summary contains the announcement, section titles, and featured
    // listing IDs â€” enough for the profile to render the shop module
    // without a separate /storefronts/:sellerId call.
    ...(canViewShop ? await loadStorefrontSummary(readDb, userId) : {}),
  };
});

// â”€â”€ Follow counts + follower/following lists â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// Helper: load a published storefront summary for the public profile aggregate.
// Returns an empty object when no published storefront exists, so the spread
// in the aggregate return is a no-op.
async function loadStorefrontSummary(
  readDb: Pool,
  sellerId: string
): Promise<{ storefront?: { announcement: string | null; policies: { shipping: string | null; returns: string | null; additional: string | null }; sections: { kind: string; title: string; sortOrder: number }[]; featuredListingIds: string[] } }> {
  const sfResult = await readDb.query<{ id: string; announcement: string | null; policies: unknown }>(
    `SELECT id, announcement, policies FROM storefronts
     WHERE seller_id = $1 AND status = 'published' LIMIT 1`,
    [sellerId]
  );
  if (!sfResult.rowCount) return {};

  const sf = sfResult.rows[0];
  const sectionsResult = await readDb.query<{ kind: string; title: string; sort_order: number }>(
    `SELECT kind, title, sort_order FROM storefront_sections
     WHERE storefront_id = $1 ORDER BY sort_order ASC`,
    [sf.id]
  );
  const featuredResult = await readDb.query<{ listing_id: string }>(
    `SELECT listing_id FROM storefront_featured_listings
     WHERE storefront_id = $1 ORDER BY rank ASC`,
    [sf.id]
  );

  return {
    storefront: {
      announcement: sf.announcement,
      policies: normalizeStorefrontPolicies(sf.policies),
      sections: sectionsResult.rows.map((s) => ({
        kind: s.kind,
        title: s.title,
        sortOrder: s.sort_order,
      })),
      featuredListingIds: featuredResult.rows.map((r) => r.listing_id),
    },
  };
}

app.get('/users/:userId/follow-counts', async (request, reply) => {
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);

  // Privacy gate — a private profile's follow graph is hidden from
  // non-followers (one predicate with the profile aggregate). The gated
  // projection zeroes both counts, mirroring the aggregate's gated stats:
  // the same shape a genuinely empty profile returns, so the gate discloses
  // nothing beyond what the aggregate already withholds.
  const gate = await loadSocialPrivacyGate(readDb, userId, request.authUser?.userId ?? null);
  if (!gate.canViewSocialContent) {
    return { ok: true, followerCount: 0, followingCount: 0 };
  }

  const result = await readDb.query<{ followers: string; following: string }>(
    `SELECT
       (SELECT COUNT(*)::text FROM user_follows WHERE following_id = $1) AS followers,
       (SELECT COUNT(*)::text FROM user_follows WHERE follower_id = $1) AS following`,
    [userId]
  );

  return {
    ok: true,
    followerCount: Number(result.rows[0]?.followers ?? '0'),
    followingCount: Number(result.rows[0]?.following ?? '0'),
  };
});

app.get('/users/:userId/followers', async (request, reply) => {
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(40),
    cursor: z.string().optional(),
  });
  const { userId } = paramsSchema.parse(request.params);
  const { limit, cursor } = querySchema.parse(request.query ?? {});

  const viewerUserId = request.authUser?.userId ?? null;

  // Privacy gate — a private profile's follower roster is hidden from
  // non-followers (one predicate with the profile aggregate). The gated
  // projection is the empty-roster shape, not an error: the gate is
  // disclosed through the aggregate's viewer block, not a status code.
  const gate = await loadSocialPrivacyGate(readDb, userId, viewerUserId);
  if (!gate.canViewSocialContent) {
    return { items: [], nextCursor: null };
  }

  const conditions: string[] = ['f.following_id = $1'];
  const args: unknown[] = [userId];
  if (cursor) {
    conditions.push(`f.created_at < $${args.length + 1}`);
    args.push(cursor);
  }
  const fetchLimit = limit + 1;

  const result = await readDb.query<{
    id: string;
    username: string;
    display_name: string | null;
    avatar: string | null;
    created_at: string;
  }>(
    `SELECT u.id, u.username, u.display_name, u.avatar, f.created_at
     FROM user_follows f
     JOIN users u ON u.id = f.follower_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY f.created_at DESC
     LIMIT $${args.length + 1}`,
    [...args, fetchLimit]
  );

  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const nextCursor = hasMore && rows.length > 0 ? rows[rows.length - 1].created_at : null;

  // Resolve isFollowing for the authenticated viewer so the client can
  // derive FollowButton state from server data instead of mutation vars.
  let followingSet = new Set<string>();
  if (viewerUserId && rows.length > 0) {
    const followingResult = await readDb.query<{ following_id: string }>(
      `SELECT following_id FROM user_follows WHERE follower_id = $1 AND following_id = ANY($2::text[])`,
      [viewerUserId, rows.map((r) => r.id)]
    );
    followingSet = new Set(followingResult.rows.map((r) => r.following_id));
  }

  return {
    items: rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatar: row.avatar,
      isFollowing: followingSet.has(row.id),
    })),
    nextCursor,
  };
});

app.get('/users/:userId/following', async (request, reply) => {
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const querySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(40),
    cursor: z.string().optional(),
  });
  const { userId } = paramsSchema.parse(request.params);
  const { limit, cursor } = querySchema.parse(request.query ?? {});

  const viewerUserId = request.authUser?.userId ?? null;

  // Privacy gate — a private profile's following roster is hidden from
  // non-followers (one predicate with the profile aggregate). The gated
  // projection is the empty-roster shape, not an error.
  const gate = await loadSocialPrivacyGate(readDb, userId, viewerUserId);
  if (!gate.canViewSocialContent) {
    return { items: [], nextCursor: null };
  }

  const conditions: string[] = ['f.follower_id = $1'];
  const args: unknown[] = [userId];
  if (cursor) {
    conditions.push(`f.created_at < $${args.length + 1}`);
    args.push(cursor);
  }
  const fetchLimit = limit + 1;

  const result = await readDb.query<{
    id: string;
    username: string;
    display_name: string | null;
    avatar: string | null;
    created_at: string;
  }>(
    `SELECT u.id, u.username, u.display_name, u.avatar, f.created_at
     FROM user_follows f
     JOIN users u ON u.id = f.following_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY f.created_at DESC
     LIMIT $${args.length + 1}`,
    [...args, fetchLimit]
  );

  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const nextCursor = hasMore && rows.length > 0 ? rows[rows.length - 1].created_at : null;

  // Resolve isFollowing for the authenticated viewer so the client can
  // derive FollowButton state from server data instead of mutation vars.
  let followingSet = new Set<string>();
  if (viewerUserId && rows.length > 0) {
    const followingResult = await readDb.query<{ following_id: string }>(
      `SELECT following_id FROM user_follows WHERE follower_id = $1 AND following_id = ANY($2::text[])`,
      [viewerUserId, rows.map((r) => r.id)]
    );
    followingSet = new Set(followingResult.rows.map((r) => r.following_id));
  }

  return {
    items: rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatar: row.avatar,
      isFollowing: followingSet.has(row.id),
    })),
    nextCursor,
  };
});

// â”€â”€ Block / unblock â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

app.post('/users/:userId/block', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const bodySchema = z.object({
    reason: z.string().max(500).optional(),
  });
  const { userId } = paramsSchema.parse(request.params);
  const body = bodySchema.parse(request.body ?? {});
  const blockerId = request.authUser.userId;

  if (blockerId === userId) {
    reply.code(400);
    return { ok: false, error: 'Cannot block yourself' };
  }

  const blockId = `block_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const inserted = await db.query<{
    id: string; created_at: string; reason: string | null;
  }>(
    `INSERT INTO user_blocks (id, blocker_id, blocked_id, reason, created_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET reason = EXCLUDED.reason
     RETURNING id, created_at::text, reason`,
    [blockId, blockerId, userId, body.reason ?? null]
  );

  // Remove any follow relationship in either direction
  await db.query(
    `DELETE FROM user_follows WHERE (follower_id = $1 AND following_id = $2) OR (follower_id = $2 AND following_id = $1)`,
    [blockerId, userId]
  );

  const row = inserted.rows[0];
  return {
    ok: true,
    isBlocked: true,
    block: {
      userId,
      blockedAt: row.created_at,
      reason: row.reason,
    },
  };
});

app.post('/users/:userId/unblock', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const blockerId = request.authUser.userId;

  await db.query(
    `DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`,
    [blockerId, userId]
  );

  return { ok: true, isBlocked: false };
});

app.delete('/users/me/blocked-users/:userId', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const blockerId = request.authUser.userId;

  await db.query(
    `DELETE FROM user_blocks WHERE blocker_id = $1 AND blocked_id = $2`,
    [blockerId, userId]
  );

  return { ok: true, isBlocked: false };
});

app.get('/users/me/blocked-users', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const blockerId = request.authUser.userId;

  const result = await readDb.query<{
    user_id: string;
    username: string;
    display_name: string | null;
    avatar: string | null;
    created_at: string;
    reason: string | null;
  }>(
    `SELECT
       ub.blocked_id AS user_id,
       u.username,
       u.display_name,
       u.avatar,
       ub.created_at::text,
       ub.reason
     FROM user_blocks ub
     INNER JOIN users u ON u.id = ub.blocked_id
     WHERE ub.blocker_id = $1
     ORDER BY ub.created_at DESC`,
    [blockerId]
  );

  return {
    ok: true,
    items: result.rows.map((row) => ({
      userId: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar,
      blockedAt: row.created_at,
      reason: row.reason,
    })),
  };
});

// ── Mute / unmute (graduated moderation ladder) ──────────────────────
// Silent moderation between filter and block. Mute suppresses message
// notifications from the target; the target is never told.

app.post('/users/:userId/mute', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const ownerId = request.authUser.userId;

  if (ownerId === userId) {
    reply.code(400);
    return { ok: false, error: 'Cannot mute yourself' };
  }

  const stateId = `rel_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  await db.query(
    `INSERT INTO user_relationship_states (id, owner_id, target_id, kind, created_at)
     VALUES ($1, $2, $3, 'mute', NOW())
     ON CONFLICT (owner_id, target_id, kind) DO NOTHING`,
    [stateId, ownerId, userId]
  );

  return { ok: true, muted: true };
});

app.delete('/users/:userId/mute', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const ownerId = request.authUser.userId;

  await db.query(
    `DELETE FROM user_relationship_states
     WHERE owner_id = $1 AND target_id = $2 AND kind = 'mute'`,
    [ownerId, userId]
  );

  return { ok: true, muted: false };
});

app.get('/users/me/muted-users', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const ownerId = request.authUser.userId;

  const result = await readDb.query<{
    user_id: string;
    username: string;
    display_name: string | null;
    avatar: string | null;
    created_at: string;
  }>(
    `SELECT
       urs.target_id AS user_id,
       u.username,
       u.display_name,
       u.avatar,
       urs.created_at::text
     FROM user_relationship_states urs
     INNER JOIN users u ON u.id = urs.target_id
     WHERE urs.owner_id = $1 AND urs.kind = 'mute'
     ORDER BY urs.created_at DESC`,
    [ownerId]
  );

  return {
    ok: true,
    users: result.rows.map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar,
      mutedAt: row.created_at,
    })),
  };
});

// ── Restrict / unrestrict (graduated moderation ladder) ─────────────
// Restricted users' DMs land in the owner's message requests, and they
// receive no read receipts or typing indicators back. Unlike block, the
// profile stays visible and no existence disclosure is made.

app.post('/users/:userId/restrict', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const ownerId = request.authUser.userId;

  if (ownerId === userId) {
    reply.code(400);
    return { ok: false, error: 'Cannot restrict yourself' };
  }

  const stateId = `rel_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  await db.query(
    `INSERT INTO user_relationship_states (id, owner_id, target_id, kind, created_at)
     VALUES ($1, $2, $3, 'restrict', NOW())
     ON CONFLICT (owner_id, target_id, kind) DO NOTHING`,
    [stateId, ownerId, userId]
  );

  // Move any shared DM threads into the owner's requests inbox so the
  // restricted user's messages stop landing in the main inbox. Only
  // 'accepted' rows are touched — pending/declined states stay as-is.
  await db.query(
    `UPDATE chat_conversation_user_state cus
     SET request_status = 'pending', updated_at = NOW()
     WHERE cus.user_id = $1
       AND cus.request_status = 'accepted'
       AND EXISTS (
         SELECT 1
         FROM chat_conversations c
         INNER JOIN chat_members cm
           ON cm.conversation_id = c.id AND cm.user_id = $2
         WHERE c.id = cus.conversation_id
           AND c.type = 'dm'
       )`,
    [ownerId, userId]
  );

  return { ok: true, restricted: true };
});

app.delete('/users/:userId/restrict', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const { userId } = paramsSchema.parse(request.params);
  const ownerId = request.authUser.userId;

  await db.query(
    `DELETE FROM user_relationship_states
     WHERE owner_id = $1 AND target_id = $2 AND kind = 'restrict'`,
    [ownerId, userId]
  );

  // Restore shared DM threads to the inbox when the owner's DM privacy
  // gate would have accepted the sender anyway (mirrors the
  // allow_messages_from evaluation in DM creation). Threads that would
  // still be gated ('nobody', or 'following' without a follow edge) stay
  // in requests.
  const privacyResult = await db.query<{ allow_messages_from: string }>(
    `SELECT allow_messages_from FROM users WHERE id = $1 LIMIT 1`,
    [ownerId]
  );
  const allowMessagesFrom = privacyResult.rows[0]?.allow_messages_from ?? 'everyone';
  let restoreAccepted = allowMessagesFrom === 'everyone';
  if (!restoreAccepted && allowMessagesFrom === 'following') {
    const followResult = await db.query<{ id: string }>(
      `SELECT id FROM user_follows
       WHERE follower_id = $1 AND following_id = $2 LIMIT 1`,
      [ownerId, userId]
    );
    restoreAccepted = Boolean(followResult.rowCount);
  }
  if (restoreAccepted) {
    await db.query(
      `UPDATE chat_conversation_user_state cus
       SET request_status = 'accepted', updated_at = NOW()
       WHERE cus.user_id = $1
         AND cus.request_status = 'pending'
         AND EXISTS (
           SELECT 1
           FROM chat_conversations c
           INNER JOIN chat_members cm
             ON cm.conversation_id = c.id AND cm.user_id = $2
           WHERE c.id = cus.conversation_id
             AND c.type = 'dm'
         )`,
      [ownerId, userId]
    );
  }

  return { ok: true, restricted: false };
});

app.get('/users/me/restricted-users', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const ownerId = request.authUser.userId;

  const result = await readDb.query<{
    user_id: string;
    username: string;
    display_name: string | null;
    avatar: string | null;
    created_at: string;
  }>(
    `SELECT
       urs.target_id AS user_id,
       u.username,
       u.display_name,
       u.avatar,
       urs.created_at::text
     FROM user_relationship_states urs
     INNER JOIN users u ON u.id = urs.target_id
     WHERE urs.owner_id = $1 AND urs.kind = 'restrict'
     ORDER BY urs.created_at DESC`,
    [ownerId]
  );

  return {
    ok: true,
    users: result.rows.map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar,
      restrictedAt: row.created_at,
    })),
  };
});

// â”€â”€ Report user â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

app.post('/users/:userId/report', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const paramsSchema = z.object({ userId: z.string().min(2) });
  const bodySchema = z.object({
    reason: z.enum([
      'spam', 'inappropriate', 'counterfeit', 'unresponsive', 'harassment',
      'off_platform', 'hate_speech', 'prohibited', 'scam', 'misinformation',
      'privacy', 'impersonation', 'minor_safety', 'other',
    ]),
    details: z.string().min(1).max(2000).optional(),
    // Client-supplied dedupe key (migration 294): a retried submission
    // resolves the original report row instead of double-filing.
    idempotencyKey: z.string().min(2).max(200).optional(),
    // Native attaches uploaded evidence URIs — user_reports has no
    // evidence column, so they fold into details below (visible to ops)
    // rather than being silently stripped. Same convention as chat
    // conversation reports.
    evidence_uris: z.array(z.string().trim().min(1).max(2000)).max(6).optional(),
  });
  const { userId } = paramsSchema.parse(request.params);
  const body = bodySchema.parse(request.body ?? {});
  const reporterId = request.authUser.userId;

  if (reporterId === userId) {
    reply.code(400);
    return { ok: false, error: 'Cannot report yourself' };
  }

  // Fetch the reported subject for the notice snapshot. The report insert
  // would FK-fail on a missing user anyway; an explicit lookup returns a
  // clean 404 and gives the notice a real subject snapshot.
  const subjectResult = await db.query<{ username: string; display_name: string | null }>(
    `SELECT username, display_name FROM users WHERE id = $1 LIMIT 1`,
    [userId]
  );
  const subject = subjectResult.rows[0];
  if (!subject) {
    reply.code(404);
    return { ok: false, error: 'User not found' };
  }

  const reportId = `report_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  // Evidence URIs ride details (no dedicated column) — appended as
  // labeled lines so ops can open them; capped so a long user note plus
  // URIs can't fail the write.
  const detailsWithEvidence =
    [
      body.details ?? '',
      ...(body.evidence_uris ?? []).map((u) => `Evidence: ${u}`),
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 2000) || null;
  const { reportId: effectiveReportId, noticeId } = await recordConsumerReport(db, {
    kind: 'user',
    reportId,
    reporterId,
    subjectId: userId,
    reason: body.reason,
    details: detailsWithEvidence,
    idempotencyKey: body.idempotencyKey ?? null,
    subjectSnapshot: { username: subject.username, displayName: subject.display_name },
  });

  reply.code(201);
  return { ok: true, reportId: effectiveReportId, noticeId };
});

// ── Reporter-visible report status ────────────────────────────────────
// recordConsumerReport keys each safety notice as `<kind>_report:<reportId>`
// so this union can join the three consumer report tables onto the notice
// and its latest case/decision state without a schema change.

app.get('/users/me/reports', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }
  const reporterId = request.authUser.userId;

  const result = await readDb.query<{
    report_id: string;
    kind: 'user' | 'listing' | 'conversation';
    reason: string;
    report_status: string;
    subject_id: string;
    created_at: string;
    notice_id: string | null;
    notice_acknowledgement: string | null;
    case_id: string | null;
    case_status: string | null;
    outcome: string | null;
  }>(
    `
      SELECT
        reports.report_id,
        reports.kind,
        reports.reason,
        reports.report_status,
        reports.subject_id,
        reports.created_at,
        sn.id AS notice_id,
        sn.acknowledgement_state AS notice_acknowledgement,
        caseinfo.case_id,
        caseinfo.case_status,
        caseinfo.outcome
      FROM (
        SELECT ur.id AS report_id, 'user'::text AS kind, ur.reason,
               ur.status AS report_status, ur.reported_id AS subject_id,
               ur.created_at::text AS created_at
        FROM user_reports ur WHERE ur.reporter_id = $1
        UNION ALL
        SELECT lr.id, 'listing', lr.reason, lr.status, lr.listing_id,
               lr.created_at::text
        FROM listing_reports lr WHERE lr.reporter_id = $1
        UNION ALL
        SELECT cr.id, 'conversation', cr.reason, cr.status, cr.conversation_id,
               cr.created_at::text
        FROM conversation_reports cr WHERE cr.reporter_user_id = $1
      ) reports
      LEFT JOIN safety_notices sn
        ON sn.reporter_id = $1
       AND sn.idempotency_key = reports.kind || '_report:' || reports.report_id
      LEFT JOIN LATERAL (
        SELECT sc.id AS case_id, sc.status AS case_status,
               (SELECT sd.decision FROM safety_decisions sd
                 WHERE sd.case_id = sc.id
                 ORDER BY sd.decided_at DESC LIMIT 1) AS outcome
        FROM safety_cases sc
        WHERE sc.notice_id = sn.id
        ORDER BY sc.created_at DESC
        LIMIT 1
      ) caseinfo ON TRUE
      ORDER BY reports.created_at DESC
      LIMIT 200
    `,
    [reporterId]
  );

  return {
    ok: true,
    reports: result.rows.map((row) => ({
      reportId: row.report_id,
      kind: row.kind,
      reason: row.reason,
      subjectId: row.subject_id,
      status: row.report_status,
      noticeId: row.notice_id,
      noticeAcknowledgement: row.notice_acknowledgement,
      caseId: row.case_id,
      caseStatus: row.case_status,
      outcome: row.outcome,
      createdAt: row.created_at,
    })),
  };
});

app.get('/users/search', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const querySchema = z.object({
    q: z.string().trim().min(2).max(50),
    limit: z.coerce.number().int().min(1).max(20).default(20),
    cursor: z.string().optional(),
  });
  const { q, limit, cursor } = querySchema.parse(request.query ?? {});

  const seek = decodeUserSearchCursor(cursor);

  // The match tier is computed once per candidate row and then used twice — as
  // the ordering and as the seek key. Writing it in both places is the only way
  // the next page can resume exactly where this one ended.
  const result = await db.query<{ id: string; username: string; display_name: string | null; avatar: string | null; is_following: boolean; match_tier: number }>(
    `
      WITH params AS (SELECT $1::text AS q),
      matched AS (
        SELECT
          u.id,
          u.username,
          u.display_name,
          u.avatar,
          CASE
            WHEN LOWER(u.username) = LOWER(params.q) THEN 1
            WHEN LOWER(u.username) LIKE LOWER(params.q) || '%' THEN 2
            WHEN LOWER(u.display_name) LIKE LOWER(params.q) || '%' THEN 3
            WHEN LOWER(u.username) LIKE '%' || LOWER(params.q) || '%' THEN 4
            ELSE 5
          END AS match_tier
        FROM users u, params
        WHERE u.id <> $2
          AND u.id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = $2)
          AND u.is_erased = FALSE
          AND u.deleted_at IS NULL
          AND u.search_visibility = 'visible'
          AND (u.username ILIKE '%' || params.q || '%' OR u.display_name ILIKE '%' || params.q || '%')
      )
      SELECT
        m.id,
        m.username,
        m.display_name,
        m.avatar,
        m.match_tier,
        EXISTS (
          SELECT 1 FROM user_follows f
          WHERE f.follower_id = $2 AND f.following_id = m.id
        ) AS is_following
      FROM matched m
      WHERE ($3::text IS NULL OR (m.match_tier, m.username) > ($4::int, $3::text))
      ORDER BY m.match_tier ASC, m.username ASC
      LIMIT $5
    `,
    [q, request.authUser.userId, seek ? seek.username : null, seek ? seek.tier : null, limit + 1]
  );

  // The extra row is asked for so "is there another page" is a finding rather
  // than an inference from a full page, and it is never serialised.
  const hasMore = result.rows.length > limit;
  const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
  const lastRow = rows[rows.length - 1];

  return {
    ok: true,
    items: rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatar: row.avatar,
      isFollowing: row.is_following,
    })),
    nextCursor: hasMore && lastRow ? encodeUserSearchCursor(lastRow) : null,
  };
});

app.get('/users/me/consent', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const result = await db.query<{
    personalised_ads: boolean;
    recommendation_personalisation: boolean;
    partner_sharing: boolean;
    analytics_opt_out: boolean;
    updated_at: string;
  }>(
    `SELECT personalised_ads, recommendation_personalisation,
            partner_sharing, analytics_opt_out, updated_at
     FROM user_privacy_consents WHERE user_id = $1 LIMIT 1`,
    [request.authUser.userId]
  );

  const row = result.rows[0];
  if (!row) {
    return {
      ok: true,
      consent: {
        personalisedAds: false,
        recommendationPersonalisation: true,
        partnerSharing: false,
        analyticsOptOut: false,
        updatedAt: null,
      },
    };
  }

  return {
    ok: true,
    consent: {
      personalisedAds: row.personalised_ads,
      recommendationPersonalisation: row.recommendation_personalisation,
      partnerSharing: row.partner_sharing,
      analyticsOptOut: row.analytics_opt_out,
      updatedAt: row.updated_at,
    },
  };
});

app.patch('/users/me/consent', async (request, reply) => {
  if (!request.authUser) {
    reply.code(401);
    return { ok: false, error: 'Unauthorized' };
  }

  const bodySchema = z.object({
    personalisedAds: z.boolean().optional(),
    recommendationPersonalisation: z.boolean().optional(),
    partnerSharing: z.boolean().optional(),
    analyticsOptOut: z.boolean().optional(),
  });

  const payload = bodySchema.parse(request.body ?? {});

  const result = await db.query<{
    personalised_ads: boolean;
    recommendation_personalisation: boolean;
    partner_sharing: boolean;
    analytics_opt_out: boolean;
    updated_at: string;
  }>(
    `INSERT INTO user_privacy_consents (
       user_id, personalised_ads, recommendation_personalisation,
       partner_sharing, analytics_opt_out, consented_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       personalised_ads = EXCLUDED.personalised_ads,
       recommendation_personalisation = EXCLUDED.recommendation_personalisation,
       partner_sharing = EXCLUDED.partner_sharing,
       analytics_opt_out = EXCLUDED.analytics_opt_out,
       updated_at = NOW()
     RETURNING personalised_ads, recommendation_personalisation,
               partner_sharing, analytics_opt_out, updated_at`,
    [
      request.authUser.userId,
      payload.personalisedAds ?? false,
      payload.recommendationPersonalisation ?? true,
      payload.partnerSharing ?? false,
      payload.analyticsOptOut ?? false,
    ]
  );

  const row = result.rows[0];
  if (!row) {
    reply.code(500);
    return { ok: false, error: 'Failed to store consent' };
  }

  return {
    ok: true,
    consent: {
      personalisedAds: row.personalised_ads,
      recommendationPersonalisation: row.recommendation_personalisation,
      partnerSharing: row.partner_sharing,
      analyticsOptOut: row.analytics_opt_out,
      updatedAt: row.updated_at,
    },
  };
});

/* ─── Saved listings (wishlist heart + saved bookmark) ───
 * The client has called /users/me/wishlist since the save UI shipped, but no
 * route ever backed it — toggles were MMKV-local while the UI announced
 * persistence. user_saved_listings (migration 306) is the source of truth;
 * `list` discriminates the heart ('wishlist') from the bookmark ('saved').
 */

type SavedList = 'wishlist' | 'saved';

const fetchSavedListingIds = async (userId: string, list: SavedList): Promise<string[]> => {
  const result = await db.query<{ listing_id: string }>(
    `SELECT listing_id FROM user_saved_listings WHERE user_id = $1 AND list = $2 ORDER BY created_at DESC`,
    [userId, list],
  );
  return result.rows.map((row) => row.listing_id);
};

// Hydrated listing summaries in the feed's ListingSummary shape — saved
// surfaces (Closet tabs) render these directly instead of intersecting ids
// with whatever feed pages happen to be resident. Sold/paused listings are
// included so a saved item never silently disappears; `status` lets the
// client label them honestly.
const fetchSavedListingItems = async (userId: string, list: SavedList) => {
  const rows = (
    await db.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string | null;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      created_at: string;
      pause_source: string | null;
      auction_ends_at: string | null;
      auction_bid_count: number | null;
      auction_current_bid_gbp: number | string | null;
    }>(
      `SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp, l.image_url,
              l.status, l.category, l.brand, l.size, l.condition,
              l.original_price_gbp, l.created_at, l.pause_source,
              live_a.ends_at AS auction_ends_at,
              live_a.bid_count AS auction_bid_count,
              live_a.current_bid_gbp AS auction_current_bid_gbp
       FROM user_saved_listings usl
       JOIN listings l ON l.id = usl.listing_id
       LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
       WHERE usl.user_id = $1 AND usl.list = $2
       ORDER BY usl.created_at DESC`,
      [userId, list],
    )
  ).rows;
  const mediaByListing = await loadListingMedia(readDb, rows.map((row) => row.id));
  return rows.map((row) => ({
    id: row.id,
    sellerId: row.seller_id,
    title: row.title,
    description: row.description ?? '',
    priceGbp: Number(row.price_gbp),
    imageUrl: listingImageUrls(mediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
    images: listingImageUrls(mediaByListing.get(row.id), row.image_url),
    media: mediaByListing.get(row.id) ?? [],
    status: row.status,
    category: row.category,
    brand: row.brand,
    size: row.size,
    condition: row.condition,
    originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
    createdAt: row.created_at,
    // Why this listing is unavailable, when it is. `status` can only ever say 'paused' — the
    // migration 305 provenance is what separates an item a buyer is checking out right now from
    // one its seller has unpublished, and a saved grid has no business guessing which it is
    // looking at. null means the row does not say; a value only ever comes from a paused row.
    holdSource: listingHoldOf(row)?.source ?? null,
    // Live-auction market state — the same LEFT JOIN auctions projection
    // feed.ts/searchExtended.ts emit. NULL legs mean "no live auction",
    // never zero; saved tiles render "Ending soon" only off a real clock.
    auctionEndsAt: row.auction_ends_at,
    bidCount: row.auction_bid_count,
    currentBidGbp:
      row.auction_current_bid_gbp === null
        ? null
        : Number(row.auction_current_bid_gbp),
  }));
};

const savedListBodySchema = z.object({
  listingId: z.string().min(1),
  action: z.enum(['add', 'remove']),
});

const wishlistRevisionParamsSchema = z.object({ listingId: z.string().min(1).max(200) });
const wishlistRevisionBodySchema = z.object({
  present: z.boolean(),
  expectedRevision: z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
});
const MAX_WISHLIST_REVISION = 9_223_372_036_854_775_807n;

type WishlistState = { listing_id: string; revision: string; versioned: boolean; present: boolean };

const readWishlistState = async (client: PoolClient, userId: string, listingId: string) => {
  const result = await client.query<WishlistState>(
    `SELECT $2::text AS listing_id,
            COALESCE(r.revision, 0)::text AS revision,
            COALESCE(r.versioned, false) AS versioned,
            EXISTS (SELECT 1 FROM user_saved_listings s
                    WHERE s.user_id = $1 AND s.listing_id = $2 AND s.list = 'wishlist') AS present
       FROM (SELECT 1) seed
       LEFT JOIN user_wishlist_revisions r ON r.user_id = $1 AND r.listing_id = $2`,
    [userId, listingId],
  );
  return result.rows[0]!;
};

const lockWishlistItem = async (client: PoolClient, userId: string, listingId: string) => {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`wishlist:${userId}:${listingId}`]);
};

const registerWishlistRevisionRoute = () => {
  app.get('/users/me/wishlist/items/:listingId', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const parsed = wishlistRevisionParamsSchema.safeParse(request.params);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid listingId' };
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await lockWishlistItem(client, request.authUser.userId, parsed.data.listingId);
      const state = await readWishlistState(client, request.authUser.userId, parsed.data.listingId);
      await client.query('COMMIT');
      return { ok: true, listingId: state.listing_id, present: state.present, revision: state.revision } satisfies WishlistMembershipResponse;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.put('/users/me/wishlist/items/:listingId', async (request, reply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const params = wishlistRevisionParamsSchema.safeParse(request.params);
    const body = wishlistRevisionBodySchema.safeParse(request.body);
    if (!params.success || !body.success) {
      reply.code(400);
      return { ok: false, error: 'listingId, present, and a decimal expectedRevision are required' };
    }
    let expected: bigint;
    try {
      expected = BigInt(body.data.expectedRevision);
    } catch {
      reply.code(400);
      return { ok: false, error: 'Invalid expectedRevision' };
    }
    if (expected > MAX_WISHLIST_REVISION) {
      reply.code(400);
      return { ok: false, error: 'Invalid expectedRevision' };
    }

    const { listingId } = params.data;
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await lockWishlistItem(client, request.authUser.userId, listingId);
      const listing = await client.query<{ id: string }>('SELECT id FROM listings WHERE id = $1 LIMIT 1', [listingId]);
      if ((listing.rowCount ?? 0) === 0) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, code: 'WISHLIST_LISTING_NOT_FOUND', error: 'Listing not found' };
      }
      await client.query(
        `INSERT INTO user_wishlist_revisions (user_id, listing_id) VALUES ($1, $2)
         ON CONFLICT (user_id, listing_id) DO NOTHING`,
        [request.authUser.userId, listingId],
      );
      const current = await readWishlistState(client, request.authUser.userId, listingId);
      if (BigInt(current.revision) !== expected) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          code: 'WISHLIST_CONFLICT',
          item: { listingId, present: current.present, revision: current.revision },
          error: 'This wishlist item changed elsewhere. Refresh it before saving again.',
        } satisfies WishlistMembershipConflict;
      }
      if (BigInt(current.revision) === MAX_WISHLIST_REVISION) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          code: 'WISHLIST_REVISION_EXHAUSTED',
          item: { listingId, present: current.present, revision: current.revision },
          error: 'This wishlist item can no longer be updated.',
        };
      }
      if (body.data.present) {
        await client.query(
          `INSERT INTO user_saved_listings (user_id, listing_id, list) VALUES ($1, $2, 'wishlist') ON CONFLICT DO NOTHING`,
          [request.authUser.userId, listingId],
        );
      } else {
        await client.query(
          `DELETE FROM user_saved_listings WHERE user_id = $1 AND listing_id = $2 AND list = 'wishlist'`,
          [request.authUser.userId, listingId],
        );
      }
      const updated = await client.query<{ revision: string }>(
        `UPDATE user_wishlist_revisions SET revision = revision + 1, versioned = true
         WHERE user_id = $1 AND listing_id = $2 RETURNING revision::text AS revision`,
        [request.authUser.userId, listingId],
      );
      await client.query('COMMIT');
      return { ok: true, listingId, present: body.data.present, revision: updated.rows[0]!.revision } satisfies WishlistMembershipResponse;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });
};

registerWishlistRevisionRoute();

const registerSavedListRoutes = (path: string, list: SavedList) => {
  app.get(path, async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const userId = request.authUser.userId;
    const itemIds = await fetchSavedListingIds(userId, list);
    return { ok: true, itemIds, items: await fetchSavedListingItems(userId, list) };
  });

  app.post(path, async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }
    const parsed = savedListBodySchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'listingId and action (add|remove) are required' };
    }
    const { listingId, action } = parsed.data;
    if (list === 'wishlist') {
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await lockWishlistItem(client, request.authUser.userId, listingId);
        const versioned = await client.query<{ versioned: boolean }>(
          `SELECT versioned FROM user_wishlist_revisions WHERE user_id = $1 AND listing_id = $2`,
          [request.authUser.userId, listingId],
        );
        if (versioned.rows[0]?.versioned) {
          await client.query('ROLLBACK');
          reply.code(409);
          return { ok: false, code: 'WISHLIST_VERSION_REQUIRED', error: 'Use the versioned wishlist item endpoint for this item.' } satisfies WishlistVersionRequired;
        }
        if (action === 'add') {
          const listing = await client.query<{ id: string }>('SELECT id FROM listings WHERE id = $1 LIMIT 1', [listingId]);
          if ((listing.rowCount ?? 0) === 0) {
            await client.query('ROLLBACK');
            reply.code(404);
            return { ok: false, error: 'Listing not found' };
          }
          await client.query(
            `INSERT INTO user_saved_listings (user_id, listing_id, list) VALUES ($1, $2, 'wishlist') ON CONFLICT DO NOTHING`,
            [request.authUser.userId, listingId],
          );
        } else {
          await client.query(
            `DELETE FROM user_saved_listings WHERE user_id = $1 AND listing_id = $2 AND list = 'wishlist'`,
            [request.authUser.userId, listingId],
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true, itemIds: await fetchSavedListingIds(request.authUser.userId, list) };
    }
    if (action === 'add') {
      // The FK would surface as 23503 anyway; an explicit check returns the
      // honest 404 the client maps to "listing unavailable" states.
      const listing = await db.query<{ id: string }>(
        `SELECT id FROM listings WHERE id = $1 LIMIT 1`,
        [listingId],
      );
      if ((listing.rowCount ?? 0) === 0) {
        reply.code(404);
        return { ok: false, error: 'Listing not found' };
      }
      await db.query(
        `INSERT INTO user_saved_listings (user_id, listing_id, list) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [request.authUser.userId, listingId, list],
      );
    } else {
      await db.query(
        `DELETE FROM user_saved_listings WHERE user_id = $1 AND listing_id = $2 AND list = $3`,
        [request.authUser.userId, listingId, list],
      );
    }
    return { ok: true, itemIds: await fetchSavedListingIds(request.authUser.userId, list) };
  });
};

registerSavedListRoutes('/users/me/wishlist', 'wishlist');
registerSavedListRoutes('/users/me/saved', 'saved');
};
