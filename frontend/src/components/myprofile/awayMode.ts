/**
 * Seller away-state — client mirror of backend `lib/sellerAway.ts`
 * (`isEffectivelyAway`). Effective away = holiday_mode is on AND
 * (holiday_mode_until IS NULL OR holiday_mode_until > now). A declared
 * return date auto-expires the pause at read time, so the owner's profile
 * banner and the buyer-facing projections agree on one truth without a
 * sweep job.
 *
 * Keep this predicate in lockstep with the backend definition — the owner
 * surface must never claim "paused" while buyers already see the shop live.
 */
export function isSellerAwayNow(
  holidayMode: boolean | null | undefined,
  holidayModeUntil: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (holidayMode !== true) return false;
  if (holidayModeUntil == null) return true;
  const untilMs = holidayModeUntil instanceof Date
    ? holidayModeUntil.getTime()
    : Date.parse(holidayModeUntil);
  if (Number.isNaN(untilMs)) {
    // An unparseable stored date must not silently extend the pause — treat
    // as no declared return date rather than expiring the away state
    // (same rule as the backend predicate).
    return true;
  }
  return untilMs > now.getTime();
}
