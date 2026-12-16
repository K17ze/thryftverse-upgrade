/**
 * DSAR (Data Subject Access Request) async export worker.
 *
 * Generates a user's complete data export bundle, uploads it to S3 as a
 * JSON file, generates a time-limited signed URL, and updates the
 * `gdpr_requests` row with the download URL.
 *
 * This worker replaces the synchronous export path for users with large
 * histories that may timeout the request handler. The synchronous endpoint
 * remains available as a fallback for small exports.
 *
 * Art. 12(3) UK-GDPR: The export must be delivered within one month of the
 * request. The signed URL is valid for 24 hours; the S3 object is retained
 * for 7 days and then deleted by S3 lifecycle rules.
 *
 * @packageDocumentation
 */

import type { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { putBinaryObject, presignGetObject, deleteObject } from '../../lib/s3.js';
import { summariseExportRecords } from '../../lib/exportRecordCounts.js';
import { EXPORT_ROW_LIMITS, buildExportRowLimits } from '../../lib/exportRowLimits.js';

export interface DsarExportJobData {
  requestId: string;
  userId: string;
  reason: 'scheduled' | 'manual';
}

const SIGNED_URL_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const EXPORT_CONTENT_TYPE = 'application/json';

interface ExportRow {
  user: unknown;
  addresses: unknown[];
  paymentMethods: unknown[];
  sessions: unknown[];
  interactions: unknown[];
  orders: unknown[];
  auctionBids: unknown[];
  coOwnOrders: unknown[];
  coOwnHoldings: unknown[];
  consents: unknown[];
  /** The privacy-consent toggles the settings screens write
   *  (user_privacy_consents) — distinct from `consents`, which records
   *  acceptance of legal documents. One row per user (primary key). */
  privacyConsents: unknown | null;
  complianceProfile: unknown | null;
  kycCases: unknown[];
  amlAlerts: unknown[];
  aiUsageEvents: unknown[];
  gdprHistory: unknown[];
  listings: unknown[];
  chatMessages: unknown[];
  walletLedger: unknown[];
  walletOperations: unknown[];
  payoutRequests: unknown[];
  orderReviews: unknown[];
  savedListings: unknown[];
  savedSearches: unknown[];
  follows: unknown[];
  blocks: unknown[];
  notificationPreferences: unknown | null;
  emailPreferences: unknown | null;
}

async function gatherExportData(
  pool: Pool,
  userId: string,
): Promise<ExportRow> {
  const [
    userResult,
    addresses,
    paymentMethods,
    sessions,
    interactions,
    orders,
    auctionBids,
    coOwnOrders,
    coOwnHoldings,
    consents,
    privacyConsents,
    profile,
    kycCases,
    amlAlerts,
    aiUsageEvents,
    gdprHistory,
    listings,
    chatMessages,
    walletLedger,
    walletOperations,
    payoutRequests,
    orderReviews,
    savedListings,
    savedSearches,
    follows,
    blocks,
    notificationPrefs,
    emailPrefs,
  ] = await Promise.all([
    pool.query(
      `SELECT id, username, email, role, email_verified_at::text, created_at::text,
              last_login_at::text, two_factor_enabled, is_erased, erased_at::text
       FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    ),
    pool.query('SELECT * FROM user_addresses WHERE user_id = $1 ORDER BY updated_at DESC', [userId]),
    pool.query('SELECT * FROM user_payment_methods WHERE user_id = $1 ORDER BY updated_at DESC', [userId]),
    pool.query('SELECT id, created_at, last_seen_at, revoked_at, user_agent, ip_address FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC', [userId]),
    pool.query(`SELECT * FROM interactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.interactions}`, [userId]),
    pool.query(`SELECT * FROM orders WHERE buyer_id = $1 OR seller_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.orders}`, [userId]),
    pool.query(`SELECT * FROM auction_bids WHERE bidder_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.auctionBids}`, [userId]),
    pool.query(`SELECT * FROM coOwn_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.coOwnOrders}`, [userId]),
    pool.query(`SELECT * FROM coOwn_holdings WHERE user_id = $1 ORDER BY updated_at DESC LIMIT ${EXPORT_ROW_LIMITS.coOwnHoldings}`, [userId]),
    pool.query(`SELECT * FROM user_consents WHERE user_id = $1 ORDER BY accepted_at DESC LIMIT ${EXPORT_ROW_LIMITS.consents}`, [userId]),
    // The settings consent toggles write here (PATCH /users/me/consent).
    // Erasure already deletes this table (userErasure.ts); the export used
    // to skip it, so a data subject could see their legal-document consents
    // but never the privacy toggles they actually set.
    pool.query('SELECT * FROM user_privacy_consents WHERE user_id = $1 LIMIT 1', [userId]),
    pool.query('SELECT * FROM user_compliance_profiles WHERE user_id = $1 LIMIT 1', [userId]),
    pool.query(`SELECT * FROM kyc_cases WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.kycCases}`, [userId]),
    pool.query(`SELECT * FROM aml_alerts WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.amlAlerts}`, [userId]),
    pool.query(
      `SELECT id, conversation_id, bot_id, provider, model, status,
              input_tokens, output_tokens, total_tokens,
              estimated_cost_microusd, pricing_version, created_at
       FROM ai_usage_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.aiUsageEvents}`,
      [userId],
    ),
    pool.query(`SELECT id, request_type, status, requested_at, completed_at FROM gdpr_requests WHERE user_id = $1 ORDER BY requested_at DESC LIMIT ${EXPORT_ROW_LIMITS.gdprHistory}`, [userId]),
    pool.query(`SELECT * FROM listings WHERE seller_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.listings}`, [userId]),
    pool.query(
      `SELECT id, conversation_id, kind, text, created_at, edited_at, deleted_at FROM chat_messages WHERE sender_user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.chatMessages}`,
      [userId]
    ),
    pool.query(
      `SELECT wl.* FROM wallet_ledger wl
       JOIN wallets w ON w.id = wl.wallet_id
       WHERE w.user_id = $1 ORDER BY wl.created_at DESC LIMIT ${EXPORT_ROW_LIMITS.walletLedger}`,
      [userId]
    ),
    pool.query(`SELECT * FROM wallet_ize_operations WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.walletOperations}`, [userId]),
    pool.query(`SELECT * FROM payout_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.payoutRequests}`, [userId]),
    pool.query(`SELECT * FROM order_reviews WHERE reviewer_id = $1 OR seller_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.orderReviews}`, [userId]),
    pool.query(`SELECT * FROM user_saved_listings WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.savedListings}`, [userId]),
    pool.query(`SELECT * FROM saved_searches WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.savedSearches}`, [userId]),
    pool.query(`SELECT * FROM user_follows WHERE follower_id = $1 OR following_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.follows}`, [userId]),
    pool.query(`SELECT * FROM user_blocks WHERE blocker_id = $1 OR blocked_id = $1 ORDER BY created_at DESC LIMIT ${EXPORT_ROW_LIMITS.blocks}`, [userId]),
    pool.query('SELECT * FROM notification_preferences WHERE user_id = $1 LIMIT 1', [userId]),
    pool.query('SELECT * FROM user_email_preferences WHERE user_id = $1 LIMIT 1', [userId]),
  ]);

  return {
    user: userResult.rows[0] ?? null,
    addresses: addresses.rows,
    paymentMethods: paymentMethods.rows,
    sessions: sessions.rows,
    interactions: interactions.rows,
    orders: orders.rows,
    auctionBids: auctionBids.rows,
    coOwnOrders: coOwnOrders.rows,
    coOwnHoldings: coOwnHoldings.rows,
    consents: consents.rows,
    privacyConsents: privacyConsents.rows[0] ?? null,
    complianceProfile: profile.rows[0] ?? null,
    kycCases: kycCases.rows,
    amlAlerts: amlAlerts.rows,
    aiUsageEvents: aiUsageEvents.rows,
    gdprHistory: gdprHistory.rows,
    listings: listings.rows,
    chatMessages: chatMessages.rows,
    walletLedger: walletLedger.rows,
    walletOperations: walletOperations.rows,
    payoutRequests: payoutRequests.rows,
    orderReviews: orderReviews.rows,
    savedListings: savedListings.rows,
    savedSearches: savedSearches.rows,
    follows: follows.rows,
    blocks: blocks.rows,
    notificationPreferences: notificationPrefs.rows[0] ?? null,
    emailPreferences: emailPrefs.rows[0] ?? null,
  };
}

export async function processDsarExport(
  data: DsarExportJobData,
  pool: Pool = db,
): Promise<void> {
  const { requestId, userId, reason } = data;

  logger.info({ requestId, userId, reason }, 'dsarExport.start');

  try {
    const exportData = await gatherExportData(pool, userId);

    const exportPayload = {
      ...exportData,
      exportedAt: new Date().toISOString(),
      requestId,
      // The caps the queries above applied, disclosed in the artifact itself:
      // a bounded copy that says nothing about its bound reads as the whole
      // picture (Art. 15(3)). Built from the same constants the LIMIT clauses
      // interpolate, so the disclosure cannot drift from the queries.
      rowLimits: buildExportRowLimits(),
    };

    const jsonBuffer = Buffer.from(JSON.stringify(exportPayload, null, 2), 'utf8');
    const objectKey = `dsar-exports/${userId}/${requestId}.json`;

    // Upload the export bundle to S3.
    await putBinaryObject(objectKey, jsonBuffer, EXPORT_CONTENT_TYPE, {
      metadata: {
        'user-id': userId,
        'request-id': requestId,
        'exported-at': new Date().toISOString(),
      },
    });

    // Generate a time-limited signed URL.
    const signedUrl = await presignGetObject(objectKey, SIGNED_URL_TTL_SECONDS);
    const expiresAt = new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000);

    // Update the gdpr_requests row with the export URL.
    await pool.query(
      `
        UPDATE gdpr_requests
        SET
          status = 'completed',
          completed_at = NOW(),
          export_url = $2,
          export_expires_at = $3,
          export_object_key = $4,
          payload = payload || $5::jsonb,
          updated_at = NOW()
        WHERE id = $1
      `,
      [
        requestId,
        signedUrl,
        expiresAt,
        objectKey,
        JSON.stringify({
          // Derived from the bundle that was just uploaded, so a category cannot be exported without
          // being counted. This used to be thirteen category names written out by hand beside a payload
          // that contained twenty-six, and it silently under-reported the person's own listings,
          // messages, wallet records, reviews, saved items and follows.
          records: summariseExportRecords(exportData),
          deliveryMethod: 'async_s3_signed_url',
          // The stored audit row states the same caps as the downloaded
          // bundle, so the bound travels with the request record, not only
          // with the file.
          rowLimits: buildExportRowLimits(),
        }),
      ],
    );

    logger.info(
      { requestId, userId, objectKey, expiresAt: expiresAt.toISOString() },
      'dsarExport.complete',
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);

    logger.error(
      { requestId, userId, err: message },
      'dsarExport.failed',
    );

    // Mark the request as failed.
    await pool.query(
      `
        UPDATE gdpr_requests
        SET status = 'failed', updated_at = NOW()
        WHERE id = $1
      `,
      [requestId],
    ).catch(() => {
      // Best-effort — don't mask the original error.
    });

    throw err;
  }
}

/**
 * Clean up expired DSAR export bundles from S3.
 * Called by the retention sweep or a dedicated cleanup job.
 */
export async function cleanupExpiredDsarExports(
  pool: Pool = db,
): Promise<{ cleaned: number }> {
  const expired = await pool.query<{ id: string; export_object_key: string }>(
    `
      SELECT id, export_object_key
      FROM gdpr_requests
      WHERE export_object_key IS NOT NULL
        AND export_expires_at < NOW() - INTERVAL '7 days'
      LIMIT 50
    `,
  );

  let cleaned = 0;

  for (const row of expired.rows) {
    try {
      await deleteObject(row.export_object_key);

      await pool.query(
        `
          UPDATE gdpr_requests
          SET export_url = NULL,
              export_object_key = NULL
          WHERE id = $1
        `,
        [row.id],
      );

      cleaned++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error(
        { requestId: row.id, objectKey: row.export_object_key, err: message },
        'dsarExport.cleanup.failed',
      );
    }
  }

  if (cleaned > 0) {
    logger.info({ cleaned }, 'dsarExport.cleanup.complete');
  }

  return { cleaned };
}
