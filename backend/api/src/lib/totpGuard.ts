/**
 * totpGuard.ts — shared TOTP attempt-lockout and replay protection.
 *
 * TOTP secrets live in user_totp_factors, which has no attempt/replay
 * columns — adding them would be a schema change, so enforcement rides
 * on Redis (already available to every route that verifies TOTP) with
 * three keys per user:
 *   totp:attempts:{userId} — sliding-window failure counter
 *   totp:lock:{userId}     — set once the failure budget is exhausted
 *   totp:replay:{userId}   — highest consumed TOTP counter
 *
 * Used by both consumers of lib/totp.ts — interactive 2FA in
 * routes/auth.ts and recovery-challenge verification in
 * routes/accountSecurity.ts — so a code consumed on one path cannot be
 * replayed on the other inside its validity window.
 *
 * All Redis access is best-effort: an outage degrades to the previous
 * behaviour (valid code required, no counters) rather than locking
 * users out of 2FA-protected accounts.
 */

import type { Redis } from 'ioredis';
import { logger } from './logger.js';

export const TOTP_MAX_FAILED_ATTEMPTS = 5;
export const TOTP_LOCKOUT_SECONDS = 15 * 60;
export const TOTP_ATTEMPT_WINDOW_SECONDS = 15 * 60;
const TOTP_REPLAY_TTL_SECONDS = 60 * 60;

// Atomic INCR + EXPIRE — same Lua shape as the user rate-limit hook in
// index.ts so a crash can never leave a TTL-less counter behind.
const TOTP_FAILED_ATTEMPT_SCRIPT = `
  local current = redis.call('INCR', KEYS[1])
  if current == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  end
  return current
`;

// Atomic check-and-record: accepts the candidate counter only when it
// is newer than the last consumed one, closing the concurrent-replay
// race a GET-then-SET pair would leave open.
const TOTP_REPLAY_SCRIPT = `
  local current = tonumber(redis.call('GET', KEYS[1]) or '-1')
  local candidate = tonumber(ARGV[1])
  if candidate <= current then
    return 0
  end
  redis.call('SET', KEYS[1], candidate, 'EX', tonumber(ARGV[2]))
  return 1
`;

export async function isTotpLockedOut(redis: Redis, userId: string): Promise<boolean> {
  try {
    return (await redis.get(`totp:lock:${userId}`)) !== null;
  } catch (error) {
    logger.warn({ err: error, userId }, 'TOTP lockout check failed — failing open');
    return false;
  }
}

export async function recordTotpFailure(redis: Redis, userId: string): Promise<void> {
  try {
    const attempts = Number(
      await redis.eval(
        TOTP_FAILED_ATTEMPT_SCRIPT,
        1,
        `totp:attempts:${userId}`,
        TOTP_ATTEMPT_WINDOW_SECONDS,
      ),
    );
    if (attempts >= TOTP_MAX_FAILED_ATTEMPTS) {
      await redis.set(`totp:lock:${userId}`, '1', 'EX', TOTP_LOCKOUT_SECONDS);
    }
  } catch (error) {
    logger.warn({ err: error, userId }, 'TOTP failure counter update failed');
  }
}

export async function clearTotpFailures(redis: Redis, userId: string): Promise<void> {
  try {
    await redis.del(`totp:attempts:${userId}`);
  } catch (error) {
    logger.warn({ err: error, userId }, 'TOTP failure counter reset failed');
  }
}

/**
 * Consume a matched TOTP counter for replay protection. Returns false
 * when the counter was already consumed — the same code must never
 * authenticate twice inside its validity window.
 */
export async function consumeTotpCounter(
  redis: Redis,
  userId: string,
  counter: number,
): Promise<boolean> {
  try {
    const accepted = Number(
      await redis.eval(
        TOTP_REPLAY_SCRIPT,
        1,
        `totp:replay:${userId}`,
        counter,
        TOTP_REPLAY_TTL_SECONDS,
      ),
    );
    return accepted === 1;
  } catch (error) {
    // Fail-open: losing replay tracking must not reject a genuinely
    // valid first-use code; the attempt counter still bounds guessing.
    logger.warn({ err: error, userId }, 'TOTP replay tracking failed — failing open');
    return true;
  }
}
