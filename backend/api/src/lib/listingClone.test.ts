/**
 * Listing clone + lifecycle machinery — unit tests (sellflow-v2 BE2).
 *
 * Fake-pool tests in the listingMarket.test.ts dialect: a stub Queryable
 * records every statement and routes canned rows by regex. The tests pin:
 *   - the clone column manifest (content copies, lifecycle columns reset)
 *   - server-side media copy (listing_images + media_bindings re-pointed
 *     at the SAME assets — no re-upload)
 *   - relist status rules exercised through performAutoRelist
 *   - scheduled-sweep activation/skip/block behaviour
 *   - the auto-relist counter contract (claim + inheritance cap)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import {
  activateScheduledListings,
  autoRelistEligible,
  buildActivationValues,
  cloneListingRow,
  computeFieldsCopied,
  performAutoRelist,
  type ListingSourceRow,
} from './listingClone.js';

type Row = Record<string, unknown>;

function sourceRow(overrides: Partial<ListingSourceRow> = {}): ListingSourceRow {
  return {
    id: 'lst_src',
    seller_id: 'u_seller',
    title: 'Vintage denim jacket',
    description: 'A proper description of the jacket.',
    price_gbp: '45.00',
    image_url: 'https://cdn.example.com/cover.jpg',
    status: 'sold',
    category: 'women',
    subcategory: 'women-clothing',
    brand: 'Levis',
    size: 'M',
    condition: 'Good',
    original_price_gbp: '120.00',
    shipping_method: 'royal_mail',
    shipping_payer: 'buyer',
    material_composition: '100% cotton',
    weight_kg: '0.8',
    sustainability_grade: 'A',
    attributes: { fit: 'regular' },
    min_offer_pct: 10,
    accepts_offers: true,
    quantity_available: 0,
    sustainability_tags: ['vintage'],
    sale_type: 'platform',
    media_frozen_at: null,
    shipping_options: { mode: 'flat', options: [{ key: 'standard', label: 'Standard', priceGbp: 3.49, estimatedDays: '2-4' }], localPickup: false },
    return_policy: { accepted: true, windowDays: 30, refundType: 'money_back', returnShippingPayer: 'buyer' },
    scheduled_at: null,
    auto_relist_max: 2,
    auto_relist_count: 0,
    relisted_from_id: null,
    version: 4,
    ...overrides,
  };
}

function fakeQueryable(
  handlers: Array<{ match: RegExp; rows?: Row[]; rowCount?: number }>,
) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const client = {
    calls,
    released: false,
    release() {
      this.released = true;
    },
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text.trim())) {
        return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
      }
      const handler = handlers.find((h) => h.match.test(text));
      const rows = (handler?.rows ?? []) as T[];
      return {
        rows,
        rowCount: handler?.rowCount ?? rows.length,
      } as QueryResult<T>;
    },
  };
  return client;
}

function fakePool(client: ReturnType<typeof fakeQueryable>) {
  return {
    calls: client.calls,
    async connect() {
      return client as unknown as PoolClient;
    },
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ) {
      return client.query<T>(text, params);
    },
  } as unknown as Pool;
}

const allowRisk = async () => ({ decisionId: 'risk_1', ownerDecision: 'allow' });
const denyRisk = async () => ({ decisionId: 'risk_2', ownerDecision: 'deny' });
const holdRisk = async () => ({ decisionId: 'risk_3', ownerDecision: 'manual_review' });

// ── autoRelistEligible ──────────────────────────────────────────────────

test('autoRelistEligible: count < max is eligible, boundary values are not', () => {
  assert.equal(autoRelistEligible({ auto_relist_max: 3, auto_relist_count: 0 }), true);
  assert.equal(autoRelistEligible({ auto_relist_max: 3, auto_relist_count: 2 }), true);
  assert.equal(autoRelistEligible({ auto_relist_max: 3, auto_relist_count: 3 }), false);
  assert.equal(autoRelistEligible({ auto_relist_max: 0, auto_relist_count: 0 }), false);
  assert.equal(autoRelistEligible({ auto_relist_max: null, auto_relist_count: null }), false);
  // pg returns SMALLINT as number; defensive string tolerance.
  assert.equal(autoRelistEligible({ auto_relist_max: '2' as unknown as number, auto_relist_count: '1' as unknown as number }), true);
});

// ── computeFieldsCopied ─────────────────────────────────────────────────

test('computeFieldsCopied lists only fields that carried a real value', () => {
  const fields = computeFieldsCopied(sourceRow());
  for (const expected of [
    'title', 'description', 'priceGbp', 'imageUrl', 'category', 'subcategory',
    'brand', 'size', 'condition', 'originalPriceGbp', 'shippingMethod',
    'shippingPayer', 'shippingOptions', 'materialComposition', 'weightKg',
    'sustainabilityGrade', 'attributes', 'minOfferPct', 'acceptsOffers',
    'quantityAvailable', 'sustainabilityTags', 'returnPolicy', 'autoRelistMax',
  ]) {
    assert.ok(fields.includes(expected), `fieldsCopied missing ${expected}`);
  }

  const sparse = computeFieldsCopied(
    sourceRow({
      brand: null,
      size: null,
      shipping_options: null,
      return_policy: null,
      sustainability_tags: [],
      attributes: {},
      sale_type: null,
      scheduled_at: null,
      relisted_from_id: null,
      media_frozen_at: null,
    }),
  );
  assert.ok(!sparse.includes('brand'));
  assert.ok(!sparse.includes('size'));
  assert.ok(!sparse.includes('shippingOptions'));
  assert.ok(!sparse.includes('returnPolicy'));
  assert.ok(!sparse.includes('sustainabilityTags'));
  assert.ok(!sparse.includes('attributes'));
  // Lifecycle/system fields are never claimed as copied content.
  assert.ok(!sparse.includes('saleType'));
  assert.ok(!sparse.includes('scheduledAt'));
  assert.ok(!sparse.includes('relistedFromId'));
  assert.ok(!sparse.includes('status'));
});

// ── cloneListingRow ─────────────────────────────────────────────────────

test('cloneListingRow copies content columns, resets lifecycle columns, re-points media at same assets', async () => {
  const client = fakeQueryable([
    { match: /INSERT INTO listing_images/, rows: [{ id: 'limg_1' }, { id: 'limg_2' }] },
    { match: /INSERT INTO media_bindings/, rows: [{ id: 'mbind_1' }] },
  ]);
  const result = await cloneListingRow(client as unknown as PoolClient, sourceRow(), {
    targetStatus: 'active',
    relistedFromId: 'lst_src',
    restoreQuantity: true,
    newListingId: 'lst_clone',
  });

  assert.equal(result.listingId, 'lst_clone');
  assert.equal(result.status, 'active');
  assert.equal(result.mediaCopied, 2);
  assert.equal(result.bindingsCopied, 1);

  const insert = client.calls.find((c) => /INSERT INTO listings/.test(c.text));
  assert.ok(insert, 'listings insert issued');
  const p = insert!.params!;
  // Column order in the INSERT manifest.
  assert.equal(p[0], 'lst_clone'); // id
  assert.equal(p[1], 'u_seller'); // seller_id
  assert.equal(p[6], 'active'); // status
  assert.equal(p[25], 2); // auto_relist_max copied
  assert.equal(p[26], 0); // auto_relist_count default (manual relist)
  assert.equal(p[27], 'lst_src'); // relisted_from_id linkage
  // quantity restored: sold-out source (0) relists with 1 unit.
  assert.equal(p[21], 1);
  // JSONB blobs serialized.
  assert.equal(JSON.parse(p[23] as string).mode, 'flat');
  assert.equal(JSON.parse(p[24] as string).accepted, true);
  // SQL literal resets: pause_source NULL, sale_type NULL, scheduled_at NULL.
  assert.ok(/VALUES \([\s\S]*NULL, \$8/.test(insert!.text) || /pause_source/.test(insert!.text));
  assert.match(insert!.text, /NULL,\s*\n?\s*\$24::jsonb, \$25::jsonb, NULL,/, 'sale_type + scheduled_at reset to NULL inline');

  // Media copy re-points the SAME assets — INSERT…SELECT, no per-asset writes.
  const images = client.calls.find((c) => /INSERT INTO listing_images/.test(c.text));
  assert.ok(images);
  assert.match(images!.text, /FROM listing_images\s+WHERE listing_id = \$2/);
  assert.deepEqual(images!.params, ['lst_clone', 'lst_src']);

  const bindings = client.calls.find((c) => /INSERT INTO media_bindings/.test(c.text));
  assert.ok(bindings);
  assert.match(bindings!.text, /JOIN media_assets ma/);
  assert.match(bindings!.text, /ma\.status NOT IN \('deleted', 'revoked', 'rejected', 'processing_failed', 'quarantined'\)/);
  assert.deepEqual(bindings!.params, ['lst_clone', 'lst_src']);
});

test('cloneListingRow duplicate keeps quantity verbatim and NULL lineage', async () => {
  const client = fakeQueryable([]);
  await cloneListingRow(client as unknown as PoolClient, sourceRow({ quantity_available: 3 }), {
    targetStatus: 'draft',
    relistedFromId: null,
    newListingId: 'lst_dup',
  });
  const insert = client.calls.find((c) => /INSERT INTO listings/.test(c.text))!;
  assert.equal(insert.params![6], 'draft');
  assert.equal(insert.params![21], 3); // quantity verbatim (no restore)
  assert.equal(insert.params![27], null); // no lineage on sell-similar
});

// ── performAutoRelist ───────────────────────────────────────────────────

test('performAutoRelist: eligible listing clones active, claims count, inherits count+1', async () => {
  const client = fakeQueryable([
    // preflight + locked SELECT *
    { match: /SELECT \* FROM listings/, rows: [sourceRow()] },
    { match: /FROM listing_images/, rows: [{ image_url: 'https://cdn.example.com/cover.jpg' }] },
    { match: /auto_relist_count = auto_relist_count \+ 1/, rows: [{ auto_relist_count: 1 }] },
    { match: /INSERT INTO listing_images/, rows: [{ id: 'limg_1' }] },
    { match: /INSERT INTO media_bindings/, rows: [{ id: 'mbind_1' }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'evt_1' }] },
  ]);
  const notifications: Row[] = [];
  const result = await performAutoRelist(fakePool(client), 'lst_src', {
    evaluatePublishRisk: allowRisk,
    notify: (n) => {
      notifications.push(n as unknown as Row);
    },
  });

  assert.equal(result.relisted, true);
  if (result.relisted) {
    assert.equal(result.status, 'active');
    assert.ok(result.fieldsCopied.includes('media'));
  }
  // Budget claimed on the source before cloning.
  const claim = client.calls.find((c) => /auto_relist_count = auto_relist_count \+ 1/.test(c.text));
  assert.ok(claim);
  assert.match(claim!.text, /auto_relist_count < auto_relist_max/);
  // Clone inherits source+1 so the chain caps at the seller's max total.
  const insert = client.calls.find((c) => /INSERT INTO listings/.test(c.text))!;
  assert.equal(insert.params![26], 1); // auto_relist_count = claimed value
  assert.equal(insert.params![27], 'lst_src'); // lineage
  // Outbox event staged on the same tx — event_type is param $4.
  const outbox = client.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text));
  assert.ok(outbox);
  assert.equal(outbox!.params![3], 'listing.auto_relisted');
  // Seller notified post-commit.
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].sellerId, 'u_seller');
});

test('performAutoRelist: exhausted budget refuses before any write', async () => {
  const client = fakeQueryable([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ auto_relist_max: 1, auto_relist_count: 1 })] },
  ]);
  const result = await performAutoRelist(fakePool(client), 'lst_src', {
    evaluatePublishRisk: allowRisk,
  });
  assert.deepEqual(result, { relisted: false, reason: 'auto_relist_cap_reached' });
  assert.ok(!client.calls.some((c) => /INSERT INTO listings/.test(c.text)));
});

test('performAutoRelist: risk deny refuses and records no clone', async () => {
  const client = fakeQueryable([
    { match: /SELECT \* FROM listings/, rows: [sourceRow()] },
    { match: /FROM listing_images/, rows: [{ image_url: 'x' }] },
  ]);
  const result = await performAutoRelist(fakePool(client), 'lst_src', {
    evaluatePublishRisk: denyRisk,
    notify: () => {
      throw new Error('must not notify');
    },
  });
  assert.deepEqual(result, { relisted: false, reason: 'risk_publish_denied' });
  assert.ok(!client.calls.some((c) => /INSERT INTO listings/.test(c.text)));
});

test('performAutoRelist: risk hold clones to risk_pending, never active', async () => {
  const client = fakeQueryable([
    { match: /SELECT \* FROM listings/, rows: [sourceRow()] },
    { match: /FROM listing_images/, rows: [] },
    { match: /auto_relist_count = auto_relist_count \+ 1/, rows: [{ auto_relist_count: 1 }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'evt_1' }] },
  ]);
  const result = await performAutoRelist(fakePool(client), 'lst_src', {
    evaluatePublishRisk: holdRisk,
    notify: () => undefined,
  });
  assert.equal(result.relisted, true);
  if (result.relisted) assert.equal(result.status, 'risk_pending');
});

test('performAutoRelist: incomplete source refuses with missing fields', async () => {
  const client = fakeQueryable([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ title: null, image_url: null })] },
    { match: /FROM listing_images/, rows: [] },
  ]);
  const result = await performAutoRelist(fakePool(client), 'lst_src', {
    evaluatePublishRisk: allowRisk,
  });
  assert.equal(result.relisted, false);
  if (!result.relisted) {
    assert.equal(result.reason, 'activation_validation_failed');
    assert.ok(result.missingRequired!.includes('title'));
    assert.ok(result.missingRequired!.includes('images'));
  }
});

// ── activateScheduledListings ───────────────────────────────────────────

function scheduledRow(overrides: Partial<ListingSourceRow> = {}) {
  return sourceRow({
    id: 'lst_sched',
    status: 'scheduled',
    scheduled_at: new Date(Date.now() - 60_000).toISOString(),
    auto_relist_max: 0,
    ...overrides,
  });
}

test('activateScheduledListings: due + valid listing promotes to active with outbox', async () => {
  const client = fakeQueryable([
    { match: /status = 'scheduled'[\s\S]*FOR UPDATE SKIP LOCKED/, rows: [scheduledRow()] },
    { match: /FROM listing_images/, rows: [{ image_url: 'https://cdn.example.com/cover.jpg' }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'evt_1' }] },
    // post-commit seller re-read
    { match: /SELECT \* FROM listings WHERE id = \$1 LIMIT 1$/, rows: [scheduledRow()] },
  ]);
  const notes: Row[] = [];
  const summary = await activateScheduledListings(fakePool(client), new Date(), {
    evaluatePublishRisk: allowRisk,
    notify: (n) => {
      notes.push(n as unknown as Row);
    },
  });

  assert.equal(summary.scanned, 1);
  assert.deepEqual(summary.activated, ['lst_sched']);
  assert.deepEqual(summary.skipped, []);
  const update = client.calls.find((c) => /UPDATE listings[\s\S]*SET status = \$2/.test(c.text));
  assert.ok(update);
  assert.deepEqual(update!.params, ['lst_sched', 'active']);
  assert.match(update!.text, /scheduled_at = NULL/);
  const outbox = client.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text));
  assert.equal(outbox!.params![3], 'listing.activated');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].kind, 'activated');
});

test('activateScheduledListings: validation failure stays scheduled and counts as skipped', async () => {
  const client = fakeQueryable([
    {
      match: /status = 'scheduled'[\s\S]*FOR UPDATE SKIP LOCKED/,
      rows: [scheduledRow({ title: null, image_url: null })],
    },
    { match: /FROM listing_images/, rows: [] },
  ]);
  const summary = await activateScheduledListings(fakePool(client), new Date(), {
    evaluatePublishRisk: allowRisk,
    notify: () => undefined,
  });
  assert.deepEqual(summary.skipped, ['lst_sched']);
  assert.deepEqual(summary.activated, []);
  // No status write, no outbox — the row is left queued for the seller to fix.
  assert.ok(!client.calls.some((c) => /UPDATE listings/.test(c.text)));
  assert.ok(!client.calls.some((c) => /INSERT INTO domain_outbox/.test(c.text)));
});

test('activateScheduledListings: risk hold lands risk_pending; deny returns to draft', async () => {
  const held = fakeQueryable([
    { match: /FOR UPDATE SKIP LOCKED/, rows: [scheduledRow()] },
    { match: /FROM listing_images/, rows: [{ image_url: 'x' }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'e1' }] },
  ]);
  const heldSummary = await activateScheduledListings(fakePool(held), new Date(), {
    evaluatePublishRisk: holdRisk,
    notify: () => undefined,
  });
  assert.deepEqual(heldSummary.held, ['lst_sched']);
  const heldUpdate = held.calls.find((c) => /SET status = \$2/.test(c.text))!;
  assert.equal(heldUpdate.params![1], 'risk_pending');

  const denied = fakeQueryable([
    { match: /FOR UPDATE SKIP LOCKED/, rows: [scheduledRow()] },
    { match: /FROM listing_images/, rows: [{ image_url: 'x' }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'e2' }] },
  ]);
  const deniedSummary = await activateScheduledListings(fakePool(denied), new Date(), {
    evaluatePublishRisk: denyRisk,
    notify: () => undefined,
  });
  assert.deepEqual(deniedSummary.blocked, ['lst_sched']);
  const deniedUpdate = denied.calls.find((c) => /SET status = 'draft'/.test(c.text));
  assert.ok(deniedUpdate, 'denied scheduled listing parked back on draft');
  const blockedEvent = denied.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text));
  assert.equal(blockedEvent!.params![3], 'listing.schedule_blocked');
});

test('activateScheduledListings: empty queue is a no-op', async () => {
  const client = fakeQueryable([{ match: /FOR UPDATE SKIP LOCKED/, rows: [] }]);
  const summary = await activateScheduledListings(fakePool(client), new Date(), {
    evaluatePublishRisk: allowRisk,
  });
  assert.equal(summary.scanned, 0);
  assert.ok(!client.calls.some((c) => /UPDATE listings/.test(c.text)));
});

// ── buildActivationValues ───────────────────────────────────────────────

test('buildActivationValues falls back to cover image_url when no listing_images rows', () => {
  const values = buildActivationValues(sourceRow(), []);
  assert.deepEqual(values.images, ['https://cdn.example.com/cover.jpg']);
  const none = buildActivationValues(sourceRow({ image_url: null }), []);
  assert.equal(none.images, null);
  assert.equal(none.price, 45);
  assert.deepEqual(none.attributes, { fit: 'regular' });
});
