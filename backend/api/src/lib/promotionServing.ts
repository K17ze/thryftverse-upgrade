// ─────────────────────────────────────────────────────────────────────────────
// Promoted-listing serving — flat-fee "Sponsored" slots for discovery/search.
//
// Truth model (AGENTS.md §11):
//   * Paid placement is a FIXED SLOT blended into results, never a silent
//     ranking change. `blendPromotedIntoResults` leaves the organic order
//     untouched and stamps every promoted unit with
//     `{ promoted: true, disclosure: 'Sponsored' }` so disclosure is
//     server-decided per item — the client never infers it.
//   * Billing is a flat daily fee: once per UTC day a `promotion_charges`
//     row is claimed (UNIQUE(promotion_id, charge_day) makes it idempotent
//     under concurrency) and the amount is debited from the seller's
//     `seller_payable` ledger account with a matching `platform_revenue`
//     credit — the same legacy `ledger_entries`/`ledger_accounts` pair the
//     Wallet screen and Seller Hub read, so spend is real and auditable.
//   * Fail-closed: a promotion only serves on days its charge actually
//     posted (`spend_day = CURRENT_DATE AND daily_spend_minor > 0`). If the
//     payable balance cannot cover the fee the charge row is recorded as
//     'insufficient_balance' and the promotion flips to 'exhausted' — it
//     never serves unbilled impressions.
//   * Never billed for unservable inventory: before any charge posts, the
//     charge transaction re-checks that the listing is still purchasable
//     (status 'active' — the listings lifecycle marks sold via status, there
//     is no sold_at column) and the seller still has
//     distribution (reach_state 'normal'). A promotion that fails the check
//     is paused with a machine-readable `paused_reason` — 'exhausted' stays
//     reserved for insufficient balance.
//   * Charging is lazy: there is no scheduler job in this wave, so the
//     daily debit happens (a) at creation, (b) on resume, and (c) on the
//     first serving request of a new UTC day via
//     `settlePromotionLifecycle`, called inside
//     `fetchPromotedListingsForQuery`. `GET /seller/promotions` stats read
//     `promotion_charges` + `promotion_impressions` directly, so reported
//     spend is always real posted spend.
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { moneyFromMajorDecimal } from './money.js';

/** Any pg handle that can run a parameterised query. */
type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

/** Paid placement appears once per this many organic results. */
export const DEFAULT_PROMOTED_SLOT_EVERY = 6;

/** Server-stamped disclosure label — the only lawful value. */
export const PROMOTED_DISCLOSURE = 'Sponsored';

/** Reason code added to discovery `decision.reasonCodes` for paid units. */
export const PROMOTED_REASON_CODE = 'paid_placement';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PromotionContextFilters {
  category?: string | null;
  /** Multi-select category filter — listing category must be in the set
   *  (case-insensitive, mirrors the search route's `categories` CSV). */
  categories?: string[] | null;
  /** Exact condition match — same semantics as the search filter sheet. */
  condition?: string | null;
  /** Multi-select condition filter — listing condition must be in the set. */
  conditions?: string[] | null;
  /** Exact size match (single-select size filter). */
  size?: string | null;
  /** Multi-select brand filter — listing brand must be in the set. */
  brands?: string[] | null;
  /** Multi-select size filter — listing size must be in the set. */
  sizes?: string[] | null;
  /** Multi-select declared colour filter (migration 418) — exact match,
   *  same grammar the organic predicate applies. A Sponsored unit never
   *  bypasses a buyer-set colour filter. */
  colours?: string[] | null;
  /** Multi-select declared material filter — same exact-match grammar. */
  materials?: string[] | null;
  /** GBP major-unit price bounds, same semantics as the search filters. */
  priceMin?: number | null;
  priceMax?: number | null;
  /** Restrict to sustainability grades A/B (search's sustainableOnly). */
  sustainableOnly?: boolean | null;
  /** eBay "Accepts offers" parity — listings.accepts_offers (migration
   *  378). A Sponsored unit never bypasses a buyer-set offer filter. */
  acceptsOffers?: boolean | null;
}

export interface FetchPromotedOptions {
  /** Free-text query context (search). Null/empty on feed surfaces. */
  query?: string | null;
  filters?: PromotionContextFilters;
  /** Authenticated viewer — their own promoted listings are never served to them. */
  viewerId?: string | null;
  /** Viewer hard-exclusion set (lib/viewerExclusions.ts). A hidden listing
   *  is never a paid candidate either: it cannot occupy a slot, so it can
   *  never enter the blend's served set and no impression row is recorded
   *  for it — the served-set impression discipline composes with the
   *  exclusion at the candidate source, not after the blend. */
  excludeListingIds?: string[];
  /** Max promoted placements to return. */
  limit?: number;
}

export interface PromotedListingRow {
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
  /** Declared postage posture + live-auction projection — the same
   *  columns the organic list rows carry, so a Sponsored unit renders the
   *  same market truth. NULL when undeclared / no live auction. */
  shipping_method: string | null;
  shipping_payer: string | null;
  /** Seller-declared postage cost (migration 424) — carried so Sponsored
   *  units emit the same postage truth organic rows do. NULL = undeclared. */
  shipping_cost_minor: number | null;
  auction_ends_at: string | null;
  auction_bid_count: number | null;
  auction_current_bid_gbp: number | string | null;
  /** Seller offer opt-out column (migration 378) — carried so Sponsored
   *  units emit the same openToOffers truth organic rows do. */
  accepts_offers: boolean | null;
  /** Declared colour/material (migration 418) — NULL when the row declares
   *  neither; Sponsored units carry the same projection organic rows do. */
  colour: string | null;
  material: string | null;
  created_at: string;
}

export interface PromotedListingPlacement {
  promotionId: string;
  listing: PromotedListingRow;
}

export type PromotionChargeOutcome =
  | 'charged'
  | 'insufficient_balance'
  | 'already_charged'
  /** Another promotion for the SAME listing already posted today's fee —
   *  same-day coverage is never billed twice (migration 351). */
  | 'listing_day_covered'
  | 'unservable'
  | 'not_active';

// ---------------------------------------------------------------------------
// Ledger helpers — mirror the canonical appendLedgerEntry shape in index.ts
// (kept self-contained so this module stays importable from routes, workers
// and tests without pulling in the index.ts monolith or queue singletons).
// ---------------------------------------------------------------------------

async function ensurePromotionLedgerAccount(
  client: Queryable,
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

async function appendPromotionLedgerEntry(
  client: Queryable,
  input: {
    accountId: number;
    counterpartyAccountId: number;
    direction: 'debit' | 'credit';
    amountMinor: number;
    sourceId: string;
    lineType: string;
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
     VALUES ($1, $2, $3, $4, $5, 'GBP', $6, $7, $8, $9, 'promotion', $10, $11, $12::jsonb)`,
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
      input.lineType,
      JSON.stringify(input.metadata ?? {}),
    ]
  );
}

/**
 * The seller's spendable GBP balance — seller_payable credits minus debits,
 * the exact projection the Wallet screen (/users/:id/wallet/balances) and
 * Seller Hub money posture read. Returned in minor units (pence).
 */
export async function getSellerPayableBalanceMinor(
  db: Queryable,
  sellerId: string
): Promise<number> {
  const result = await db.query<{ available_gbp: string }>(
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
// Daily flat-fee charging
// ---------------------------------------------------------------------------

/**
 * Posts today's flat fee for a promotion if no charge row exists for the
 * current UTC day yet. Idempotent: the (promotion_id, charge_day) UNIQUE
 * claim means concurrent callers cannot double-charge.
 *
 * Order inside the transaction (all under the promotion-row FOR UPDATE):
 *   1. serveability re-check — unservable → 'paused' + paused_reason, no
 *      charge row is claimed, nothing is billed
 *   2. charge-day claim (idempotency)
 *   3. seller_payable account row lock — serializes debits across
 *      promotions and vs payout debits
 *   4. balance read → insufficient → 'exhausted' + 'insufficient_balance'
 *      charge row
 *   5. paired ledger posting + spend_day stamp
 *
 * Ledger posting (inside one transaction):
 *   debit  seller's `seller_payable` account  — reduces withdrawable balance
 *   credit platform `platform_revenue`        — promotion fee revenue
 * Both lines carry source_type 'promotion', line_type 'promotion_daily_fee'
 * and source_id `promotion_charge:<chargeRowId>` for audit.
 */
export async function chargePromotionForToday(
  db: Pool,
  promotionId: string
): Promise<PromotionChargeOutcome> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const promoResult = await client.query<{
      id: string;
      listing_id: string;
      seller_id: string;
      daily_budget_minor: number;
      status: string;
    }>(
      `SELECT id, listing_id, seller_id, daily_budget_minor, status
       FROM listing_promotions
       WHERE id = $1
       FOR UPDATE`,
      [promotionId]
    );
    const promo = promoResult.rows[0];
    if (!promo || promo.status !== 'active' || promo.daily_budget_minor <= 0) {
      await client.query('COMMIT');
      return 'not_active';
    }

    // Serveability re-check, still inside the promotion-row lock: a
    // promotion whose listing can no longer be bought (sold, risk_pending
    // hold, paused, deleted) or whose seller lost distribution (reach_state
    // 'limited'/'suspended') must never be billed for inventory it cannot
    // serve. It flips to 'paused' with a machine-readable paused_reason —
    // 'exhausted' stays reserved for insufficient balance — and no
    // promotion_charges row is claimed for the day.
    const serveableResult = await client.query<{
      listing_status: string;
      reach_state: string;
    }>(
      `SELECT l.status AS listing_status,
              COALESCE(u.reach_state, 'normal') AS reach_state
       FROM listings l
       LEFT JOIN users u ON u.id = $2
       WHERE l.id = $1`,
      [promo.listing_id, promo.seller_id]
    );
    const serveable = serveableResult.rows[0];
    // 'sold'/'paused'/'deleted'/'risk_pending' are all non-'active' statuses —
    // no separate sold_at column exists on listings (status is the lifecycle).
    const unservableReason =
      !serveable || serveable.listing_status !== 'active'
        ? 'listing_unservable'
        : serveable.reach_state !== 'normal'
          ? 'seller_restricted'
          : null;
    if (unservableReason) {
      await client.query(
        `UPDATE listing_promotions
         SET status = 'paused', paused_reason = $2, updated_at = NOW()
         WHERE id = $1`,
        [promo.id, unservableReason]
      );
      await client.query('COMMIT');
      return 'unservable';
    }

    const chargeId = `pch_${randomUUID()}`;
    // Bare ON CONFLICT absorbs BOTH durable dedup keys: the (promotion_id,
    // charge_day) claim that makes the daily debit idempotent, and the
    // (listing_id, charge_day) partial unique index (migration 351) that
    // makes same-day coverage idempotent ACROSS promotions — ending a shop
    // boost and re-enabling it creates fresh promotion ids, so only a
    // listing-level key can stop a same-day rebill of the same placement.
    const claim = await client.query<{ id: string }>(
      `INSERT INTO promotion_charges
         (id, promotion_id, seller_id, listing_id, charge_day, amount_minor, status)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, $5, 'charged')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [chargeId, promo.id, promo.seller_id, promo.listing_id, promo.daily_budget_minor]
    );

    if (claim.rowCount === 0) {
      // Find which key absorbed the insert — this promotion's own row
      // (idempotent replay) or another promotion covering this listing
      // today. The promotion's own row wins precedence: it is the
      // authoritative replay state for this campaign.
      const prior = await client.query<{ promotion_id: string }>(
        `SELECT promotion_id FROM promotion_charges
         WHERE charge_day = CURRENT_DATE
           AND (promotion_id = $1 OR (listing_id = $2 AND status = 'charged'))
         ORDER BY (promotion_id = $1) DESC
         LIMIT 1`,
        [promo.id, promo.listing_id]
      );
      const blocker = prior.rows[0];
      if (!blocker || blocker.promotion_id === promo.id) {
        await client.query('COMMIT');
        return 'already_charged';
      }
      // Today's fee for this listing already posted under another
      // promotion — mark the day settled without billing it again. The
      // promotion re-enters normal billing tomorrow; with
      // daily_spend_minor 0 it does not serve today, and the audit trail
      // stays honest: no charge row, no ledger debit, coverage traceable
      // to the charge that actually paid it.
      await client.query(
        `UPDATE listing_promotions
         SET spend_day = CURRENT_DATE, daily_spend_minor = 0, updated_at = NOW()
         WHERE id = $1`,
        [promo.id]
      );
      await client.query('COMMIT');
      return 'listing_day_covered';
    }

    // Serialize every debit against the seller's payable account BEFORE the
    // balance is read. Two promotions of the same seller settled by
    // concurrent serving requests — or a concurrent payout debit — would
    // otherwise each observe the same pre-debit balance and overdraw. The
    // row lock is held to COMMIT; the promotion-row lock above is kept too
    // (claim ordering).
    const sellerAccountId = await ensurePromotionLedgerAccount(
      client, 'user', promo.seller_id, 'seller_payable'
    );
    await client.query(
      `SELECT id FROM ledger_accounts WHERE id = $1 FOR UPDATE`,
      [sellerAccountId]
    );

    const balanceMinor = await getSellerPayableBalanceMinor(client, promo.seller_id);
    if (balanceMinor < promo.daily_budget_minor) {
      // Truthful stop: record why the charge could not post and retire the
      // promotion rather than serving free impressions or overdrawing.
      await client.query(
        `UPDATE promotion_charges SET status = 'insufficient_balance' WHERE id = $1`,
        [chargeId]
      );
      await client.query(
        `UPDATE listing_promotions
         SET status = 'exhausted', updated_at = NOW()
         WHERE id = $1`,
        [promo.id]
      );
      await client.query('COMMIT');
      return 'insufficient_balance';
    }

    const platformAccountId = await ensurePromotionLedgerAccount(
      client, 'platform', 'platform', 'platform_revenue'
    );
    const sourceId = `promotion_charge:${chargeId}`;

    await appendPromotionLedgerEntry(client, {
      accountId: sellerAccountId,
      counterpartyAccountId: platformAccountId,
      direction: 'debit',
      amountMinor: promo.daily_budget_minor,
      sourceId,
      lineType: 'promotion_daily_fee',
      metadata: { promotionId: promo.id, chargeId },
    });
    await appendPromotionLedgerEntry(client, {
      accountId: platformAccountId,
      counterpartyAccountId: sellerAccountId,
      direction: 'credit',
      amountMinor: promo.daily_budget_minor,
      sourceId,
      lineType: 'promotion_daily_fee',
      metadata: { promotionId: promo.id, chargeId },
    });

    await client.query(
      `UPDATE promotion_charges SET ledger_source_id = $2 WHERE id = $1`,
      [chargeId, sourceId]
    );
    await client.query(
      `UPDATE listing_promotions
       SET spend_day = CURRENT_DATE, daily_spend_minor = $2, updated_at = NOW()
       WHERE id = $1`,
      [promo.id, promo.daily_budget_minor]
    );

    await client.query('COMMIT');
    return 'charged';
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

/**
 * Lazy lifecycle settle, run before serving:
 *   - active promotions past ends_at → 'ended'
 *   - active promotions not yet charged today → charge (or exhaust);
 *     promotions that fail the serveability re-check inside the charge
 *     transaction are auto-paused with a paused_reason instead of billed
 * Safe to call on every serving request; both operations are idempotent.
 */
export async function settlePromotionLifecycle(db: Pool): Promise<void> {
  await db.query(
    `UPDATE listing_promotions
     SET status = 'ended', updated_at = NOW()
     WHERE status = 'active' AND ends_at <= NOW()`
  );

  // Shop-boost enrolment sweep — every live listing of a seller whose
  // boost is on gets its own promotion row. Running it here (every
  // serving request) makes enrolment durable across EVERY listing-create
  // path — POST /listings, PATCH →active, catalog import, sync — not just
  // the create-handler hook. New rows land with spend_day NULL, so the
  // due-charge loop below bills their first day in this same pass.
  await enrolShopBoostListings(db);

  const due = await db.query<{ id: string }>(
    `SELECT id FROM listing_promotions
     WHERE status = 'active'
       AND (spend_day IS NULL OR spend_day < CURRENT_DATE)`
  );
  for (const row of due.rows) {
    await chargePromotionForToday(db, row.id);
  }
}

// ---------------------------------------------------------------------------
// Shop boost (migration 350) — whole-shop enrolment
// ---------------------------------------------------------------------------
//
// A seller with an active `shop_boosts` row gets every live listing its
// own `listing_promotions` row at the boost's per-listing daily budget —
// the flat per-day fee model is unchanged, only the scope widens. The
// honest daily cost is per-listing-budget × enrolled listings; no shared
// cap or fee-on-sale is invented. Enrolment rows are open-ended
// (ends_at NULL, lawful only via shop_boost_id) so they run while the
// boost is on and are ended in bulk when it turns off.
//
// The NOT EXISTS guard encodes both durable rules:
//   - a listing with ANY active promotion is skipped (manual promotions
//     win; the one-active-per-listing index is the belt to this brace)
//   - a listing enrolled under THIS boost before is never re-enrolled —
//     a seller who paused/ended that one listing keeps the choice
// ON CONFLICT DO NOTHING absorbs the residual race: two concurrent
// enrollers (sweep vs the create-hook vs a second sweep) can both pass
// NOT EXISTS on the same listing — the loser skips the row instead of
// propagating a 23505 to a status read or a fire-and-forget caller.

/**
 * Enrols every eligible live listing of every seller with an active shop
 * boost. Pass `boostId` to scope the sweep to a single boost (the enable
 * route does this so its enrolment count is honest for that seller).
 * Returns the ids of promotions created this pass (charged by the
 * caller — inside settlePromotionLifecycle they join the due list).
 */
export async function enrolShopBoostListings(
  db: Pool,
  boostId?: string
): Promise<string[]> {
  const params: string[] = [];
  let scopeClause = '';
  if (boostId) {
    params.push(boostId);
    scopeClause = 'AND sb.id = $1';
  }
  const result = await db.query<{ id: string }>(
    `INSERT INTO listing_promotions
       (id, listing_id, seller_id, daily_budget_minor, status,
        starts_at, ends_at, shop_boost_id)
     SELECT 'prm_' || gen_random_uuid()::text,
            l.id,
            sb.seller_id,
            sb.per_listing_daily_budget_minor,
            'active',
            NOW(),
            NULL,
            sb.id
     FROM shop_boosts sb
     JOIN listings l ON l.seller_id = sb.seller_id AND l.status = 'active'
     WHERE sb.status = 'active'
       ${scopeClause}
       AND NOT EXISTS (
         SELECT 1 FROM listing_promotions p
         WHERE p.listing_id = l.id
           AND (p.status = 'active' OR p.shop_boost_id = sb.id)
       )
     ON CONFLICT DO NOTHING
     RETURNING id`,
    params
  );
  return result.rows.map((row) => row.id);
}

/**
 * Single-listing fast path for the create handler: enrols one freshly
 * activated listing under the seller's active boost and posts today's
 * fee immediately. Returns the new promotion id, or null when the seller
 * has no active boost or the listing is already covered. The sweep above
 * remains the durable backstop — a failure here is retried by the next
 * serving request, so callers may fire-and-forget.
 */
export async function enrolListingInActiveShopBoost(
  db: Pool,
  sellerId: string,
  listingId: string
): Promise<string | null> {
  const result = await db.query<{ id: string }>(
    `INSERT INTO listing_promotions
       (id, listing_id, seller_id, daily_budget_minor, status,
        starts_at, ends_at, shop_boost_id)
     SELECT 'prm_' || gen_random_uuid()::text,
            l.id,
            sb.seller_id,
            sb.per_listing_daily_budget_minor,
            'active',
            NOW(),
            NULL,
            sb.id
     FROM shop_boosts sb
     JOIN listings l
       ON l.id = $2 AND l.seller_id = sb.seller_id AND l.status = 'active'
     WHERE sb.seller_id = $1
       AND sb.status = 'active'
       AND NOT EXISTS (
         SELECT 1 FROM listing_promotions p
         WHERE p.listing_id = l.id
           AND (p.status = 'active' OR p.shop_boost_id = sb.id)
       )
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [sellerId, listingId]
  );
  const promotionId = result.rows[0]?.id ?? null;
  // Bill day 1 at publish, matching the single-promotion create path —
  // the charge transaction re-checks serveability and fails closed to
  // 'exhausted' when the payable balance can't cover the fee.
  if (promotionId) await chargePromotionForToday(db, promotionId);
  return promotionId;
}

// ---------------------------------------------------------------------------
// Serving
// ---------------------------------------------------------------------------

/**
 * Returns promotions eligible to occupy paid slots for the given context.
 *
 * A promotion is serveable only when ALL of the following hold:
 *   - status = 'active' and inside [starts_at, ends_at)
 *   - today's flat fee actually posted (spend_day = CURRENT_DATE,
 *     daily_spend_minor > 0) — settled lazily at the top of this function
 *   - the listing itself is still purchasable (status 'active', unsold)
 *   - the seller still has distribution (COALESCE(reach_state,'normal'))
 *   - the listing matches the query/category context when provided and
 *     satisfies the buyer's explicit filters (price range, condition,
 *     size, brands[], sizes[], sustainableOnly) — a Sponsored unit never
 *     bypasses an explicit filter
 *   - the viewer is not the seller (never serve a seller their own ad)
 */
export async function fetchPromotedListingsForQuery(
  db: Pool,
  options: FetchPromotedOptions = {}
): Promise<PromotedListingPlacement[]> {
  await settlePromotionLifecycle(db);

  const limit = Math.min(Math.max(options.limit ?? 4, 1), 20);
  const params: unknown[] = [];
  const clauses: string[] = [
    `p.status = 'active'`,
    `p.starts_at <= NOW()`,
    // ends_at NULL = open-ended boost-shop enrolment ("while the boost is
    // on"); standalone promotions still carry a concrete end window.
    `(p.ends_at IS NULL OR p.ends_at > NOW())`,
    `p.spend_day = CURRENT_DATE`,
    `p.daily_spend_minor > 0`,
    `l.status = 'active'`,
  ];

  if (options.viewerId) {
    params.push(options.viewerId);
    clauses.push(`p.seller_id <> $${params.length}`);
  }

  // Viewer hard exclusion — the same resolved set the organic query bound
  // (buildListingPredicate). Excluding at the candidate source keeps the
  // served-set impression discipline intact: a hidden listing never
  // reaches the blend, so it is never in `served` and no impression row
  // can name it.
  if (options.excludeListingIds?.length) {
    params.push(options.excludeListingIds);
    clauses.push(`NOT (l.id = ANY($${params.length}))`);
  }

  const query = options.query?.trim();
  if (query) {
    params.push(`%${query}%`);
    const slot = `$${params.length}`;
    clauses.push(
      `(l.title ILIKE ${slot} OR l.brand ILIKE ${slot} OR l.category ILIKE ${slot})`
    );
  }

  // Explicit buyer filters — a Sponsored unit must satisfy the same
  // filter set the organic query applied. Clauses mirror
  // computeSearchResults in routes/searchExtended.ts.
  const filters = options.filters;
  const categories = filters?.categories?.map((c) => c.trim()).filter(Boolean);
  if (categories && categories.length > 0) {
    // Case-insensitive set match — search slugs ('women') must satisfy
    // the same predicate as the organic query's LOWER() comparison.
    params.push(categories.map((c) => c.toLowerCase()));
    clauses.push(`LOWER(l.category) = ANY($${params.length})`);
  } else {
    const category = filters?.category?.trim();
    if (category) {
      params.push(category.toLowerCase());
      clauses.push(`LOWER(l.category) = $${params.length}`);
    }
  }
  const conditions = filters?.conditions?.map((c) => c.trim()).filter(Boolean);
  if (conditions && conditions.length > 0) {
    params.push(conditions);
    clauses.push(`l.condition = ANY($${params.length})`);
  } else {
    const condition = filters?.condition?.trim();
    if (condition) {
      params.push(condition);
      clauses.push(`l.condition = $${params.length}`);
    }
  }
  const size = filters?.size?.trim();
  if (size) {
    params.push(size);
    clauses.push(`l.size = $${params.length}`);
  }
  const brands = filters?.brands?.map((b) => b.trim()).filter(Boolean);
  if (brands && brands.length > 0) {
    params.push(brands);
    clauses.push(`l.brand = ANY($${params.length})`);
  }
  const sizes = filters?.sizes?.map((s) => s.trim()).filter(Boolean);
  if (sizes && sizes.length > 0) {
    params.push(sizes);
    clauses.push(`l.size = ANY($${params.length})`);
  }
  // Declared colour/material (migration 418) — the generated columns store
  // lowercased values, so the set binds lowercased here exactly like the
  // organic predicate builder does.
  const colours = filters?.colours?.map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (colours && colours.length > 0) {
    params.push(colours);
    clauses.push(`l.colour = ANY($${params.length})`);
  }
  const materials = filters?.materials?.map((m) => m.trim().toLowerCase()).filter(Boolean);
  if (materials && materials.length > 0) {
    params.push(materials);
    clauses.push(`l.material = ANY($${params.length})`);
  }
  if (filters?.priceMin != null) {
    params.push(filters.priceMin);
    clauses.push(`l.price_gbp >= $${params.length}`);
  }
  if (filters?.priceMax != null) {
    params.push(filters.priceMax);
    clauses.push(`l.price_gbp <= $${params.length}`);
  }
  if (filters?.sustainableOnly) {
    clauses.push(`l.sustainability_grade IN ('A', 'B')`);
  }
  if (filters?.acceptsOffers) {
    clauses.push(`l.accepts_offers = true`);
  }

  params.push(limit);

  const result = await db.query<
    PromotedListingRow & { promotion_id: string }
  >(
    `SELECT p.id AS promotion_id,
            l.id, l.seller_id, l.title, l.description, l.price_gbp,
            l.image_url, l.status, l.category, l.brand, l.size,
            l.condition, l.original_price_gbp, l.shipping_method, l.shipping_payer,
            l.shipping_cost_minor,
            l.accepts_offers,
            l.colour, l.material,
            live_a.ends_at AS auction_ends_at,
            live_a.bid_count AS auction_bid_count,
            live_a.current_bid_gbp AS auction_current_bid_gbp,
            l.created_at
     FROM listing_promotions p
     JOIN listings l ON l.id = p.listing_id
     JOIN users reach_u ON reach_u.id = p.seller_id
     LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
     WHERE ${clauses.join('\n       AND ')}
       AND COALESCE(reach_u.reach_state, 'normal') = 'normal'
     ORDER BY p.created_at ASC
     LIMIT $${params.length}`,
    params
  );

  return result.rows.map((row) => ({
    promotionId: row.promotion_id,
    listing: {
      id: row.id,
      seller_id: row.seller_id,
      title: row.title,
      description: row.description,
      price_gbp: row.price_gbp,
      image_url: row.image_url,
      status: row.status,
      category: row.category,
      brand: row.brand,
      size: row.size,
      condition: row.condition,
      original_price_gbp: row.original_price_gbp,
      shipping_method: row.shipping_method,
      shipping_payer: row.shipping_payer,
      shipping_cost_minor: row.shipping_cost_minor,
      accepts_offers: row.accepts_offers,
      colour: row.colour ?? null,
      material: row.material ?? null,
      auction_ends_at: row.auction_ends_at,
      auction_bid_count: row.auction_bid_count,
      auction_current_bid_gbp: row.auction_current_bid_gbp,
      created_at: row.created_at,
    },
  }));
}

// ---------------------------------------------------------------------------
// Blending — fixed-slot interleave, organic order untouched
// ---------------------------------------------------------------------------

/** Result of a promoted-slot blend. */
export interface BlendPromotedResult<T> {
  /** The blended response list — organic order preserved, every emitted
   *  paid unit stamped `{ promoted: true, disclosure: 'Sponsored' }`. */
  items: T[];
  /** The promoted units actually emitted into `items`, in emission order
   *  — the honest SERVED set. Candidates the slot-share cap dropped (a
   *  page shorter than `slotEvery` organics) are absent, so impression
   *  recording must iterate THIS set, never the candidate list: an
   *  'impression' row means "served into a response payload", and a
   *  dropped candidate never reached one. */
  served: T[];
}

/**
 * Interleaves promoted units into an organic result list at a fixed slot
 * rate: after every `slotEvery` organic items, the next promoted unit is
 * inserted. Organic relative order is never changed; promoted units are
 * stamped `{ promoted: true, disclosure: 'Sponsored' }` — and when a unit
 * carries a `data` payload object the stamp lands there too, so both flat
 * search rows and envelope feed units expose the disclosure.
 *
 * Returns the served set alongside the blended list so callers can record
 * served-impression facts for exactly the units the response carried.
 */
export function blendPromotedIntoResultsWithServed<T>(
  organic: T[],
  promoted: T[],
  slotEvery: number = DEFAULT_PROMOTED_SLOT_EVERY
): BlendPromotedResult<T> {
  if (promoted.length === 0) return { items: organic.slice(), served: [] };
  const every = Math.max(1, Math.floor(slotEvery));
  // Sponsored-share cap: a page that never reaches a slot boundary carries
  // no paid units at all. A zero-organic page must never be all ads, and a
  // short organic tail is not padded with sponsored units. Nothing was
  // emitted — the served set is honestly empty.
  if (organic.length < every) return { items: organic.slice(), served: [] };
  const out: T[] = [];
  const served: T[] = [];
  let promotedIndex = 0;

  const emit = (unit: T): void => {
    const stamped = stampPromoted(unit);
    out.push(stamped);
    served.push(stamped);
  };

  for (let i = 0; i < organic.length; i++) {
    out.push(organic[i]);
    if ((i + 1) % every === 0 && promotedIndex < promoted.length) {
      emit(promoted[promotedIndex]);
      promotedIndex += 1;
    }
  }

  // Remaining promoted units trail the tail — still stamped, still a fixed
  // labelled slot — but only because at least one real slot boundary was
  // reached above (organic.length >= every is guaranteed by the cap).
  while (promotedIndex < promoted.length) {
    emit(promoted[promotedIndex]);
    promotedIndex += 1;
  }

  return { items: out, served };
}

/**
 * Backward-compatible wrapper — returns only the blended list. Callers
 * that record impressions must use `blendPromotedIntoResultsWithServed`
 * so the served set (not the candidate set) is what gets logged.
 */
export function blendPromotedIntoResults<T>(
  organic: T[],
  promoted: T[],
  slotEvery: number = DEFAULT_PROMOTED_SLOT_EVERY
): T[] {
  return blendPromotedIntoResultsWithServed(organic, promoted, slotEvery).items;
}

function stampPromoted<T>(item: T): T {
  const stamped: Record<string, unknown> = {
    ...(item as Record<string, unknown>),
    promoted: true,
    disclosure: PROMOTED_DISCLOSURE,
  };
  const data = stamped.data;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    stamped.data = {
      ...(data as Record<string, unknown>),
      promoted: true,
      disclosure: PROMOTED_DISCLOSURE,
    };
  }
  return stamped as T;
}

// ---------------------------------------------------------------------------
// Impression reporting
// ---------------------------------------------------------------------------

/**
 * Records a served-impression fact per placement. Call ONLY with the
 * units the blend actually emitted (`blendPromotedIntoResultsWithServed`'s
 * `served` set) — never the candidate list. The schema's event vocabulary
 * is 'impression' | 'click' (migration 301 CHECK), so 'impression' is the
 * served-into-a-response event; there is no separate 'served'/'visible'
 * type to distinguish.
 *
 * Retry/dedup policy: at-most-once per response per promotion. The call
 * is fire-and-forget at the route (failures are logged, never retried,
 * never block the response), and the table carries no dedup key for
 * 'impression' rows — each response that serves the unit is a distinct
 * served fact, so a cache-hit re-serve legitimately records again. Click
 * rows are the deduped event (per viewer per promotion, see the click
 * route); impressions intentionally are not.
 */
export async function recordPromotionImpressions(
  db: Pool,
  placements: Array<{ promotionId: string; listingId: string }>,
  viewerId: string | null,
  surface: string
): Promise<void> {
  if (placements.length === 0) return;
  const values: string[] = [];
  const params: Array<string | null> = [];
  placements.forEach((p, i) => {
    const base = i * 4;
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}, 'impression', $${base + 4})`);
    params.push(p.promotionId, p.listingId, viewerId, surface);
  });
  await db.query(
    `INSERT INTO promotion_impressions
       (promotion_id, listing_id, viewer_id, event_type, surface)
     VALUES ${values.join(', ')}`,
    params
  );
}
