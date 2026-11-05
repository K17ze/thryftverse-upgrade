/**
 * Listing lifecycle endpoints — route-layer tests (sellflow-v2 BE2).
 *
 * Fastify inject + fake pool in the listingMarket.test.ts dialect. The
 * tests pin the seller-ownership contract, the relist status rules
 * (draft/active/risk_pending/held/denied), the schedule bounds via BE1's
 * real validateScheduledAt, and the claim-then-store idempotency replay.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { registerListingLifecycleRoutes } from './listingLifecycle.js';
import type { ListingSourceRow } from '../lib/listingClone.js';

const SELLER = 'u_seller';
const OTHER = 'u_other';

type Row = Record<string, unknown>;

function sourceRow(overrides: Partial<ListingSourceRow> = {}): ListingSourceRow {
  return {
    id: 'lst_src',
    seller_id: SELLER,
    title: 'Vintage denim jacket',
    description: 'A proper description of the jacket.',
    price_gbp: '45.00',
    image_url: 'https://cdn.example.com/cover.jpg',
    status: 'sold',
    category: 'women',
    subcategory: 'women-clothing',
    brand: null,
    size: null,
    condition: 'Good',
    original_price_gbp: null,
    shipping_method: 'royal_mail',
    shipping_payer: 'buyer',
    material_composition: null,
    weight_kg: null,
    sustainability_grade: null,
    attributes: {},
    min_offer_pct: null,
    accepts_offers: true,
    quantity_available: 0,
    sustainability_tags: [],
    sale_type: 'platform',
    media_frozen_at: null,
    shipping_options: null,
    return_policy: null,
    scheduled_at: null,
    auto_relist_max: 0,
    auto_relist_count: 0,
    relisted_from_id: null,
    version: 4,
    ...overrides,
  };
}

function fakeClient(
  handlers: Array<{ match: RegExp; rows?: Row[]; rowCount?: number }>,
) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  return {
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
}

function fakePool(client: ReturnType<typeof fakeClient>) {
  return {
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

function buildApp(opts: {
  client: ReturnType<typeof fakeClient>;
  authUser?: { userId: string; role: string } | null;
  evaluatePublishRisk?: (input: unknown) => Promise<{ decisionId: string; ownerDecision: string }>;
  activated?: Row[];
}) {
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    const authUser = opts.authUser === undefined ? { userId: SELLER, role: 'user' } : opts.authUser;
    if (authUser) {
      request.authUser = { userId: authUser.userId, role: authUser.role, sessionId: 's1' } as never;
    }
  });
  registerListingLifecycleRoutes({
    app,
    db: fakePool(opts.client),
    evaluatePublishRisk: opts.evaluatePublishRisk,
    onListingActivated: opts.activated
      ? (input) => {
          opts.activated!.push(input as unknown as Row);
        }
      : undefined,
  });
  return app;
}

const allowRisk = async () => ({ decisionId: 'risk_1', ownerDecision: 'allow' });
const denyRisk = async () => ({ decisionId: 'risk_2', ownerDecision: 'deny' });
const holdRisk = async () => ({ decisionId: 'risk_3', ownerDecision: 'manual_review' });

/** Standard handler set for a clone-producing flow. `extra` handlers win
 *  over the defaults so tests can override a single query's rows. */
function cloneHandlers(source: ListingSourceRow, extra: Array<{ match: RegExp; rows?: Row[] }> = []) {
  return [
    ...extra,
    { match: /SELECT \* FROM listings/, rows: [source as unknown as Row] },
    { match: /FROM listing_images\s+WHERE listing_id/, rows: [{ image_url: 'https://cdn.example.com/cover.jpg' }] },
    { match: /INSERT INTO listing_images/, rows: [{ id: 'limg_1' }] },
    { match: /INSERT INTO media_bindings/, rows: [{ id: 'mbind_1' }] },
    { match: /INSERT INTO domain_outbox/, rows: [{ id: 'evt_1' }] },
  ];
}

// ── relist ───────────────────────────────────────────────────────────────

test('relist: unauthenticated → 401', async () => {
  const client = fakeClient([]);
  const app = buildApp({ client, authUser: null });
  const res = await app.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('relist: missing/deleted source → 404; other seller → 403; non-relistable → 409', async () => {
  for (const [rows, expectCode] of [
    [[], 404],
    [[sourceRow({ status: 'deleted' }) as unknown as Row], 404],
  ] as Array<[Row[], number]>) {
    const client = fakeClient([{ match: /SELECT \* FROM listings/, rows }]);
    const app = buildApp({ client });
    const res = await app.inject({ method: 'POST', url: '/listings/lst_x/relist', payload: {} });
    assert.equal(res.statusCode, expectCode);
    await app.close();
  }

  const notMine = fakeClient([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ seller_id: OTHER }) as unknown as Row] },
  ]);
  const app403 = buildApp({ client: notMine });
  const res403 = await app403.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(res403.statusCode, 403);
  assert.equal(res403.json().code, 'FORBIDDEN_OWNERSHIP');
  await app403.close();

  for (const status of ['active', 'draft', 'risk_pending', 'scheduled']) {
    const client = fakeClient([
      { match: /SELECT \* FROM listings/, rows: [sourceRow({ status }) as unknown as Row] },
      { match: /FROM listing_images/, rows: [] },
    ]);
    const app = buildApp({ client });
    const res = await app.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
    assert.equal(res.statusCode, 409, `status ${status} must reject`);
    assert.equal(res.json().code, 'LISTING_NOT_RELISTABLE');
    assert.equal(res.json().currentStatus, status);
    await app.close();
  }
});

test('relist: complete sold source → 201 active clone with lineage + fieldsCopied', async () => {
  const client = fakeClient(cloneHandlers(sourceRow()));
  const activated: Row[] = [];
  const app = buildApp({ client, evaluatePublishRisk: allowRisk, activated });
  const res = await app.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(res.statusCode, 201);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.status, 'active');
  assert.ok(body.listingId.startsWith('lst_'));
  assert.ok(body.fieldsCopied.includes('title'));
  assert.ok(body.fieldsCopied.includes('media'));
  assert.ok(body.fieldsNotCopied.includes('watchers'));
  // Clone insert carries relisted_from_id = source and quantity restored.
  const insert = client.calls.find((c) => /INSERT INTO listings/.test(c.text))!;
  assert.equal(insert.params![27], 'lst_src');
  assert.equal(insert.params![21], 1);
  assert.equal(insert.params![6], 'active');
  // Outbox + activation fan-out — event_type is param $4.
  assert.equal(
    client.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text))!.params![3],
    'listing.relisted',
  );
  assert.equal(activated.length, 1);
  await app.close();
});

test('relist: incomplete source → 201 draft clone (no risk evaluation)', async () => {
  const client = fakeClient(
    cloneHandlers(sourceRow({ title: null, image_url: null }), [
      { match: /FROM listing_images\s+WHERE listing_id/, rows: [] },
    ]),
  );
  let riskCalled = false;
  const app = buildApp({
    client,
    evaluatePublishRisk: async (input) => {
      riskCalled = true;
      return allowRisk();
    },
  });
  const res = await app.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(res.statusCode, 201);
  const body = res.json();
  assert.equal(body.status, 'draft');
  assert.ok(body.missingRequired.includes('title'));
  assert.equal(riskCalled, false, 'incomplete clone must skip the publish gate');
  await app.close();
});

test('relist: risk deny → 403, no clone; risk hold → 201 risk_pending', async () => {
  const denied = fakeClient(cloneHandlers(sourceRow()));
  const appDeny = buildApp({ client: denied, evaluatePublishRisk: denyRisk });
  const resDeny = await appDeny.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(resDeny.statusCode, 403);
  assert.equal(resDeny.json().code, 'RISK_PUBLISH_DENIED');
  assert.ok(!denied.calls.some((c) => /INSERT INTO listings/.test(c.text)));
  await appDeny.close();

  const held = fakeClient(cloneHandlers(sourceRow()));
  const appHold = buildApp({ client: held, evaluatePublishRisk: holdRisk });
  const resHold = await appHold.inject({ method: 'POST', url: '/listings/lst_src/relist', payload: {} });
  assert.equal(resHold.statusCode, 201);
  assert.equal(resHold.json().status, 'risk_pending');
  await appHold.close();
});

test('relist: idempotency replay returns the stored response; mismatched key 409s', async () => {
  const replay = fakeClient(
    cloneHandlers(sourceRow(), [
      {
        match: /INSERT INTO listing_lifecycle_idempotency/,
        rows: [
          {
            id: 7,
            response_status: 201,
            response_body: { ok: true, listingId: 'lst_first', status: 'draft', fieldsCopied: [] },
            request_hash: 'different-hash',
          },
        ],
      },
    ]),
  );
  const appMismatch = buildApp({ client: replay, evaluatePublishRisk: allowRisk });
  const resMismatch = await appMismatch.inject({
    method: 'POST',
    url: '/listings/lst_src/relist',
    payload: { idempotencyKey: 'key-1' },
  });
  assert.equal(resMismatch.statusCode, 409);
  assert.equal(resMismatch.json().code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
  await appMismatch.close();

  // Matching replay — compute the same requestHash the route computes.
  const { createHash } = await import('node:crypto');
  const requestHash = createHash('sha256')
    .update(JSON.stringify({ operation: 'relist', listingId: 'lst_src' }))
    .digest('hex');
  const storedBody = { ok: true, listingId: 'lst_first', status: 'draft', fieldsCopied: ['title'] };
  const replayOk = fakeClient(
    cloneHandlers(sourceRow(), [
      {
        match: /INSERT INTO listing_lifecycle_idempotency/,
        rows: [{ id: 7, response_status: 201, response_body: storedBody, request_hash: requestHash }],
      },
    ]),
  );
  const appReplay = buildApp({ client: replayOk, evaluatePublishRisk: allowRisk });
  const resReplay = await appReplay.inject({
    method: 'POST',
    url: '/listings/lst_src/relist',
    payload: { idempotencyKey: 'key-1' },
  });
  assert.equal(resReplay.statusCode, 201);
  assert.equal(resReplay.json().listingId, 'lst_first');
  // Replay must not produce a second clone.
  assert.ok(!replayOk.calls.some((c) => /INSERT INTO listings/.test(c.text)));
  await appReplay.close();
});

// ── duplicate ────────────────────────────────────────────────────────────

test('duplicate: sold source → 201 draft clone, NULL lineage, verbatim quantity', async () => {
  const client = fakeClient(cloneHandlers(sourceRow({ quantity_available: 3 })));
  const app = buildApp({ client });
  const res = await app.inject({ method: 'POST', url: '/listings/lst_src/duplicate', payload: {} });
  assert.equal(res.statusCode, 201);
  const body = res.json();
  assert.equal(body.status, 'draft');
  const insert = client.calls.find((c) => /INSERT INTO listings/.test(c.text))!;
  assert.equal(insert.params![27], null); // no lineage on sell-similar
  assert.equal(insert.params![21], 3); // verbatim quantity
  assert.equal(
    client.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text))!.params![3],
    'listing.duplicated',
  );
  await app.close();
});

test('duplicate: deleted source → 404; another seller → 403', async () => {
  const deleted = fakeClient([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ status: 'deleted' }) as unknown as Row] },
  ]);
  const app404 = buildApp({ client: deleted });
  const res404 = await app404.inject({ method: 'POST', url: '/listings/lst_src/duplicate', payload: {} });
  assert.equal(res404.statusCode, 404);
  await app404.close();

  const notMine = fakeClient([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ seller_id: OTHER }) as unknown as Row] },
  ]);
  const app403 = buildApp({ client: notMine });
  const res403 = await app403.inject({ method: 'POST', url: '/listings/lst_src/duplicate', payload: {} });
  assert.equal(res403.statusCode, 403);
  await app403.close();
});

// ── schedule / unschedule ────────────────────────────────────────────────

const FUTURE = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

test('schedule: draft + future timestamp → scheduled with activation readiness', async () => {
  const client = fakeClient(
    cloneHandlers(sourceRow({ status: 'draft' })),
  );
  const app = buildApp({ client });
  const res = await app.inject({
    method: 'POST',
    url: '/listings/lst_src/schedule',
    payload: { scheduledAt: FUTURE },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, 'scheduled');
  assert.equal(body.scheduledAt, FUTURE);
  assert.equal(body.activationReady, true);
  const update = client.calls.find((c) => /UPDATE listings[\s\S]*'scheduled'/.test(c.text));
  assert.ok(update);
  assert.equal(update!.params![1], FUTURE);
  assert.equal(
    client.calls.find((c) => /INSERT INTO domain_outbox/.test(c.text))!.params![3],
    'listing.scheduled',
  );
  await app.close();
});

test('schedule: reports missing required fields honestly instead of refusing', async () => {
  const client = fakeClient(
    cloneHandlers(sourceRow({ status: 'draft', title: null, image_url: null }), [
      { match: /FROM listing_images\s+WHERE listing_id/, rows: [] },
    ]),
  );
  const app = buildApp({ client });
  const res = await app.inject({
    method: 'POST',
    url: '/listings/lst_src/schedule',
    payload: { scheduledAt: FUTURE },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().activationReady, false);
  assert.ok(res.json().missingRequired.includes('title'));
  await app.close();
});

test('schedule: past timestamp and >21d horizon reject 422 via BE1 validator', async () => {
  for (const [when, code] of [
    [new Date(Date.now() - 1000).toISOString(), 'scheduled_at_not_future'],
    [new Date(Date.now() + 22 * 24 * 3600 * 1000).toISOString(), 'scheduled_at_too_far'],
    ['not-a-date', 'scheduled_at_invalid'],
  ] as Array<[string, string]>) {
    const client = fakeClient([]);
    const app = buildApp({ client });
    const res = await app.inject({
      method: 'POST',
      url: '/listings/lst_src/schedule',
      payload: { scheduledAt: when },
    });
    assert.equal(res.statusCode, 422, `${when} must reject`);
    assert.equal(res.json().code, code);
    assert.equal(res.json().field, 'scheduledAt');
    await app.close();
  }
});

test('schedule: non-draft/non-scheduled status → 409', async () => {
  const client = fakeClient([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ status: 'active' }) as unknown as Row] },
  ]);
  const app = buildApp({ client });
  const res = await app.inject({
    method: 'POST',
    url: '/listings/lst_src/schedule',
    payload: { scheduledAt: FUTURE },
  });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, 'LISTING_NOT_SCHEDULABLE');
  await app.close();
});

test('unschedule: scheduled → draft clears scheduled_at; other status → 409', async () => {
  const scheduled = fakeClient(
    cloneHandlers(sourceRow({ status: 'scheduled', scheduled_at: FUTURE })),
  );
  const app = buildApp({ client: scheduled });
  const res = await app.inject({ method: 'POST', url: '/listings/lst_src/unschedule', payload: {} });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, 'draft');
  const update = scheduled.calls.find((c) => /SET status = 'draft', scheduled_at = NULL/.test(c.text));
  assert.ok(update);
  await app.close();

  const active = fakeClient([
    { match: /SELECT \* FROM listings/, rows: [sourceRow({ status: 'active' }) as unknown as Row] },
  ]);
  const app409 = buildApp({ client: active });
  const res409 = await app409.inject({ method: 'POST', url: '/listings/lst_src/unschedule', payload: {} });
  assert.equal(res409.statusCode, 409);
  assert.equal(res409.json().code, 'LISTING_NOT_SCHEDULED');
  await app409.close();
});
