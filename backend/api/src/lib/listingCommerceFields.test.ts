import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  LISTING_SCHEDULE_MAX_DAYS_AHEAD,
  LISTING_SHIPPING_OPTION_LIMIT,
  listingAutoRelistMaxSchema,
  listingReturnPolicySchema,
  listingScheduledAtSchema,
  listingShippingOptionsSchema,
  resolvePdpReturnPolicy,
  serializeListingCommerceFields,
  validateAutoRelistMax,
  validateReturnPolicy,
  validateScheduledAt,
  validateShippingOptions,
} from './listingCommerceFields.js';
import {
  LISTING_EDIT_PATCH_COLUMNS,
  listingEditPatchSchema,
  listingPatchSchema,
} from './listingPatch.js';

const GAP_SHIPPING = {
  mode: 'flat',
  options: [
    { key: 'standard', label: 'Standard delivery', priceGbp: 3.49, estimatedDays: '2-4' },
  ],
  dispatchDays: 1,
  localPickup: false,
};

const GAP_RETURN_POLICY = {
  accepted: true,
  windowDays: 30,
  refundType: 'money_back',
  returnShippingPayer: 'buyer',
};

// ── validateShippingOptions ─────────────────────────────────────────────

test('shipping options: GAP canonical shape validates and normalises', () => {
  const result = validateShippingOptions(GAP_SHIPPING);
  assert.deepEqual(result, { ok: true, value: GAP_SHIPPING });
});

test('shipping options: defaults localPickup to false and tolerates absent dispatchDays', () => {
  const result = validateShippingOptions({
    mode: 'calculated',
    options: [
      { key: 'express', label: 'Express', priceGbp: 9.99, estimatedDays: '1' },
    ],
  });
  assert.ok(result.ok);
  assert.deepEqual(result.value, {
    mode: 'calculated',
    options: [{ key: 'express', label: 'Express', priceGbp: 9.99, estimatedDays: '1' }],
    localPickup: false,
  });
  assert.equal('dispatchDays' in result.value, false);
});

test('shipping options: free mode allows an empty options array', () => {
  const result = validateShippingOptions({
    mode: 'free',
    options: [],
    dispatchDays: 2,
    localPickup: false,
  });
  assert.ok(result.ok);
  assert.equal(result.value.mode, 'free');
  assert.deepEqual(result.value.options, []);
});

test('shipping options: flat and calculated modes require at least one option', () => {
  for (const mode of ['flat', 'calculated'] as const) {
    const result = validateShippingOptions({ mode, options: [] });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, 'missing_options');
  }
});

test('shipping options: multiple options validate and preserve order', () => {
  const result = validateShippingOptions({
    mode: 'flat',
    options: [
      { key: 'standard', label: 'Standard', priceGbp: 3.49, estimatedDays: '2-4' },
      { key: 'express', label: 'Express', priceGbp: 8.99, estimatedDays: '1' },
    ],
    dispatchDays: 0,
    localPickup: true,
  });
  assert.ok(result.ok);
  assert.equal(result.value.options.length, 2);
  assert.equal(result.value.options[1].key, 'express');
  assert.equal(result.value.localPickup, true);
  assert.equal(result.value.dispatchDays, 0);
});

test('shipping options: rejects non-objects, bad modes and unknown keys', () => {
  for (const bad of [null, undefined, 42, 'flat', []]) {
    const result = validateShippingOptions(bad);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, 'invalid_type');
  }
  const badMode = validateShippingOptions({ mode: 'carrier-pigeon', options: [] });
  assert.equal(badMode.ok, false);
  if (!badMode.ok) assert.equal(badMode.error.code, 'invalid_mode');

  const unknownTop = validateShippingOptions({ ...GAP_SHIPPING, courier: 'dhl' });
  assert.equal(unknownTop.ok, false);
  if (!unknownTop.ok) {
    assert.equal(unknownTop.error.code, 'unknown_field');
    assert.equal(unknownTop.error.field, 'courier');
  }

  const unknownOptionKey = validateShippingOptions({
    mode: 'flat',
    options: [{ key: 'std', label: 'Std', priceGbp: 1, estimatedDays: '3', weight: '1kg' }],
  });
  assert.equal(unknownOptionKey.ok, false);
  if (!unknownOptionKey.ok) {
    assert.equal(unknownOptionKey.error.code, 'unknown_field');
    assert.equal(unknownOptionKey.error.field, 'options.0.weight');
  }
});

test('shipping options: rejects non-array options and over-limit arrays', () => {
  const notArray = validateShippingOptions({ mode: 'flat', options: 'standard' });
  assert.equal(notArray.ok, false);
  if (!notArray.ok) assert.equal(notArray.error.code, 'invalid_option');

  const options = Array.from({ length: LISTING_SHIPPING_OPTION_LIMIT + 1 }, (_, i) => ({
    key: `k${i}`,
    label: `Option ${i}`,
    priceGbp: 1,
    estimatedDays: '2',
  }));
  const overLimit = validateShippingOptions({ mode: 'flat', options });
  assert.equal(overLimit.ok, false);
  if (!overLimit.ok) assert.equal(overLimit.error.code, 'too_many_options');
});

test('shipping options: field-level rejects carry the offending path', () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ mode: 'flat', options: [{ key: '', label: 'L', priceGbp: 1, estimatedDays: '2' }] }, 'options.0.key'],
    [{ mode: 'flat', options: [{ key: 'k', label: '', priceGbp: 1, estimatedDays: '2' }] }, 'options.0.label'],
    [{ mode: 'flat', options: [{ key: 'k', label: 'L', priceGbp: -1, estimatedDays: '2' }] }, 'options.0.priceGbp'],
    [{ mode: 'flat', options: [{ key: 'k', label: 'L', priceGbp: 'free', estimatedDays: '2' }] }, 'options.0.priceGbp'],
    [{ mode: 'flat', options: [{ key: 'k', label: 'L', priceGbp: Number.NaN, estimatedDays: '2' }] }, 'options.0.priceGbp'],
    [{ mode: 'flat', options: [{ key: 'k', label: 'L', priceGbp: 1, estimatedDays: '' }] }, 'options.0.estimatedDays'],
    [{ mode: 'flat', options: [{ key: 'k', label: 'L', priceGbp: 1 }] }, 'options.0.estimatedDays'],
  ];
  for (const [input, field] of cases) {
    const result = validateShippingOptions(input);
    assert.equal(result.ok, false, JSON.stringify(input));
    if (!result.ok) {
      assert.equal(result.error.code, 'invalid_option');
      assert.equal(result.error.field, field);
    }
  }
});

test('shipping options: dispatchDays must be an integer 0..30', () => {
  for (const dispatchDays of [-1, 31, 1.5, '3']) {
    const result = validateShippingOptions({ ...GAP_SHIPPING, dispatchDays });
    assert.equal(result.ok, false, String(dispatchDays));
    if (!result.ok) {
      assert.equal(result.error.code, 'invalid_dispatch_days');
      assert.equal(result.error.field, 'dispatchDays');
    }
  }
  assert.ok(validateShippingOptions({ ...GAP_SHIPPING, dispatchDays: 0 }).ok);
  assert.ok(validateShippingOptions({ ...GAP_SHIPPING, dispatchDays: 30 }).ok);
});

test('shipping options: localPickup must be a boolean', () => {
  const result = validateShippingOptions({ ...GAP_SHIPPING, localPickup: 'yes' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'invalid_local_pickup');
});

// ── validateReturnPolicy ────────────────────────────────────────────────

test('return policy: GAP canonical shape validates', () => {
  const result = validateReturnPolicy(GAP_RETURN_POLICY);
  assert.deepEqual(result, { ok: true, value: GAP_RETURN_POLICY });
});

test('return policy: accepted:false normalises away the detail fields', () => {
  const result = validateReturnPolicy({
    accepted: false,
    windowDays: 30,
    refundType: 'money_back',
    returnShippingPayer: 'seller',
  });
  assert.deepEqual(result, { ok: true, value: { accepted: false } });
});

test('return policy: every allowed window validates', () => {
  for (const windowDays of [14, 30, 60] as const) {
    const result = validateReturnPolicy({ ...GAP_RETURN_POLICY, windowDays });
    assert.ok(result.ok);
    if (result.ok) assert.equal(result.value.windowDays, windowDays);
  }
});

test('return policy: rejects non-objects, non-boolean accepted and unknown keys', () => {
  for (const bad of [null, 0, 'yes', []]) {
    const result = validateReturnPolicy(bad);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, 'invalid_type');
  }
  const missing = validateReturnPolicy({ windowDays: 30 });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, 'invalid_accepted');

  const unknown = validateReturnPolicy({ ...GAP_RETURN_POLICY, international: true });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.error.code, 'unknown_field');
});

test('return policy: accepted requires a valid window, refund type and payer', () => {
  const cases: Array<[Record<string, unknown>, string, string]> = [
    [{ ...GAP_RETURN_POLICY, windowDays: 15 }, 'invalid_window_days', 'windowDays'],
    [{ ...GAP_RETURN_POLICY, windowDays: '30' }, 'invalid_window_days', 'windowDays'],
    [{ accepted: true, refundType: 'money_back', returnShippingPayer: 'buyer' }, 'invalid_window_days', 'windowDays'],
    [{ ...GAP_RETURN_POLICY, refundType: 'exchange' }, 'invalid_refund_type', 'refundType'],
    [{ ...GAP_RETURN_POLICY, refundType: 'money_back_or_replacement' }, '', ''],
    [{ ...GAP_RETURN_POLICY, returnShippingPayer: 'platform' }, 'invalid_return_shipping_payer', 'returnShippingPayer'],
    [{ ...GAP_RETURN_POLICY, returnShippingPayer: 'seller' }, '', ''],
  ];
  for (const [input, code, field] of cases) {
    const result = validateReturnPolicy(input);
    if (code === '') {
      assert.ok(result.ok, JSON.stringify(input));
    } else {
      assert.equal(result.ok, false, JSON.stringify(input));
      if (!result.ok) {
        assert.equal(result.error.code, code);
        assert.equal(result.error.field, field);
      }
    }
  }
});

// ── validateScheduledAt ─────────────────────────────────────────────────

const NOW = new Date('2026-01-15T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

test('scheduledAt: a future ISO timestamp validates and emits canonical ISO', () => {
  const result = validateScheduledAt('2026-01-16T12:00:00.000Z', NOW);
  assert.deepEqual(result, { ok: true, value: '2026-01-16T12:00:00.000Z' });
});

test('scheduledAt: accepts Date objects and epoch-ms numbers', () => {
  const at = new Date(NOW.getTime() + HOUR_MS);
  assert.deepEqual(validateScheduledAt(at, NOW), { ok: true, value: at.toISOString() });
  assert.deepEqual(validateScheduledAt(at.getTime(), NOW), {
    ok: true,
    value: at.toISOString(),
  });
});

test('scheduledAt: now and past timestamps are rejected', () => {
  for (const value of [NOW.toISOString(), '2026-01-14T12:00:00.000Z', NOW.getTime() - 1]) {
    const result = validateScheduledAt(value, NOW);
    assert.equal(result.ok, false, String(value));
    if (!result.ok) assert.equal(result.error.code, 'scheduled_at_not_future');
  }
});

test('scheduledAt: the 21-day eBay cap is an inclusive boundary', () => {
  const cap = new Date(NOW.getTime() + LISTING_SCHEDULE_MAX_DAYS_AHEAD * DAY_MS);
  assert.ok(validateScheduledAt(cap.toISOString(), NOW).ok);
  const over = validateScheduledAt(cap.getTime() + 1, NOW);
  assert.equal(over.ok, false);
  if (!over.ok) assert.equal(over.error.code, 'scheduled_at_too_far');
});

test('scheduledAt: unparseable values are invalid, never thrown', () => {
  for (const value of ['not-a-date', '2026-13-40T99:99', null, undefined, {}, [], Number.NaN]) {
    const result = validateScheduledAt(value, NOW);
    assert.equal(result.ok, false, JSON.stringify(value));
    if (!result.ok) assert.equal(result.error.code, 'scheduled_at_invalid');
  }
});

// ── validateAutoRelistMax ───────────────────────────────────────────────

test('autoRelistMax: integers 0..3 validate', () => {
  for (const value of [0, 1, 2, 3]) {
    assert.deepEqual(validateAutoRelistMax(value), { ok: true, value });
  }
});

test('autoRelistMax: out-of-range, non-integer and non-number values reject', () => {
  for (const value of [-1, 4, 1.5, '2', null, undefined, {}, Number.NaN]) {
    const result = validateAutoRelistMax(value);
    assert.equal(result.ok, false, JSON.stringify(value));
    if (!result.ok) assert.equal(result.error.code, 'auto_relist_max_out_of_range');
  }
});

// ── Zod fragments ───────────────────────────────────────────────────────

test('zod fragments: valid values parse to the normalised value', () => {
  assert.deepEqual(listingShippingOptionsSchema.parse(GAP_SHIPPING), GAP_SHIPPING);
  assert.deepEqual(listingReturnPolicySchema.parse(GAP_RETURN_POLICY), GAP_RETURN_POLICY);
  const futureIso = new Date(Date.now() + DAY_MS).toISOString();
  assert.equal(listingScheduledAtSchema.parse(futureIso), futureIso);
  assert.equal(listingAutoRelistMaxSchema.parse(2), 2);
});

test('zod fragments: invalid values raise a coded issue', () => {
  const parsed = listingShippingOptionsSchema.safeParse({ mode: 'flat', options: [] });
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    assert.equal(issue.code, 'custom');
    if (issue.code === 'custom') {
      assert.equal((issue.params as { code?: string }).code, 'missing_options');
      assert.equal((issue.params as { field?: string }).field, 'options');
    }
  }
});

test('zod fragments: optional/nullable wrappers pass through empty values', () => {
  assert.equal(listingShippingOptionsSchema.optional().parse(undefined), undefined);
  assert.equal(listingReturnPolicySchema.nullable().parse(null), null);
  assert.equal(listingScheduledAtSchema.nullable().parse(null), null);
});

// ── serializeListingCommerceFields ──────────────────────────────────────

test('serializer: snake_case row maps to the camelCase emit contract', () => {
  const scheduled = new Date('2026-02-01T09:30:00.000Z');
  assert.deepEqual(
    serializeListingCommerceFields({
      shipping_options: GAP_SHIPPING,
      return_policy: GAP_RETURN_POLICY,
      scheduled_at: scheduled,
      auto_relist_max: 3,
      auto_relist_count: '1',
    }),
    {
      shippingOptions: GAP_SHIPPING,
      returnPolicy: GAP_RETURN_POLICY,
      scheduledAt: '2026-02-01T09:30:00.000Z',
      autoRelistMax: 3,
      autoRelistCount: 1,
    },
  );
});

test('serializer: absent columns emit null/0 — never throw', () => {
  assert.deepEqual(serializeListingCommerceFields({}), {
    shippingOptions: null,
    returnPolicy: null,
    scheduledAt: null,
    autoRelistMax: 0,
    autoRelistCount: 0,
  });
  assert.deepEqual(
    serializeListingCommerceFields({
      shipping_options: null,
      return_policy: null,
      scheduled_at: null,
      auto_relist_max: null,
      auto_relist_count: null,
    }),
    {
      shippingOptions: null,
      returnPolicy: null,
      scheduledAt: null,
      autoRelistMax: 0,
      autoRelistCount: 0,
    },
  );
});

test('serializer: malformed JSONB blobs degrade to null; string dates emit ISO', () => {
  const emit = serializeListingCommerceFields({
    shipping_options: [1, 2],
    return_policy: 42,
    scheduled_at: '2026-03-01 10:00:00+00',
    auto_relist_max: 'not-a-number',
  });
  assert.equal(emit.shippingOptions, null);
  assert.equal(emit.returnPolicy, null);
  assert.equal(emit.scheduledAt, new Date('2026-03-01 10:00:00+00').toISOString());
  assert.equal(emit.autoRelistMax, 0);
});

// ── resolvePdpReturnPolicy ──────────────────────────────────────────────

test('pdp returnPolicy: a stored seller policy wins', () => {
  const pdp = resolvePdpReturnPolicy(GAP_RETURN_POLICY);
  assert.equal(pdp.accepted, true);
  assert.equal(pdp.windowDays, 30);
  assert.equal(pdp.refundType, 'money_back');
  assert.equal(pdp.returnShippingPayer, 'buyer');
  assert.equal(pdp.source, 'seller');
  assert.match(pdp.summary, /30 days/);
});

test('pdp returnPolicy: seller-declared refusal stays a refusal', () => {
  const pdp = resolvePdpReturnPolicy({ accepted: false });
  assert.equal(pdp.accepted, false);
  assert.equal(pdp.source, 'seller');
  assert.equal(pdp.windowDays, null);
});

test('pdp returnPolicy: absent or malformed blobs fall back to the 14-day statutory policy', () => {
  for (const stored of [null, undefined, 'garbage', { accepted: 'yes' }]) {
    const pdp = resolvePdpReturnPolicy(stored);
    assert.equal(pdp.accepted, true, JSON.stringify(stored));
    assert.equal(pdp.windowDays, 14);
    assert.equal(pdp.source, 'platform_statutory');
    assert.equal(pdp.conditions, null);
  }
});

// ── listingPatchSchema wiring ───────────────────────────────────────────

test('patch whitelist: the commerce fields parse with validated types', () => {
  const futureIso = new Date(Date.now() + DAY_MS).toISOString();
  const payload = listingPatchSchema.parse({
    shippingOptions: GAP_SHIPPING,
    returnPolicy: GAP_RETURN_POLICY,
    scheduledAt: futureIso,
    autoRelistMax: 3,
  });
  assert.deepEqual(payload.shippingOptions, GAP_SHIPPING);
  assert.deepEqual(payload.returnPolicy, GAP_RETURN_POLICY);
  assert.equal(payload.scheduledAt, futureIso);
  assert.equal(payload.autoRelistMax, 3);
});

test('patch whitelist: null clears the JSONB/schedule columns', () => {
  const payload = listingPatchSchema.parse({
    shippingOptions: null,
    returnPolicy: null,
    scheduledAt: null,
  });
  assert.equal(payload.shippingOptions, null);
  assert.equal(payload.returnPolicy, null);
  assert.equal(payload.scheduledAt, null);
});

test('patch whitelist: invalid commerce values reject with a coded issue', () => {
  for (const patch of [
    { shippingOptions: { mode: 'flat', options: [] } },
    { returnPolicy: { accepted: true, windowDays: 7 } },
    { scheduledAt: '1999-01-01T00:00:00.000Z' },
    { autoRelistMax: 9 },
  ]) {
    const parsed = listingPatchSchema.safeParse(patch);
    assert.equal(parsed.success, false, JSON.stringify(patch));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      assert.equal(issue.code, 'custom');
      if (issue.code === 'custom') {
        assert.ok(
          typeof (issue.params as { code?: string }).code === 'string',
          'issue carries the validator code',
        );
      }
    }
  }
});

test('batch edit schema shares the whitelist and maps to listings columns', () => {
  const payload = listingEditPatchSchema.parse({
    shippingOptions: GAP_SHIPPING,
    autoRelistMax: 1,
  });
  assert.equal(payload.autoRelistMax, 1);
  assert.equal(LISTING_EDIT_PATCH_COLUMNS.shippingOptions, 'shipping_options');
  assert.equal(LISTING_EDIT_PATCH_COLUMNS.returnPolicy, 'return_policy');
  assert.equal(LISTING_EDIT_PATCH_COLUMNS.scheduledAt, 'scheduled_at');
  assert.equal(LISTING_EDIT_PATCH_COLUMNS.autoRelistMax, 'auto_relist_max');
});
