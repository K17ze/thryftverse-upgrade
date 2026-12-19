/**
 * Listing clone + lifecycle machinery — sellflow-v2 BE2.
 *
 * Implements the eBay RELIST_ITEM / "Sell similar" clone grammar against
 * our terminal-status model (GAP.md; R2 §3; R4 #1/#5/#9):
 *
 *   - `cloneListingRow` copies a listing's content columns, `listing_images`
 *     rows and active `media_bindings` (pointing at the SAME media_assets —
 *     a server-side copy, no re-upload) into a NEW listing row. Watchers,
 *     views, offers, price events, auctions and interaction history are
 *     deliberately NOT copied — eBay preserves them on a same-ID relist;
 *     our clone is the honest approximation and `fieldsCopied` /
 *     `FIELDS_NOT_COPIED` tell the truth about the difference.
 *
 *   - `relisted_from_id` (migration 394) links a relisted clone to its
 *     source. Sell-similar duplicates carry NULL lineage: eBay's "Sell
 *     similar" claims no continuity, so neither do we.
 *
 *   - `autoRelistEligible` / `performAutoRelist` implement the
 *     auto_relist_max/auto_relist_count contract (migration 395) — but the
 *     engine is DORMANT: it has zero production callers and no trigger
 *     exists to fire it (see performAutoRelist's doc comment). The clone
 *     inherits `count + 1`, so a future-wired relist chain can never exceed
 *     the seller's cap — matching eBay's "auto-relist up to N times" total,
 *     not N per generation.
 *
 *   - `activateScheduledListings` is the activation sweep for
 *     status='scheduled' rows (BE1's scheduled_at): promotes due rows to
 *     'active' after validateListingActivation + the publish risk gate;
 *     validation failures are left 'scheduled' and logged; risk 'deny'
 *     parks the row back on 'draft' (a scheduled listing that can never
 *     legally publish must not sit in the queue forever).
 *
 * Publish-risk gate: every path that can make a clone public runs the same
 * 'listing.publish.requested' evaluation POST /listings and the command
 * service enforce. The evaluator is injectable (tests); the production
 * default lazily wires the real risk-decision service — a deliberate
 * mirror of resolvePublishRiskEvaluator in lib/listingCommandService.ts
 * (kept private there, so this file owns a copy rather than exporting
 * internals across modules).
 */
import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { appendDomainEvent } from './domainOutbox.js';
import {
  validateListingActivation,
  type ListingFieldValues,
  type ListingValidationResult,
} from './listingCategoryPolicy.js';
import { normaliseListingWriteFields } from './taxonomyValidation.js';
import { logger } from './logger.js';

type Queryable = Pick<Pool | PoolClient, 'query'>;

// ── Source row shape ─────────────────────────────────────────────────────
//
// `loadListingForClone` runs SELECT * so forward columns added after this
// file land harmlessly in the index signature — the clone copy list below
// is explicit, never derived from the row's keys, so a new column can
// never leak into a clone unreviewed.

export interface ListingSourceRow {
  id: string;
  seller_id: string;
  title: string | null;
  description: string | null;
  price_gbp: number | string | null;
  image_url: string | null;
  status: string;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  original_price_gbp: number | string | null;
  shipping_method: string | null;
  shipping_payer: string | null;
  material_composition: string | null;
  weight_kg: number | string | null;
  sustainability_grade: string | null;
  attributes: unknown;
  min_offer_pct: number | null;
  accepts_offers: boolean | null;
  quantity_available: number | null;
  sustainability_tags: string[] | null;
  sale_type: string | null;
  media_frozen_at: Date | string | null;
  shipping_options: unknown;
  return_policy: unknown;
  scheduled_at: Date | string | null;
  auto_relist_max: number | string | null;
  auto_relist_count: number | string | null;
  relisted_from_id: string | null;
  version?: number;
  [column: string]: unknown;
}

/**
 * Load a listing row for cloning. `forUpdate` takes the row lock inside
 * the caller's transaction — every mutation path locks before deciding.
 */
export async function loadListingForClone(
  db: Queryable,
  listingId: string,
  opts?: { forUpdate?: boolean },
): Promise<ListingSourceRow | null> {
  const result = await db.query<ListingSourceRow>(
    `SELECT * FROM listings WHERE id = $1 LIMIT 1${opts?.forUpdate ? ' FOR UPDATE' : ''}`,
    [listingId],
  );
  return result.rows[0] ?? null;
}

/** Ordered cover→gallery media URLs for a listing. */
export async function loadListingImageUrls(
  db: Queryable,
  listingId: string,
): Promise<string[]> {
  const result = await db.query<{ image_url: string }>(
    `SELECT image_url FROM listing_images WHERE listing_id = $1 ORDER BY sort_order, created_at, id`,
    [listingId],
  );
  return result.rows.map((row) => row.image_url);
}

/**
 * Activation-policy input assembled from a listing row + its media URLs —
 * the same shape POST /listings hands validateListingActivation, plus the
 * attributes map the category-attribute registry needs (the create path
 * forwards them identically).
 */
export function buildActivationValues(
  source: ListingSourceRow,
  imageUrls: readonly string[],
): ListingFieldValues {
  return {
    title: source.title,
    description: source.description,
    price: source.price_gbp == null ? null : Number(source.price_gbp),
    category: source.category,
    subcategory: source.subcategory,
    brand: source.brand,
    size: source.size,
    condition: source.condition,
    images:
      imageUrls.length > 0
        ? [...imageUrls]
        : source.image_url
          ? [source.image_url]
          : null,
    shippingMethod: source.shipping_method,
    shippingPayer: source.shipping_payer,
    attributes:
      source.attributes && typeof source.attributes === 'object'
        ? (source.attributes as ListingFieldValues['attributes'])
        : null,
  };
}

// ── fieldsCopied — the honest-copy manifest ──────────────────────────────
//
// eBay's relist preserves watchers/views/history on the same item ID; our
// clone cannot, so the response must enumerate what actually moved. The
// list is computed from the SOURCE row (a copied field only counts when a
// real value crossed over) — a clone of a sparse listing does not claim
// fields it never had.

const CLONE_FIELD_MAP: ReadonlyArray<{ column: keyof ListingSourceRow; field: string }> = [
  { column: 'title', field: 'title' },
  { column: 'description', field: 'description' },
  { column: 'price_gbp', field: 'priceGbp' },
  { column: 'image_url', field: 'imageUrl' },
  { column: 'category', field: 'category' },
  { column: 'subcategory', field: 'subcategory' },
  { column: 'brand', field: 'brand' },
  { column: 'size', field: 'size' },
  { column: 'condition', field: 'condition' },
  { column: 'original_price_gbp', field: 'originalPriceGbp' },
  { column: 'shipping_method', field: 'shippingMethod' },
  { column: 'shipping_payer', field: 'shippingPayer' },
  { column: 'shipping_options', field: 'shippingOptions' },
  { column: 'material_composition', field: 'materialComposition' },
  { column: 'weight_kg', field: 'weightKg' },
  { column: 'sustainability_grade', field: 'sustainabilityGrade' },
  { column: 'attributes', field: 'attributes' },
  { column: 'min_offer_pct', field: 'minOfferPct' },
  { column: 'accepts_offers', field: 'acceptsOffers' },
  { column: 'quantity_available', field: 'quantityAvailable' },
  { column: 'sustainability_tags', field: 'sustainabilityTags' },
  { column: 'return_policy', field: 'returnPolicy' },
  { column: 'auto_relist_max', field: 'autoRelistMax' },
];

function isMeaningfulCloneValue(value: unknown): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

/**
 * The camelCase list of content fields that carried a real value into the
 * clone. Callers append 'media' when mediaCopied > 0 — media lives in
 * listing_images/media_bindings, not on the row.
 */
export function computeFieldsCopied(source: ListingSourceRow): string[] {
  const copied: string[] = [];
  for (const { column, field } of CLONE_FIELD_MAP) {
    if (isMeaningfulCloneValue(source[column])) copied.push(field);
  }
  return copied;
}

/**
 * What a clone deliberately does NOT carry — surfaced in the response so
 * the honest-approximation story is on the wire, not just in comments.
 */
export const FIELDS_NOT_COPIED: readonly string[] = [
  'watchers',
  'views',
  'interactions',
  'offerHistory',
  'priceHistory',
  'auctionHistory',
  'saleHistory',
];

// ── Publish-risk gate ────────────────────────────────────────────────────
//
// Structurally compatible with RiskDecision from lib/riskDecision.js — the
// same minimal contract lib/listingCommandService.ts declares. Evaluation
// failure fails OPEN to 'allow', the codebase-wide convention (index.ts
// create path, command service, PATCH →active).

export interface ListingPublishRiskDecision {
  decisionId: string;
  ownerDecision: string;
}

export type ListingPublishRiskEvaluator = (input: {
  subjectRef: string;
  actionRef: string;
  amountMinor: number;
  currency: 'GBP';
  userId: string;
  headers: Record<string, string | string[] | undefined>;
  ip: string;
  context: Record<string, unknown>;
}) => Promise<ListingPublishRiskDecision>;

let cachedPublishRiskEvaluator: ListingPublishRiskEvaluator | null = null;

/**
 * Lazily build the production evaluator — the same dependency set
 * listingCommandService.resolvePublishRiskEvaluator assembles (shared
 * redis, config-gated shadow scorer, governed IP reputation provider).
 * Dynamic imports keep the module graph acyclic and keep this lib
 * importable from worker processes without dragging the API bootstrap.
 */
export async function resolvePublishRiskEvaluator(
  db: Pool,
): Promise<ListingPublishRiskEvaluator> {
  if (cachedPublishRiskEvaluator) return cachedPublishRiskEvaluator;
  const [
    { evaluateRisk },
    { redis },
    { config },
    { FraudShadowScoringService },
    { createIpReputationProvider },
  ] = await Promise.all([
    import('./riskDecision.js'),
    import('./redis.js'),
    import('../config.js'),
    import('./fraudShadowScoring.js'),
    import('./ipReputationProviders.js'),
  ]);
  const shadowService = config.fraudShadowEnabled
    ? new FraudShadowScoringService({
        db,
        mlServiceUrl: config.decisionServiceUrl,
        mlServiceToken: config.decisionServiceToken,
        timeoutMs: config.fraudShadowTimeoutMs,
      })
    : null;
  const ipReputationProvider = createIpReputationProvider(config, logger);
  const evaluator: ListingPublishRiskEvaluator = (input) =>
    evaluateRisk(
      { db, redis, logger, shadowService, ipReputationProvider },
      { eventType: 'listing.publish.requested', ...input },
    );
  cachedPublishRiskEvaluator = evaluator;
  return evaluator;
}

/**
 * Run the publish gate for a would-be-public listing. Never throws —
 * evaluation failure fails open to allow. Returns the effective landing
 * status plus the decision (for recordExecution bookkeeping).
 */
export async function evaluatePublishGate(input: {
  db: Pool;
  evaluator?: ListingPublishRiskEvaluator;
  listingId: string;
  sellerId: string;
  priceGbp: number;
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  context?: Record<string, unknown>;
}): Promise<{
  outcome: 'allow' | 'hold' | 'deny';
  status: 'active' | 'risk_pending';
  decision: ListingPublishRiskDecision | null;
}> {
  let decision: ListingPublishRiskDecision | null = null;
  try {
    const evaluate =
      input.evaluator ?? (await resolvePublishRiskEvaluator(input.db));
    decision = await evaluate({
      subjectRef: input.sellerId,
      actionRef: input.listingId,
      amountMinor: Math.round(input.priceGbp * 100),
      currency: 'GBP',
      userId: input.sellerId,
      headers: input.headers ?? {},
      ip: input.ip ?? '',
      context: { listingId: input.listingId, ...(input.context ?? {}) },
    });
  } catch (riskError) {
    logger.error(
      { err: riskError, listingId: input.listingId },
      'listingClone: publish risk evaluation failed — failing open to allow',
    );
  }
  const ownerDecision = decision?.ownerDecision ?? 'allow';
  if (ownerDecision === 'deny') {
    return { outcome: 'deny', status: 'risk_pending', decision };
  }
  return {
    outcome: ownerDecision === 'allow' ? 'allow' : 'hold',
    status: ownerDecision === 'allow' ? 'active' : 'risk_pending',
    decision,
  };
}

/**
 * Best-effort FR-13 bookkeeping — mirrors recordPublishExecution in
 * lib/listingCommandService.ts. Never throws.
 */
export async function recordPublishExecution(
  db: Pool,
  decision: ListingPublishRiskDecision | null,
  listingId: string,
): Promise<void> {
  if (!decision) return;
  try {
    const { recordExecution } = await import('./riskDecision.js');
    await recordExecution(db, {
      decisionId: decision.decisionId,
      ownerService: 'listings',
      executionStatus: 'executed',
      domainEntityType: 'listing',
      domainEntityId: listingId,
    });
  } catch {
    // Execution bookkeeping must never block the lifecycle outcome.
  }
}

// ── The clone ────────────────────────────────────────────────────────────

export interface CloneListingInput {
  /**
   * Status the clone lands on — resolved by the caller AFTER
   * validateListingActivation + the publish risk gate. 'draft' when the
   * source's required fields no longer satisfy the category policy or the
   * operation is sell-similar; 'risk_pending' when the gate held the
   * publish; 'scheduled' is not produced here (scheduling is a separate
   * write on the clone afterwards).
   */
  targetStatus: 'draft' | 'active' | 'risk_pending';
  /** Lineage pointer — set on relist/auto-relist, NULL on duplicates. */
  relistedFromId?: string | null;
  /**
   * Value written to the clone's auto_relist_count. The manual relist and
   * duplicate paths leave the column default (0); performAutoRelist passes
   * `source.auto_relist_count + 1` so the chain caps at the seller's max.
   */
  autoRelistCount?: number;
  /**
   * Relist restores purchasability: a source that sold its last unit
   * (quantity_available 0) relists with 1 — the item physically exists
   * again. Sell-similar copies the count verbatim.
   */
  restoreQuantity?: boolean;
  /** Deterministic id for tests; production leaves it generated. */
  newListingId?: string;
}

export interface CloneListingResult {
  listingId: string;
  status: string;
  /** listing_images rows copied. */
  mediaCopied: number;
  /** media_bindings rows re-pointed at the clone (same assets). */
  bindingsCopied: number;
}

/**
 * Clone a listing row + its media graph inside the caller's transaction.
 * The caller owns every policy decision (status, lineage, risk); this
 * function owns the copy mechanics.
 */
export async function cloneListingRow(
  client: Queryable,
  source: ListingSourceRow,
  input: CloneListingInput,
): Promise<CloneListingResult> {
  const listingId = input.newListingId ?? `lst_${crypto.randomUUID()}`;
  const quantityAvailable =
    input.restoreQuantity === true
      ? Math.max(1, Number(source.quantity_available ?? 1) || 1)
      : Number(source.quantity_available ?? 1) || 1;

  // Wave 80 write-path normalisation — a clone/relist is an INSERT INTO
  // listings, so the copied taxonomy values converge against the canonical
  // vocabulary like every other write path: a legacy source row ('Hobbies &
  // collectables') relists into the canonical spelling ('hobbies') instead
  // of re-propagating the drift. Lenient — unmatched values copy verbatim,
  // and a taxonomy outage degrades to a plain copy.
  const taxonomy = await normaliseListingWriteFields(client, {
    category: source.category,
    subcategory: source.subcategory,
    brand: source.brand,
    size: source.size,
    condition: source.condition,
  });

  await client.query(
    `
      INSERT INTO listings (
        id, seller_id, title, description, price_gbp, image_url,
        status, pause_source, category, subcategory, brand, size, condition,
        original_price_gbp, shipping_method, shipping_payer, min_offer_pct,
        material_composition, weight_kg, sustainability_grade, attributes,
        accepts_offers, quantity_available, sustainability_tags, sale_type,
        shipping_options, return_policy, scheduled_at,
        auto_relist_max, auto_relist_count, relisted_from_id
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, NULL, $8, $9, $10, $11, $12,
        $13, $14, $15, $16,
        $17, $18, $19, $20::jsonb,
        $21, $22, $23, NULL,
        $24::jsonb, $25::jsonb, NULL,
        $26, $27, $28
      )
    `,
    [
      listingId,
      source.seller_id,
      source.title,
      source.description,
      source.price_gbp,
      source.image_url,
      input.targetStatus,
      taxonomy.category ?? null,
      taxonomy.subcategory ?? null,
      taxonomy.brand ?? null,
      taxonomy.size ?? null,
      taxonomy.condition ?? null,
      source.original_price_gbp,
      source.shipping_method,
      source.shipping_payer,
      source.min_offer_pct,
      source.material_composition,
      source.weight_kg,
      source.sustainability_grade,
      // attributes is JSONB NOT NULL DEFAULT '{}' — an absent source map
      // (pre-328 rows) clones as the empty map, never NULL.
      source.attributes == null ? '{}' : JSON.stringify(source.attributes),
      source.accepts_offers ?? true,
      quantityAvailable,
      source.sustainability_tags ?? [],
      // sale_type stays NULL — the clone has not sold; copying 'platform'
      // or 'external' would write a lie onto a live row.
      source.shipping_options == null ? null : JSON.stringify(source.shipping_options),
      source.return_policy == null ? null : JSON.stringify(source.return_policy),
      source.auto_relist_max ?? 0,
      input.autoRelistCount ?? 0,
      input.relistedFromId ?? null,
    ],
  );

  // listing_images rows: same media URLs, new row ids. poster_verified_*
  // copies honestly — the verification describes the poster asset (same
  // URL), not the listing row it hung on.
  const images = await client.query<{ id: string }>(
    `
      INSERT INTO listing_images (
        id, listing_id, image_url, sort_order,
        media_width, media_height, media_type, poster_url,
        blurhash, focal_x, focal_y, poster_verified_at, poster_verified_by
      )
      SELECT
        'limg_' || gen_random_uuid()::text,
        $1,
        image_url, sort_order, media_width, media_height, media_type,
        poster_url, blurhash, focal_x, focal_y,
        poster_verified_at, poster_verified_by
      FROM listing_images
      WHERE listing_id = $2
      RETURNING id
    `,
    [listingId, source.id],
  );

  // media_bindings: re-point each live binding at the clone, same asset —
  // the server-side media copy the brief requires (no re-upload, no
  // re-scan: the asset's lifecycle verdict is already authoritative).
  // Terminal/dead assets are not propagated — binding a quarantined or
  // revoked asset to a new public listing would resurrect media the
  // pipeline already condemned.
  const bindings = await client.query<{ id: string }>(
    `
      INSERT INTO media_bindings (
        id, media_asset_id, owner_id, target_type, target_ref_id, role, sort_order
      )
      SELECT
        'mbind_' || gen_random_uuid()::text,
        mb.media_asset_id, mb.owner_id, 'listing', $1, mb.role, mb.sort_order
      FROM media_bindings mb
      JOIN media_assets ma ON ma.id = mb.media_asset_id
      WHERE mb.target_type = 'listing'
        AND mb.target_ref_id = $2
        AND mb.removed_at IS NULL
        AND ma.status NOT IN ('deleted', 'revoked', 'rejected', 'processing_failed', 'quarantined')
      ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
      DO NOTHING
      RETURNING id
    `,
    [listingId, source.id],
  );

  return {
    listingId,
    status: input.targetStatus,
    mediaCopied: images.rows.length,
    bindingsCopied: bindings.rows.length,
  };
}

// ── Auto-relist ──────────────────────────────────────────────────────────

/**
 * eBay "Auto-relist this item" eligibility (migration 395 columns): the
 * listing may auto-relist while it has not exhausted its configured cap.
 * Pure predicate — safe for sweeps, routes and tests.
 */
export function autoRelistEligible(listing: {
  auto_relist_max?: number | string | null;
  auto_relist_count?: number | string | null;
}): boolean {
  const max = Number(listing.auto_relist_max ?? 0);
  const count = Number(listing.auto_relist_count ?? 0);
  return (
    Number.isFinite(max) &&
    Number.isFinite(count) &&
    max > 0 &&
    count < max
  );
}

export type AutoRelistResult =
  | {
      relisted: true;
      listingId: string;
      status: string;
      fieldsCopied: string[];
    }
  | {
      relisted: false;
      reason:
        | 'not_found'
        | 'auto_relist_cap_reached'
        | 'activation_validation_failed'
        | 'risk_publish_denied';
      missingRequired?: string[];
    };

/**
 * Auto-relist an unsold-ended listing: clone it live and consume one unit
 * of its auto_relist budget.
 *
 * ── DORMANT — no production caller exists ──────────────────────────────
 * This engine is complete, transactional and test-covered, but NOTHING
 * invokes it: the composer's auto-relist toggle was removed honestly
 * (frontend SellEnhanceSection — the promise had no engine behind it),
 * and no "ended unsold" trigger exists anywhere in the platform. That is
 * a property of the status model, not an oversight: fixed-price listings
 * NEVER expire (there is no 'ended' status — R4 §L), and the auction
 * sweep reactivates unsold auction listings in place rather than ending
 * them. A real wiring therefore requires a product decision this codebase
 * deliberately has not made — a terminal-unsold transition (an expiry or
 * an auction-close that lands the LISTING, not the auction, in a terminal
 * state) plus the settle-path call site that would invoke this function
 * when such a transition occurs. Until then: do not invent a timer or a
 * synthetic trigger to feed this — that would fabricate the very promise
 * the toggle was removed for.
 *
 * What a future wiring must provide (so this stays wakeable without
 * archaeology):
 *   1. a terminal-unsold transition on the listing row (new status or an
 *      explicit settle-path hook), and
 *   2. a call here from that transition's owner, passing the listing id.
 * Everything else — budget claim, activation re-validation, publish-risk
 * gate, clone, `listing.auto_relisted` outbox event, seller notification —
 * is already implemented and tested (lib/listingClone.test.ts).
 *
 * Atomicity: the count claim (`auto_relist_count + 1 WHERE count < max`)
 * and the clone insert commit or roll back together, so a crash cannot
 * spend budget without producing the relist (or vice versa). The FOR
 * UPDATE lock plus the claim predicate make concurrent settle paths
 * race-safe — the loser sees cap_reached.
 *
 * The source row keeps its terminal status; the clone carries
 * `auto_relist_count = source + 1` so a relist chain terminates at the
 * seller's max total, not max-per-generation.
 */
export async function performAutoRelist(
  db: Pool,
  listingId: string,
  opts?: {
    evaluatePublishRisk?: ListingPublishRiskEvaluator;
    /** Post-commit notifier — injectable for tests; production default queues the real notification. */
    notify?: (input: {
      sellerId: string;
      sourceListingId: string;
      listingId: string;
      status: string;
    }) => Promise<void> | void;
  },
): Promise<AutoRelistResult> {
  // Preflight (unlocked) — cheap reject before the gate or a tx opens.
  const preflight = await loadListingForClone(db, listingId);
  if (!preflight) return { relisted: false, reason: 'not_found' };
  if (!autoRelistEligible(preflight)) {
    return { relisted: false, reason: 'auto_relist_cap_reached' };
  }

  const imageUrls = await loadListingImageUrls(db, listingId);
  const activation = validateListingActivation(
    buildActivationValues(preflight, imageUrls),
  );
  if (!activation.valid) {
    return {
      relisted: false,
      reason: 'activation_validation_failed',
      missingRequired: activation.missingRequired,
    };
  }

  const gate = await evaluatePublishGate({
    db,
    evaluator: opts?.evaluatePublishRisk,
    listingId,
    sellerId: preflight.seller_id,
    priceGbp: Number(preflight.price_gbp ?? 0),
    context: { reason: 'auto_relist', sourceListingId: listingId },
  });
  if (gate.outcome === 'deny') {
    await recordPublishExecution(db, gate.decision, listingId);
    return { relisted: false, reason: 'risk_publish_denied' };
  }

  const client = await db.connect();
  let result: Extract<AutoRelistResult, { relisted: true }> | null = null;
  try {
    await client.query('BEGIN');
    const source = await loadListingForClone(client, listingId, { forUpdate: true });
    if (!source) {
      await client.query('ROLLBACK');
      return { relisted: false, reason: 'not_found' };
    }

    // Spend one unit of the auto-relist budget — the WHERE predicate is
    // the authoritative eligibility recheck under the row lock.
    const claim = await client.query<{ auto_relist_count: number }>(
      `UPDATE listings
          SET auto_relist_count = auto_relist_count + 1,
              updated_at = NOW()
        WHERE id = $1
          AND auto_relist_count < auto_relist_max
        RETURNING auto_relist_count`,
      [listingId],
    );
    if (!claim.rowCount) {
      await client.query('ROLLBACK');
      return { relisted: false, reason: 'auto_relist_cap_reached' };
    }

    // Re-run activation on the locked row — fields may have moved since
    // preflight. A now-invalid listing stops rather than cloning a draft
    // the seller never asked for.
    const lockedActivation = validateListingActivation(
      buildActivationValues(source, imageUrls),
    );
    if (!lockedActivation.valid) {
      await client.query('ROLLBACK');
      return {
        relisted: false,
        reason: 'activation_validation_failed',
        missingRequired: lockedActivation.missingRequired,
      };
    }

    const clone = await cloneListingRow(client, source, {
      targetStatus: gate.status,
      relistedFromId: listingId,
      autoRelistCount: Number(claim.rows[0].auto_relist_count),
      restoreQuantity: true,
    });
    const fieldsCopied = computeFieldsCopied(source);
    if (clone.mediaCopied > 0) fieldsCopied.push('media');

    await appendDomainEvent(client, {
      aggregateType: 'listing',
      aggregateId: clone.listingId,
      eventType: 'listing.auto_relisted',
      actorId: source.seller_id,
      deduplicationKey: `listing.auto_relisted:${clone.listingId}`,
      payload: {
        sourceListingId: listingId,
        listingId: clone.listingId,
        status: clone.status,
        autoRelistCount: Number(claim.rows[0].auto_relist_count),
        autoRelistMax: Number(source.auto_relist_max ?? 0),
        fieldsCopied,
      },
    });

    await client.query('COMMIT');
    result = {
      relisted: true,
      listingId: clone.listingId,
      status: clone.status,
      fieldsCopied,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  // Every early-return path above returns inside the try — reaching here
  // means COMMIT succeeded and `result` is populated.
  if (!result) {
    return { relisted: false, reason: 'not_found' };
  }

  await recordPublishExecution(db, gate.decision, result.listingId);

  const emitListingNotice =
    opts?.notify ??
    (async ({ sellerId, sourceListingId, listingId: newId, status }) => {
      const { queueUserNotification } = await import('./workerRuntime.js');
      await queueUserNotification({
        userId: sellerId,
        title: status === 'active' ? 'Item auto-relisted' : 'Auto-relist held for review',
        body:
          status === 'active'
            ? 'Your unsold item was automatically relisted and is live again.'
            : 'Your unsold item was automatically relisted but is held for review before going live.',
        eventType: 'listing_auto_relisted',
        payload: { sourceListingId, listingId: newId, status },
        route: { screen: 'ManageListing', params: { listingId: newId } },
        idempotencyKey: `listing-auto-relist-${newId}`,
      });
    });
  try {
    await emitListingNotice({
      sellerId: preflight.seller_id,
      sourceListingId: listingId,
      listingId: result.listingId,
      status: result.status,
    });
  } catch (notifyError) {
    logger.warn(
      { err: notifyError, listingId: result.listingId },
      'listingClone: auto-relist notification failed — clone is durable',
    );
  }

  return result;
}

// ── Scheduled-listing activation sweep ───────────────────────────────────

export interface ScheduledActivationSummary {
  /** Rows the sweep looked at this tick. */
  scanned: number;
  /** scheduled → active. */
  activated: string[];
  /** scheduled → risk_pending (risk gate held the publish). */
  held: string[];
  /** Left 'scheduled' — activation validation failed; logged for the seller to fix. */
  skipped: string[];
  /** scheduled → draft — risk gate denied the publish outright. */
  blocked: string[];
}

const SCHEDULED_ACTIVATION_BATCH = 50;

/**
 * Promote due scheduled listings to 'active'.
 *
 * `status='scheduled' AND scheduled_at <= now` — served by the partial
 * index migration 395 created for exactly this probe. Rows are claimed
 * FOR UPDATE SKIP LOCKED so overlapping sweep ticks (API inline worker +
 * standalone worker during deploy overlap) cannot double-activate.
 *
 * Per-row outcome:
 *   validation fails → stays 'scheduled' (logged; the seller can still
 *     edit + reschedule — eBay lets queued listings be edited)
 *   risk 'deny'      → 'draft' + scheduled_at cleared (a publish that can
 *     never happen must not sit in the queue looking pending)
 *   risk non-allow   → 'risk_pending' — the same honest hold POST
 *     /listings lands on
 *   allow            → 'active', scheduled_at cleared
 *
 * All row mutations + outbox events commit in ONE transaction (mirroring
 * sweepExpiredAuctions' all-or-nothing pass semantics); notifications and
 * index sync run after COMMIT.
 */
export async function activateScheduledListings(
  db: Pool,
  now: Date = new Date(),
  opts?: {
    evaluatePublishRisk?: ListingPublishRiskEvaluator;
    batchSize?: number;
    notify?: (input: {
      sellerId: string;
      listingId: string;
      kind: 'activated' | 'held' | 'blocked';
    }) => Promise<void> | void;
  },
): Promise<ScheduledActivationSummary> {
  const summary: ScheduledActivationSummary = {
    scanned: 0,
    activated: [],
    held: [],
    skipped: [],
    blocked: [],
  };

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const due = await client.query<ListingSourceRow>(
      `SELECT *
         FROM listings
        WHERE status = 'scheduled'
          AND scheduled_at IS NOT NULL
          AND scheduled_at <= $1
        ORDER BY scheduled_at ASC
        LIMIT $2
        FOR UPDATE SKIP LOCKED`,
      [now.toISOString(), opts?.batchSize ?? SCHEDULED_ACTIVATION_BATCH],
    );
    summary.scanned = due.rows.length;

    for (const listing of due.rows) {
      const imageUrls = await loadListingImageUrls(client, listing.id);
      const activation: ListingValidationResult = validateListingActivation(
        buildActivationValues(listing, imageUrls),
      );
      if (!activation.valid) {
        summary.skipped.push(listing.id);
        logger.warn(
          {
            listingId: listing.id,
            missingRequired: activation.missingRequired,
            attributeErrors: activation.attributeErrors,
          },
          'activateScheduledListings: due listing failed activation validation — left scheduled',
        );
        continue;
      }

      const gate = await evaluatePublishGate({
        db,
        evaluator: opts?.evaluatePublishRisk,
        listingId: listing.id,
        sellerId: listing.seller_id,
        priceGbp: Number(listing.price_gbp ?? 0),
        context: { reason: 'scheduled_activation' },
      });

      if (gate.outcome === 'deny') {
        await client.query(
          `UPDATE listings
              SET status = 'draft', scheduled_at = NULL,
                  version = version + 1, updated_at = NOW()
            WHERE id = $1`,
          [listing.id],
        );
        await appendDomainEvent(client, {
          aggregateType: 'listing',
          aggregateId: listing.id,
          eventType: 'listing.schedule_blocked',
          actorId: listing.seller_id,
          deduplicationKey: `listing.schedule_blocked:${listing.id}`,
          payload: { listingId: listing.id, reason: 'risk_publish_denied' },
        });
        summary.blocked.push(listing.id);
        continue;
      }

      const targetStatus = gate.status; // 'active' | 'risk_pending'
      await client.query(
        `UPDATE listings
            SET status = $2, scheduled_at = NULL, pause_source = NULL,
                version = version + 1, updated_at = NOW()
          WHERE id = $1`,
        [listing.id, targetStatus],
      );
      await appendDomainEvent(client, {
        aggregateType: 'listing',
        aggregateId: listing.id,
        eventType:
          targetStatus === 'active' ? 'listing.activated' : 'listing.publish_held',
        actorId: listing.seller_id,
        deduplicationKey: `listing.activated:${listing.id}:${targetStatus}`,
        payload: {
          listingId: listing.id,
          status: targetStatus,
          scheduledAt:
            listing.scheduled_at instanceof Date
              ? listing.scheduled_at.toISOString()
              : listing.scheduled_at,
        },
      });
      if (targetStatus === 'active') summary.activated.push(listing.id);
      else summary.held.push(listing.id);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  // ── Post-commit: search index + notifications (fire-and-forget,
  //    logged never thrown — the status write is durable). ──
  for (const listingId of summary.activated) {
    try {
      const { syncSingleListing } = await import('./searchSync.js');
      void syncSingleListing(db, listingId).catch((syncError) => {
        logger.error(
          { err: syncError, listingId },
          'activateScheduledListings: failed to sync activated listing to search index',
        );
      });
    } catch {
      // searchSync import failure is non-fatal to the sweep.
    }
  }

  const emitListingNotice =
    opts?.notify ??
    (async ({ sellerId, listingId, kind }) => {
      const { queueUserNotification } = await import('./workerRuntime.js');
      const copy =
        kind === 'activated'
          ? {
              title: 'Scheduled listing is live',
              body: 'Your scheduled listing has been published.',
            }
          : kind === 'held'
            ? {
                title: 'Scheduled listing held for review',
                body: 'Your scheduled listing was due to go live but is held for review.',
              }
            : {
                title: 'Scheduled listing could not be published',
                body: 'Your scheduled listing was returned to drafts — it could not be published.',
              };
      const base = {
        userId: sellerId,
        title: copy.title,
        body: copy.body,
        payload: { listingId, kind },
        route: { screen: 'ManageListing', params: { listingId } },
        idempotencyKey: `listing-scheduled-${kind}-${listingId}`,
      };
      if (kind === 'activated') {
        await queueUserNotification({ ...base, eventType: 'listing_scheduled_activated' });
      } else if (kind === 'held') {
        await queueUserNotification({ ...base, eventType: 'listing_scheduled_held' });
      } else {
        await queueUserNotification({ ...base, eventType: 'listing_scheduled_blocked' });
      }
    });

  const sellerById = new Map<string, string>();
  for (const bucket of [summary.activated, summary.held, summary.blocked]) {
    for (const listingId of bucket) {
      if (!sellerById.has(listingId)) {
        const row = await loadListingForClone(db, listingId);
        if (row) sellerById.set(listingId, row.seller_id);
      }
    }
  }
  const notifyKind: Array<[string[], 'activated' | 'held' | 'blocked']> = [
    [summary.activated, 'activated'],
    [summary.held, 'held'],
    [summary.blocked, 'blocked'],
  ];
  for (const [ids, kind] of notifyKind) {
    for (const listingId of ids) {
      const sellerId = sellerById.get(listingId);
      if (!sellerId) continue;
      try {
        await emitListingNotice({ sellerId, listingId, kind });
      } catch (notifyError) {
        logger.warn(
          { err: notifyError, listingId, kind },
          'activateScheduledListings: notification failed — status write is durable',
        );
      }
    }
  }

  return summary;
}
