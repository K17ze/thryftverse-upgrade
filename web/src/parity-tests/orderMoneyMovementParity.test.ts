import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Order money-movement + auto-feedback + lifecycle unknown-outcome parity
 * — web ↔ native ↔ shared contracts.
 *
 * Three contracts locked here:
 *
 *  1. The Money movement section (GET /orders/:orderId/ledger): the
 *     participant-gated read, the reader's-own-legs selection, the honest
 *     empty projection (`items: []` is never a fabricated zero), and the
 *     fail-closed null (a gated/failed read renders nothing). The native
 *     section, its view model and the shared OrderLedgerEntry contract are
 *     source-scanned (the established readFileSync technique — the native
 *     module's RN dependency graph must not enter the web bundle), and the
 *     web service is exercised behaviorally against a mocked transport
 *     (the vi.mock('@/lib/api/http') technique — fetchJson swapped, the
 *     real parseApiError / isMutationOutcomeUnknown / ApiRequestError kept).
 *
 *  2. The auto-feedback horizon (autoFeedbackAt): projected by the backend
 *     sweep's own rule on both order reads, carried by the web order
 *     contract, and disclosed on the review path only while the date is
 *     still ahead and no review row exists (§37.5 fail-closed).
 *
 *  3. The lifecycle unknown-outcome discipline (§37.7): an ambiguous
 *     mutation ending (no status / 408 / ≥500 / transport) is never an
 *     error toast and never a success; a terminal 4xx keeps the server's
 *     wording; a cancel-replay 409 whose read-back confirms the
 *     cancellation states the state.
 */

const transport = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('@/lib/api/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api/http')>();
  return { ...actual, fetchJson: transport.fetchJson };
});

import {
  ApiRequestError,
  isMutationOutcomeUnknown,
  parseApiError,
} from '@/lib/api/http';
import { fetchOrderLedger } from '@/lib/api/services/commerce';
import {
  classifyOrderMutationError,
  orderReadBackConfirms,
  ORDER_MUTATION_CONFIRMING_MESSAGE,
} from '@/components/orders/orderMutationOutcome';
import {
  getOrderLedgerLineLabel,
  humanizeOrderLedgerLineType,
  orderMoneyMovementVisible,
  resolveOrderLedgerAmountClass,
  selectViewerLedgerEntries,
} from '@/components/orders/orderMoneyMovement';
import { resolveAutoFeedbackHorizon } from '@/components/orders/orderAutoFeedback';
import type { OrderLedgerEntry } from '../../../packages/contracts/orders';

const NATIVE_SECTION_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/orders/OrderMoneyMovementSection.tsx', import.meta.url),
);
const NATIVE_VIEW_MODEL_PATH = fileURLToPath(
  new URL('../../../frontend/src/components/orders/orderMoneyMovement.ts', import.meta.url),
);
const NATIVE_COMMERCE_API_PATH = fileURLToPath(
  new URL('../../../frontend/src/services/commerceApi.ts', import.meta.url),
);
const NATIVE_RESOLVER_PATH = fileURLToPath(
  new URL('../../../frontend/src/utils/orderDetailLogic.ts', import.meta.url),
);
const SHARED_ORDERS_CONTRACT_PATH = fileURLToPath(
  new URL('../../../packages/contracts/orders.d.ts', import.meta.url),
);
const WEB_SERVICE_PATH = fileURLToPath(
  new URL('../../../web/src/lib/api/services/commerce.ts', import.meta.url),
);
const WEB_MAPPER_PATH = fileURLToPath(
  new URL('../../../web/src/lib/api/mappers.ts', import.meta.url),
);
const WEB_SECTION_PATH = fileURLToPath(
  new URL('../../../web/src/components/orders/OrderMoneyMovementSection.tsx', import.meta.url),
);
const WEB_REVIEW_PAGE_PATH = fileURLToPath(
  new URL('../../../web/src/app/review/[orderId]/page.tsx', import.meta.url),
);
const WEB_ACTIONS_PATH = fileURLToPath(
  new URL('../../../web/src/components/orders/useOrderDetailActions.ts', import.meta.url),
);

const read = (path: string) => readFileSync(path, 'utf-8');

const ledgerEntry = (overrides: Partial<OrderLedgerEntry> = {}): OrderLedgerEntry => ({
  id: 1,
  direction: 'debit',
  amountGbp: 12,
  sourceType: 'order_payment',
  lineType: 'buyer_charge',
  createdAt: '2026-12-01T00:00:00.000Z',
  account: { ownerType: 'user', ownerId: 'buyer-1', code: 'buyer_payable' },
  counterparty: { ownerType: 'user', ownerId: 'seller-1', code: 'seller_payable' },
  ...overrides,
});

describe('order money-movement section — native contract scan', () => {
  it('the native section itemizes the reader’s own legs with an explicit sign and an honest empty', () => {
    const src = read(NATIVE_SECTION_PATH);
    // Reader's-own-legs semantics — the selection happens in the view model.
    expect(src).toContain('selectViewerLedgerEntries(entries, viewerId)');
    // Fail-closed: a null projection renders nothing.
    expect(src).toContain('if (!entries) return null;');
    // The honest empty line — never a £0.00 total.
    expect(src).toContain("moneyMovementEmpty");
    // The explicit sign: a debit renders "−£x" (direction, never tone alone).
    expect(src).toMatch(/isCredit \? '\+' : '−'/);
  });

  it('the native view model owns the completeness labels and the visibility predicate', () => {
    const src = read(NATIVE_VIEW_MODEL_PATH);
    for (const lineType of [
      'buyer_charge',
      'platform_commission_credit',
      'postage_fee_credit',
      'seller_payable_release',
      'buyer_refund',
      'platform_commission_reversal',
      'postage_fee_reversal',
      'seller_payable_recovery',
    ]) {
      expect(src).toContain(`${lineType}:`);
    }
    // An unrecognised line type humanizes — never dropped, never mislabelled.
    expect(src).toContain('humanizeOrderLedgerLineType');
    // The visibility predicate owns the mount rule: null projection absent;
    // viewer legs render; empty + past creation is the honest empty line;
    // empty + awaiting payment stays absent.
    expect(src).toContain('orderMoneyMovementVisible');
    expect(src).toContain("entries.length === 0 && !awaitingPayment");
  });

  it('the native ledger read is participant-gated with the honest-empty contract', () => {
    const src = read(NATIVE_COMMERCE_API_PATH);
    expect(src).toContain('`/orders/${encodeURIComponent(orderId)}/ledger`');
    expect(src).toContain('payload.items ?? []');
    // 403/404 are absence verdicts — null, never a thrown failure.
    expect(src).toMatch(/parsed\.status === 403 \|\| parsed\.status === 404/);
  });
});

describe('order money-movement — shared contract and web wiring scan', () => {
  it('the shared orders contract carries the ledger entry and autoFeedbackAt on both projections', () => {
    const src = read(SHARED_ORDERS_CONTRACT_PATH);
    expect(src).toContain('export interface OrderLedgerEntry');
    // Refund legs are admitted by the projection (source_type 'refund').
    expect(src).toContain("sourceType: 'order_payment' | 'order_delivery' | 'refund'");
    // Both the detail payload and the list item project the horizon.
    const horizonHits = src.match(/autoFeedbackAt: string \| null;/g) ?? [];
    expect(horizonHits.length).toBeGreaterThanOrEqual(2);
    // The amount discipline: unsigned major units, the sign in `direction`.
    expect(src).toContain('direction: \'debit\' | \'credit\'');
  });

  it('the web service mirrors the gated read and the honest-empty contract', () => {
    const src = read(WEB_SERVICE_PATH);
    expect(src).toContain('fetchOrderLedger');
    expect(src).toContain('/ledger`');
    expect(src).toContain('payload.items ?? []');
    expect(src).toMatch(/error\.status === 403 \|\| error\.status === 404/);
  });

  it('the web section consumes the endpoint, the selection and the honest empty', () => {
    const src = read(WEB_SECTION_PATH);
    expect(src).toContain('useOrderLedger');
    expect(src).toContain('selectViewerLedgerEntries');
    expect(src).toContain('orderMoneyMovementVisible');
    expect(src).toContain('No money movements recorded.');
    // The explicit sign — a debit renders "−".
    expect(src).toContain("'−'");
  });
});

describe('order ledger view model — behavior', () => {
  it('selects only the reader’s own user-owned legs', () => {
    const entries = [
      ledgerEntry(),
      ledgerEntry({ id: 2, lineType: 'platform_commission_credit', account: { ownerType: 'platform', ownerId: 'platform', code: 'commission' } }),
      ledgerEntry({ id: 3, lineType: 'seller_payable_release', direction: 'credit', account: { ownerType: 'user', ownerId: 'seller-1', code: 'seller_payable' } }),
    ];
    expect(selectViewerLedgerEntries(entries, 'buyer-1').map((e) => e.id)).toEqual([1]);
    expect(selectViewerLedgerEntries(entries, 'seller-1').map((e) => e.id)).toEqual([3]);
    // No viewer selects nothing — the section falls to its honest states.
    expect(selectViewerLedgerEntries(entries, null)).toEqual([]);
    expect(selectViewerLedgerEntries(null, 'buyer-1')).toEqual([]);
  });

  it('the visibility predicate fails closed and never shows a fabricated empty', () => {
    // No readable projection → absent.
    expect(orderMoneyMovementVisible({ entries: null, viewerId: 'buyer-1', awaitingPayment: false })).toBe(false);
    // The reader's own legs exist → render.
    expect(orderMoneyMovementVisible({ entries: [ledgerEntry()], viewerId: 'buyer-1', awaitingPayment: false })).toBe(true);
    // Empty projection + past creation → the honest empty line.
    expect(orderMoneyMovementVisible({ entries: [], viewerId: 'buyer-1', awaitingPayment: false })).toBe(true);
    // Empty projection + awaiting payment → absent (restates the hold notice).
    expect(orderMoneyMovementVisible({ entries: [], viewerId: 'buyer-1', awaitingPayment: true })).toBe(false);
    // Legs exist but none of the reader's → absent.
    expect(orderMoneyMovementVisible({
      entries: [ledgerEntry({ account: { ownerType: 'user', ownerId: 'seller-1', code: 'seller_payable' } })],
      viewerId: 'buyer-1',
      awaitingPayment: false,
    })).toBe(false);
  });

  it('labels known line types and humanizes unknown ones — never drops a row', () => {
    expect(getOrderLedgerLineLabel('buyer_charge')).toBe('Payment');
    expect(getOrderLedgerLineLabel('seller_payable_release')).toBe('Sale proceeds');
    expect(getOrderLedgerLineLabel('buyer_refund')).toBe('Refund');
    expect(getOrderLedgerLineLabel('some_new_leg')).toBe('Some new leg');
    expect(humanizeOrderLedgerLineType('___')).toBe('Ledger entry');
  });

  it('maps the settled amount tone — credit success, debit primary, unknown neutral', () => {
    expect(resolveOrderLedgerAmountClass('credit')).toBe('text-success-text');
    expect(resolveOrderLedgerAmountClass('debit')).toBe('text-text-primary');
    expect(resolveOrderLedgerAmountClass('sideways' as OrderLedgerEntry['direction'])).toBe('text-text-secondary');
  });
});

describe('order ledger service — behavior over a mocked transport', () => {
  it('resolves the posted legs', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, items: [ledgerEntry(), ledgerEntry({ id: 2, direction: 'credit', lineType: 'buyer_refund' })] });
    const entries = await fetchOrderLedger('order-1');
    expect(entries).toHaveLength(2);
    expect(transport.fetchJson).toHaveBeenCalledWith('/orders/order-1/ledger', undefined, { signal: undefined });
  });

  it('an empty projection is the honest empty — never a fabricated zero', async () => {
    transport.fetchJson.mockResolvedValueOnce({ ok: true, items: [] });
    await expect(fetchOrderLedger('order-1')).resolves.toEqual([]);
    // A missing items field is the same honest empty.
    transport.fetchJson.mockResolvedValueOnce({ ok: true });
    await expect(fetchOrderLedger('order-1')).resolves.toEqual([]);
  });

  it('a non-party read (403/404) is an absence verdict — null, not a failure', async () => {
    transport.fetchJson.mockRejectedValueOnce(new ApiRequestError('Forbidden', 403));
    await expect(fetchOrderLedger('order-1')).resolves.toBeNull();
    transport.fetchJson.mockRejectedValueOnce(new ApiRequestError('Not found', 404));
    await expect(fetchOrderLedger('order-1')).resolves.toBeNull();
  });

  it('a server failure propagates — the section stays hidden on a failed read', async () => {
    transport.fetchJson.mockRejectedValueOnce(new ApiRequestError('boom', 500));
    await expect(fetchOrderLedger('order-1')).rejects.toThrow('boom');
  });
});

describe('auto-feedback horizon — contract and resolver', () => {
  it('the web order contract and mapper carry the stated horizon', () => {
    const contract = read(fileURLToPath(
      new URL('../../../web/src/lib/contracts/domain.ts', import.meta.url),
    ));
    expect(contract).toContain('autoFeedbackAt?: string | null;');
    const mapper = read(WEB_MAPPER_PATH);
    expect(mapper).toContain('autoFeedbackAt: o.autoFeedbackAt ?? null');
  });

  it('the native resolver gates identically — spent horizon, past date, unknown all render nothing', () => {
    const src = read(NATIVE_RESOLVER_PATH);
    expect(src).toContain('export function resolveAutoFeedbackNoticeMs');
    expect(src).toContain('if (!order || hasAnyReview) return null;');
    expect(src).toContain('if (ms <= nowMs) return null;');
    // The client never computes the horizon from deliveredAt.
    expect(src).toContain('order.autoFeedbackAt');
  });

  it('the web resolver fails closed on the same gates', () => {
    const order = { autoFeedbackAt: '2027-01-15T00:00:00.000Z' } as never;
    const now = new Date('2026-12-18T00:00:00.000Z').getTime();
    // Stated and ahead → the horizon.
    expect(resolveAutoFeedbackHorizon(order, false, now)).toBe('2027-01-15T00:00:00.000Z');
    // A review row exists (buyer-authored or platform-generated) → spent.
    expect(resolveAutoFeedbackHorizon(order, true, now)).toBeNull();
    // No stated horizon → nothing to say.
    expect(resolveAutoFeedbackHorizon({ autoFeedbackAt: null } as never, false, now)).toBeNull();
    expect(resolveAutoFeedbackHorizon(null, false, now)).toBeNull();
    // A past horizon is a spent pre-warning.
    expect(resolveAutoFeedbackHorizon({ autoFeedbackAt: '2026-01-15T00:00:00.000Z' } as never, false, now)).toBeNull();
    // An unparseable horizon is unknown, never guessed.
    expect(resolveAutoFeedbackHorizon({ autoFeedbackAt: 'not-a-date' } as never, false, now)).toBeNull();
  });

  it('the review path suppresses on any review row and renders the disclosure', () => {
    const page = read(WEB_REVIEW_PAGE_PATH);
    expect(page).toContain('resolveAutoFeedbackHorizon(order, liveReview != null, Date.now())');
    const composer = read(fileURLToPath(
      new URL('../../../web/src/components/review/ReviewComposer.tsx', import.meta.url),
    ));
    expect(composer).toContain('positive feedback is recorded automatically');
    expect(composer).toContain('autoFeedbackAt');
  });
});

describe('lifecycle unknown-outcome — §37.7 classification', () => {
  it('classifies ambiguous endings as unknown — no status, 408, 5xx, transport', () => {
    // Transport absence of an answer.
    expect(isMutationOutcomeUnknown(parseApiError(new TypeError('Failed to fetch')))).toBe(true);
    expect(isMutationOutcomeUnknown(parseApiError(new Error('socket hang up')))).toBe(true);
    // No status at all.
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('x', undefined)))).toBe(true);
    // 408 — the platform speaking without an answer (the order-write rule).
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('timeout', 408)))).toBe(true);
    // 5xx — not an answer from the route.
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('boom', 500)))).toBe(true);
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('bad gateway', 502)))).toBe(true);
  });

  it('classifies unconfirmed-result codes as unknown — not refusals in disguise', () => {
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('x', undefined, { code: 'WRITE_RESULT_UNKNOWN' })))).toBe(true);
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('x', 409, { code: 'IDEMPOTENCY_IN_PROGRESS' })))).toBe(true);
    // A 409 carrying the in-progress marker in its payload text.
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('IDEMPOTENCY_IN_PROGRESS', 409)))).toBe(true);
  });

  it('keeps terminal 4xx refusals as refusals', () => {
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('Invalid draft', 400)))).toBe(false);
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('Conflict', 409)))).toBe(false);
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('Gone', 410)))).toBe(false);
    expect(isMutationOutcomeUnknown(parseApiError(new ApiRequestError('Unprocessable', 422)))).toBe(false);
  });

  it('the runner verdict: unknown rides the confirming line, refusal keeps the server’s wording', () => {
    const unknown = classifyOrderMutationError(new ApiRequestError('boom', 502));
    expect(unknown.outcome).toBe('unknown');
    expect(unknown.message).toBe(ORDER_MUTATION_CONFIRMING_MESSAGE);
    const refused = classifyOrderMutationError(new ApiRequestError('Order already shipped', 409));
    expect(refused.outcome).toBe('refused');
    expect(refused.message).toBe('Order already shipped');
    expect(refused.status).toBe(409);
  });

  it('the cancel-replay 409: a read-back confirming the cancellation states the state', () => {
    expect(orderReadBackConfirms({ status: 'cancelled' }, 'cancelled')).toBe(true);
    expect(orderReadBackConfirms({ status: 'shipped' }, 'cancelled')).toBe(false);
    expect(orderReadBackConfirms(null, 'cancelled')).toBe(false);
    expect(orderReadBackConfirms(undefined, 'cancelled')).toBe(false);
    expect(orderReadBackConfirms({ status: null }, 'cancelled')).toBe(false);
  });

  it('the mutation runner routes an ambiguous outcome to the confirming line, not an error', () => {
    const src = read(WEB_ACTIONS_PATH);
    // The unknown branch rides the confirming line on 'info' …
    expect(src).toContain("show(classified.message, 'info')");
    // … and the cancel-replay contract reads the order back before wording a refusal.
    expect(src).toContain('orderReadBackConfirms');
    expect(src).toContain("confirmedStatus: 'cancelled'");
    // The runner classifies through the shared pure module (one source of truth).
    expect(src).toContain('classifyOrderMutationError');
  });
});