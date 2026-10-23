import assert from 'node:assert/strict';
import test from 'node:test';

// A Stripe Connect payout is a `transfers.create` carrying
// metadata.thryftverse_payout_request_id (lib/stripePayouts.ts). Before this
// mapping, a reversed transfer left the payout request in 'processing'
// forever and the seller's withdrawal_pending funds stranded.

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';
const { normalizeWebhookEvent } = await import('../lib/paymentProviders.js');

const reversal = (amount: number, amountReversed: number, metadata: Record<string, string>) => ({
  id: 'evt_rev_1',
  type: 'transfer.reversed',
  data: {
    object: {
      id: 'tr_123',
      object: 'transfer',
      amount,
      amount_reversed: amountReversed,
      currency: 'gbp',
      metadata,
    },
  },
});

test('a fully reversed payout transfer fails its payout request without a comparable money figure', async () => {
  const event = await normalizeWebhookEvent(
    'stripe',
    reversal(4000, 4000, { thryftverse_payout_request_id: 'po_42', thryftverse_user_id: 'u1' }),
  );
  assert.equal(event?.payoutRequestId, 'po_42');
  assert.equal(event?.payoutStatus, 'failed');
  assert.equal(event?.providerIntentRef, 'tr_123');
  // Net transfer amount must not be checked against the gross payout row.
  assert.equal(event?.money, undefined);
});

test('partial reversals and transfers we did not create leave payout state untouched', async () => {
  const partial = await normalizeWebhookEvent(
    'stripe',
    reversal(4000, 1000, { thryftverse_payout_request_id: 'po_42' }),
  );
  assert.equal(partial?.payoutStatus, undefined);
  assert.equal(partial?.payoutRequestId, undefined);

  const foreign = await normalizeWebhookEvent('stripe', reversal(4000, 4000, {}));
  assert.equal(foreign?.payoutStatus, undefined);
});
