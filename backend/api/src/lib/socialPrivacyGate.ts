/**
 * The private-profile social-content privacy gate — ONE policy, every
 * surface.
 *
 * Dependency-free by design: this module is the shared authority the
 * profile routes (users.ts), the looks routes, the moodboard read paths,
 * the feeds and the scoped search all import, so none of them may carry a
 * second — looser or stricter — copy of the rule. Keeping it import-light
 * matters too: route modules that pull this in must not drag the users
 * route graph (and its dotenv side effects) into unrelated test processes.
 */

// ── Profile social-content privacy gate ─────────────────────────────
/**
 * The one privacy predicate for social content on a profile surface: the
 * owner always sees their own profile, a public profile is open, and a
 * private profile hides its social content (Looks, Boards, creations) and
 * follow graph from non-followers. Shared by the profile aggregate,
 * follow-counts, followers and following — and imported by the looks and
 * moodboard routes, which must honour the same rule — so every surface
 * agrees on what "gated" means.
 * Fail-closed: callers that cannot read the target's `private_profile`
 * (a missing users row) must pass `privateProfile: true`.
 */
export function canViewPrivateSocialContent(input: {
  isSelf: boolean;
  privateProfile: boolean;
  isFollowing: boolean;
}): boolean {
  return input.isSelf || !input.privateProfile || input.isFollowing;
}

/**
 * The SQL mirror of canViewPrivateSocialContent for LIST queries — the
 * owner-gate leg (a private profile hides its social content from
 * non-followers), with no per-entity tier: pair it with the entity's own
 * visibility predicate when one exists (looks: public/followers/private;
 * moodboards: public/private).
 *
 * Requires the query to LEFT JOIN users as `u` on the creator id.
 * `creatorIdColumn` is the qualified creator-id expression (e.g.
 * `l.creator_id`, `m.creator_id`); `viewerParamIndex` is the 1-based
 * placeholder holding the viewer id, or `null` (anonymous) — which drops
 * the own-leg and every follow check, so an anonymous viewer sees only
 * public-profile creators. Fail-closed on a missing creator row:
 * `u.id IS NULL` reads as private, never as open.
 *
 * This is the same machinery the looks routes run (lookVisibilityConditionSql
 * composes this leg under the per-look tier) and the moodboard read paths
 * run under the board's own visibility — one policy, every surface.
 */
export function privateProfileGateConditionSql(input: {
  viewerParamIndex: number | null;
  creatorIdColumn: string;
}): string {
  const viewer = input.viewerParamIndex === null ? null : `$${input.viewerParamIndex}`;
  const follows = viewer
    ? `EXISTS (SELECT 1 FROM user_follows uf WHERE uf.follower_id = ${viewer} AND uf.following_id = ${input.creatorIdColumn})`
    : 'FALSE';
  const ownLeg = viewer ? `${input.creatorIdColumn} = ${viewer} OR ` : '';
  return `(
    ${ownLeg}(
      (u.id IS NOT NULL AND u.private_profile IS NOT TRUE)
      OR ${follows}
    )
  )`;
}