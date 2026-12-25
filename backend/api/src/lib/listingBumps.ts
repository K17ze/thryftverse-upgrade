import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { moneyFromMajorDecimal } from './money.js';

// ---------------------------------------------------------------------------
// Listing Bump (migration 423) — one-off paid re-surfacing.
//
// Mirrors the promotion charging discipline (lib/promotionServing.ts):
//   * the fee and the bump row land in ONE transaction — a bump that cannot
//     pay is never created;
//   * the seller_payable account row is locked BEFORE the balance read, so
//     concurrent debits (promotions, payouts, other bumps) serialise;
//   * every debit posts a paired seller_payable debit / platform_revenue
//     credit with source_type 'promotion' and line_type 'listing_bump_fee',
//     source_id `listing_bump:<id>` — auditable from the ledger alone.
//
// Serving truth is the expires_at predicate, not the status column: an
// expired bump stops boosting and marking the moment it passes, even before
// the lazy status settle flips the row. The status column is audit truth.
// ---------------------------------------------------------------------------

/** Queryable seam — the charge runs on a dedicated client, reads on a pool. */
type Db = Pool | PoolClient;

/** Server-side price table, GBP minor units. Exposed to clients via
 *  GET /seller/bump-pricing so the UI never hardcodes a fee. */
export const BUMP_PRICING: ReadonlyArray<{
  durationDays: 1 | 3 | 7;
  priceMinor: number;
}> = [
  { durationDays: 1, priceMinor: 49 },
  { durationDays: 3, priceMinor: 99 },
  { durationDays: 7, priceMinor: 149 },
] as const;

export function bumpPriceMinorFor(durationDays: number): number | null {
  const row = BUMP_PRICING.find((p) => p.durationDays === durationDays);
  return row ? row.priceMinor : null;
}

export type BumpCreateOutcome =
  | { status: 'charged'; bump: ListingBumpRow }
  | { status: 'replayed'; bump: ListingBumpRow }
  | { status: 'not_owner' }
  | { status: 'listing_not_found' }
  | { status: 'listing_not_bumpable'; listingStatus: string }
  | { status: 'seller_restricted' }
  | { status: 'already_active'; bump: ListingBumpRow }
  | { status: 'insufficient_balance'; availableMinor: number; requiredMinor: number };

export type ListingBumpRow = {
  id: string;
  listing_id: string;
  seller_id: string;
  price_minor: number;
  duration_days: number;
  charged_at: string;
  expires_at: string;
  status: 'active' | 'expired';
  idempotency_key: string | null;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Ledger helpers — same self-contained shape as promotionServing.ts so this
// module stays importable from routes/workers without pulling the index
// monolith. source_type 'promotion' is already inside the ledger CHECK
// (migration 301); line_type 'listing_bump_fee' makes the line
// self-describing without a constraint change.
// ---------------------------------------------------------------------------

async function ensureBumpLedgerAccount(
  client: Db,
  ownerType: 'platform' | 'user',
  ownerId: string,
  accountCode: string,
  currency = 'GBP'
): Promise<number> {
  const result = await client.query<{ id: number }>(
    `INSERT INTO ledger_accounts (owner_type, owner_id, account_code, currency)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (owner_type, owner_id, account_code, currency)
     DO UPDATE SET owner_id = EXCLUDED.owner_id
     RETURNING id`,
    [ownerType, ownerId, accountCode, currency]
  );
  return result.rows[0].id;
}

async function appendBumpLedgerEntry(
  client: Db,
  input: {
    accountId: number;
    counterpartyAccountId: number;
    direction: 'debit' | 'credit';
    amountMinor: number;
    sourceId: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  const amountGbp = input.amountMinor / 100;
  const money = moneyFromMajorDecimal('GBP', amountGbp.toFixed(2));
  await client.query(
    `INSERT INTO ledger_entries (
       account_id,
       counterparty_account_id,
       direction,
       amount_gbp,
       amount,
       currency,
       amount_base_units,
       asset_code,
       asset_scale,
       asset_registry_version,
       source_type,
       source_id,
       line_type,
       metadata
     )
     VALUES ($1, $2, $3, $4, $5, 'GBP', $6, $7, $8, $9, 'promotion', $10, 'listing_bump_fee', $11::jsonb)`,
    [
      input.accountId,
      input.counterpartyAccountId,
      input.direction,
      amountGbp,
      amountGbp,
      money.minorAmount,
      money.currency,
      money.exponent,
      money.registryVersion,
      input.sourceId,
      JSON.stringify(input.metadata ?? {}),
    ]
  );
}

async function readSellerPayableBalanceMinor(
  client: Db,
  sellerId: string
): Promise<number> {
  const result = await client.query<{ available_gbp: string }>(
    `SELECT COALESCE(SUM(
        CASE WHEN le.direction = 'credit' THEN le.amount_gbp ELSE -le.amount_gbp END
      ), 0)::text AS available_gbp
      FROM ledger_entries le
      WHERE le.account_id = (
        SELECT id FROM ledger_accounts
        WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
        LIMIT 1
      )`,
    [sellerId]
  );
  return Math.round(Number(result.rows[0]?.available_gbp ?? '0') * 100);
}

// ---------------------------------------------------------------------------
// Lazy lifecycle settle — expiry is serving-truth via the expires_at
// predicate everywhere; this flip keeps the status column honest for
// audit/report readers. Idempotent; safe on every feed read.
// ---------------------------------------------------------------------------

export async function settleBumpLifecycle(db: Db): Promise<void> {
  await db.query(
    `UPDATE listing_bumps
     SET status = 'expired'
     WHERE status = 'active' AND expires_at <= NOW()`
  );
}

// ---------------------------------------------------------------------------
// Create + charge
// ---------------------------------------------------------------------------

/**
 * One transaction: verify owner + sellability + no-active-bump, charge the
 * seller_payable account, insert the bump row. Every failure path leaves no
 * half-state — the row and the ledger posting commit together or not at all.
 */
export async function createListingBump(
  pool: Pool,
  input: {
    listingId: string;
    sellerId: string;
    durationDays: 1 | 3 | 7;
    idempotencyKey?: string | null;
  }
): Promise<BumpCreateOutcome> {
  const priceMinor = bumpPriceMinorFor(input.durationDays);
  if (priceMinor === null) {
    throw new Error(`unsupported bump duration: ${input.durationDays}`);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Idempotent replay — the (seller_id, idempotency_key) partial unique
    // index makes this durable; a retry returns the original row, never a
    // second charge.
    if (input.idempotencyKey) {
      const replay = await client.query<ListingBumpRow>(
        `SELECT * FROM listing_bumps
         WHERE seller_id = $1 AND idempotency_key = $2
         LIMIT 1`,
        [input.sellerId, input.idempotencyKey]
      );
      const prior = replay.rows[0];
      if (prior) {
        await client.query('COMMIT');
        return { status: 'replayed', bump: prior };
      }
    }

    // Lock the listing row: owner + lifecycle + seller distribution, all
    // re-checked under the lock so a concurrent status change cannot slip
    // a bump onto unservable inventory.
    const listingResult = await client.query<{
      id: string;
      seller_id: string;
      status: string;
      reach_state: string | null;
    }>(
      `SELECT l.id, l.seller_id, l.status,
              COALESCE(u.reach_state, 'normal') AS reach_state
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE l.id = $1
       FOR UPDATE OF l`,
      [input.listingId]
    );
    const listing = listingResult.rows[0];
    if (!listing) {
      await client.query('COMMIT');
      return { status: 'listing_not_found' };
    }
    if (listing.seller_id !== input.sellerId) {
      await client.query('COMMIT');
      return { status: 'not_owner' };
    }
    if (listing.status !== 'active') {
      await client.query('COMMIT');
      return { status: 'listing_not_bumpable', listingStatus: listing.status };
    }
    if (listing.reach_state !== 'normal') {
      await client.query('COMMIT');
      return { status: 'seller_restricted' };
    }

    // One active bump per listing (also enforced by the partial unique
    // index — this read gives the honest 409 instead of a constraint error).
    const activeResult = await client.query<ListingBumpRow>(
      `SELECT * FROM listing_bumps
       WHERE listing_id = $1 AND status = 'active' AND expires_at > NOW()
       LIMIT 1`,
      [input.listingId]
    );
    const active = activeResult.rows[0];
    if (active) {
      await client.query('COMMIT');
      return { status: 'already_active', bump: active };
    }

    // Serialize every debit against the seller's payable account BEFORE the
    // balance read — concurrent promotion/payout/bump debits otherwise each
    // observe the same pre-debit balance and overdraw.
    const sellerAccountId = await ensureBumpLedgerAccount(
      client, 'user', input.sellerId, 'seller_payable'
    );
    await client.query(
      `SELECT id FROM ledger_accounts WHERE id = $1 FOR UPDATE`,
      [sellerAccountId]
    );

    const balanceMinor = await readSellerPayableBalanceMinor(
      client, input.sellerId
    );
    if (balanceMinor < priceMinor) {
      await client.query('COMMIT');
      return {
        status: 'insufficient_balance',
        availableMinor: balanceMinor,
        requiredMinor: priceMinor,
      };
    }

    const platformAccountId = await ensureBumpLedgerAccount(
      client, 'platform', 'platform', 'platform_revenue'
    );
    const bumpId = `lmb_${randomUUID()}`;
    const sourceId = `listing_bump:${bumpId}`;

    await appendBumpLedgerEntry(client, {
      accountId: sellerAccountId,
      counterpartyAccountId: platformAccountId,
      direction: 'debit',
      amountMinor: priceMinor,
      sourceId,
      metadata: {
        bumpId,
        listingId: input.listingId,
        durationDays: input.durationDays,
      },
    });
    await appendBumpLedgerEntry(client, {
      accountId: platformAccountId,
      counterpartyAccountId: sellerAccountId,
      direction: 'credit',
      amountMinor: priceMinor,
      sourceId,
      metadata: {
        bumpId,
        listingId: input.listingId,
        durationDays: input.durationDays,
      },
    });

    const inserted = await client.query<ListingBumpRow>(
      `INSERT INTO listing_bumps
         (id, listing_id, seller_id, price_minor, duration_days,
          charged_at, expires_at, status, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, NOW(),
          NOW() + make_interval(days => $5), 'active', $6)
       RETURNING *`,
      [bumpId, input.listingId, input.sellerId, priceMinor, input.durationDays,
        input.idempotencyKey ?? null]
    );

    await client.query('COMMIT');
    return { status: 'charged', bump: inserted.rows[0] };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Connection may already be broken — nothing further to undo.
    }
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Read helpers
// ---------------------------------------------------------------------------

/** The listing's active bump, if any — the ONLY source of the "Bumped"
 *  marker and the feed boost. Null means no marker, no boost. */
export async function getActiveBumpForListing(
  db: Db,
  listingId: string
): Promise<ListingBumpRow | null> {
  const result = await db.query<ListingBumpRow>(
    `SELECT * FROM listing_bumps
     WHERE listing_id = $1 AND status = 'active' AND expires_at > NOW()
     LIMIT 1`,
    [listingId]
  );
  return result.rows[0] ?? null;
}

/** Active bumps for a set of listings, keyed by listing id — the batch
 *  marker stamp for feed/search wires. */
export async function getActiveBumpsForListings(
  db: Db,
  listingIds: string[]
): Promise<Map<string, ListingBumpRow>> {
  const map = new Map<string, ListingBumpRow>();
  if (listingIds.length === 0) return map;
  const result = await db.query<ListingBumpRow>(
    `SELECT * FROM listing_bumps
     WHERE listing_id = ANY($1::text[])
       AND status = 'active' AND expires_at > NOW()`,
    [listingIds]
  );
  for (const row of result.rows) map.set(row.listing_id, row);
  return map;
}

/**
 * Feed-boost candidates: active, in-window bumps whose listings are still
 * active, excluding ids already in the organic page and (when a viewer is
 * present) sellers blocked in either direction — the same block semantics
 * the organic feed query enforces.
 */
export async function fetchActiveBumpUnits(
  db: Db,
  opts: {
    excludeListingIds: Set<string>;
    viewerUserId: string | null;
    limit: number;
  }
): Promise<ListingBumpRow[]> {
  if (opts.limit <= 0) return [];
  const params: unknown[] = [Array.from(opts.excludeListingIds)];
  let blockedClause = '';
  if (opts.viewerUserId) {
    params.push(opts.viewerUserId);
    blockedClause = `
      AND NOT EXISTS (
        SELECT 1 FROM user_blocks
        WHERE (blocker_id = $2 AND blocked_id = lb.seller_id)
           OR (blocked_id = $2 AND blocker_id = lb.seller_id)
      )`;
  }
  params.push(opts.limit);
  const result = await db.query<ListingBumpRow>(
    `SELECT lb.*
     FROM listing_bumps lb
     JOIN listings l ON l.id = lb.listing_id
     WHERE lb.status = 'active' AND lb.expires_at > NOW()
       AND l.status = 'active'
       AND NOT (lb.listing_id = ANY($1::text[]))
       ${blockedClause}
     ORDER BY lb.charged_at DESC
     LIMIT $${params.length}`,
    params
  );
  return result.rows;
}

/** Owner-only bump state for GET /listings/:id/bump — fail-closed: null
 *  bump means nothing to show, the pricing table rides alongside. */
export async function getLatestBumpForListing(
  db: Db,
  listingId: string
): Promise<ListingBumpRow | null> {
  const result = await db.query<ListingBumpRow>(
    `SELECT * FROM listing_bumps
     WHERE listing_id = $1
     ORDER BY created_at DESC
     LIMIT 1`,
    [listingId]
  );
  return result.rows[0] ?? null;
}