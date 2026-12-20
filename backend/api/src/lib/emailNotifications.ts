/**
 * Category-gated email delivery — the read side of user_email_preferences.
 *
 * The email preferences screen persisted per-category toggles that no emitter
 * ever read (the same dead-store defect the chat-card preferences had before
 * 4a48f902 wired the read side). This module is the email channel's gate:
 * every category-gated send goes through sendCategoryEmail, which
 *
 *   1. claims the event in email_deliveries (UNIQUE user+category+event_key —
 *      a webhook retry or double-fired transition collapses to one evaluation,
 *      the same claim-then-act shape queueUserNotification uses for push);
 *   2. reads the user's category preference from user_email_preferences,
 *      fail-closed to the table default when no row exists (security alerts
 *      and order updates both default TRUE — migration 106);
 *   3. resolves the recipient from the users row;
 *   4. sends through the existing sender (sendAuthEmail — Resend/Brevo, the
 *      same infra the auth flows use) and records the outcome honestly:
 *      sent / failed / skipped_preference / skipped_no_email.
 *
 * Scope: the ESSENTIAL group only — security_alerts and order_updates. The
 * other preference categories keep their toggles (the screen persists them)
 * but have no emitter, and the screen says so per row instead of implying
 * delivery that does not exist.
 *
 * Best-effort by contract: sendCategoryEmail never rejects. A notification
 * email is a complement to the in-app/push channel, never a transactional
 * dependency — a delivery failure is recorded and logged, and the caller's
 * committed state is untouched.
 */
import type { Pool } from 'pg';
import { sendAuthEmail } from './authEmail.js';
import { logger } from './logger.js';
import type { DbQueryable } from './workerHelpers.js';

/** The wired essential group. Each category is its user_email_preferences
 *  column name; the CHECK in migration 415 keeps the ledger in step. */
export type EmailCategory = 'security_alerts' | 'order_updates';

/** Fail-closed defaults, mirroring the 106 migration's column defaults —
 *  a missing preference row means the table default, not silence. */
const EMAIL_CATEGORY_DEFAULTS: Record<EmailCategory, boolean> = {
  security_alerts: true,
  order_updates: true,
};

/** The sender shape sendAuthEmail satisfies — injectable so tests can record
 *  sends without a provider (same pattern as the queue-injection seams in
 *  orderLifecycleNotifications / securityNotifications). */
export type SendEmailFn = (input: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}) => Promise<{ accepted: boolean; provider: string; providerMessageId?: string }>;

type Db = Pool | DbQueryable;

/** Escape user-controlled strings (listing titles) before they reach HTML —
 *  the auth-email grammar interpolates server-generated values only; order
 *  emails carry seller-written titles. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Send one category-gated email, recording the outcome in email_deliveries.
 *
 * `eventKey` names the event within the category (order id, windowed
 * security key) — the dedupe unit. Never rejects: every failure path is
 * recorded or logged.
 */
export async function sendCategoryEmail(
  db: Db,
  input: {
    userId: string;
    category: EmailCategory;
    /** Stable identity of the event within the category — the idempotency unit. */
    eventKey: string;
    subject: string;
    html: string;
    text?: string;
  },
  send: SendEmailFn = sendAuthEmail,
): Promise<void> {
  const { userId, category, eventKey } = input;
  try {
    // 1. Claim. A replay (webhook retry, double-fired transition) sees the
    //    row and stops — one evaluation per (user, category, event), ever.
    const claim = await db.query<{ id: string }>(
      `INSERT INTO email_deliveries (user_id, category, event_key, status)
       VALUES ($1, $2, $3, 'queued')
       ON CONFLICT (user_id, category, event_key) DO NOTHING
       RETURNING id`,
      [userId, category, eventKey],
    );
    if (!claim.rowCount || !claim.rows[0]) {
      return;
    }
    const deliveryId = claim.rows[0].id;

    // 2. Preference — fail closed to the table default when no row exists.
    //    The category name IS the column name (106), and it is a typed union
    //    member, never user input.
    const pref = await db.query<Record<string, boolean | null>>(
      `SELECT ${category} AS enabled FROM user_email_preferences WHERE user_id = $1`,
      [userId],
    );
    const enabled = pref.rows[0]?.enabled ?? EMAIL_CATEGORY_DEFAULTS[category];
    if (!enabled) {
      await db.query(
        `UPDATE email_deliveries SET status = 'skipped_preference' WHERE id = $1`,
        [deliveryId],
      );
      return;
    }

    // 3. Recipient.
    const user = await db.query<{ email: string | null }>(
      `SELECT email FROM users WHERE id = $1`,
      [userId],
    );
    const to = user.rows[0]?.email?.trim();
    if (!to) {
      await db.query(
        `UPDATE email_deliveries SET status = 'skipped_no_email' WHERE id = $1`,
        [deliveryId],
      );
      return;
    }

    // 4. Send and record. The sender throws on provider failure — recorded
    //    as 'failed' with the reason, never rethrown.
    try {
      const result = await send({
        to,
        subject: input.subject,
        html: input.html,
        text: input.text,
      });
      await db.query(
        `UPDATE email_deliveries
         SET status = 'sent', provider = $2, provider_message_id = $3
         WHERE id = $1`,
        [deliveryId, result.provider, result.providerMessageId ?? null],
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await db.query(
        `UPDATE email_deliveries SET status = 'failed', error = $2 WHERE id = $1`,
        [deliveryId, message],
      );
      logger.warn(
        { err: error, userId, category, eventKey },
        'emailNotifications: category email delivery failed',
      );
    }
  } catch (error) {
    // Ledger I/O itself failed (claim/update). The email is a complement —
    // logged, never surfaced to the committed transition.
    logger.warn(
      { err: error, userId, category, eventKey },
      'emailNotifications: category email ledger error',
    );
  }
}
