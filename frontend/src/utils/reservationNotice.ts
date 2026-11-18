import { parseServerDate } from './dateFormat';

// ── Reservation expiry notice ────────────────────────────────────────────

export type ReservationNoticeState = 'held' | 'lapsed' | null;

/**
 * Derives the reservation-hold notice from the server-issued
 * checkout_expires_at timestamp. Postgres `::text` timestamps and ISO
 * strings both parse through parseServerDate; an absent or unparseable
 * value renders nothing (honest absence, never a guessed deadline).
 *
 * 'held'   — the hold is live; the notice shows the expiry clock time.
 * 'lapsed' — the displayed TTL passed without a settled payment. The
 *            server may still cancel lazily, so the copy must not claim
 *            the item is already free — only that the hold lapsed.
 */
export function getReservationNoticeState(
  expiresAt: string | null | undefined,
  nowMs: number,
): ReservationNoticeState {
  if (!expiresAt) return null;
  const parsed = parseServerDate(expiresAt);
  if (!parsed) return null;
  const expiryMs = parsed.getTime();
  if (!Number.isFinite(expiryMs)) return null;
  return expiryMs > nowMs ? 'held' : 'lapsed';
}
