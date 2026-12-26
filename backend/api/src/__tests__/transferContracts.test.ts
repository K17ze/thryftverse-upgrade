import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import corpus from '../../../../packages/contracts/transfers.responses.json' with { type: 'json' };
import {
  parseBeneficiariesResponse,
  parseBeneficiaryPayload,
  parseCreateTransferResponse,
  parseFxDomainErrorResponse,
  parseTransferPayload,
  parseTransfersResponse,
} from '../../../../packages/contracts/transfers.js';
import { registerFxWalletRoutes } from '../routes/fxWallet.js';

const transfer = (key: string) => ({
  ...(corpus as any)[key],
});

describe('shared transfer contract corpus', () => {
  it('parses beneficiary, pending, completed, failed, and replay envelopes without numeric money coercion', () => {
    const beneficiary = parseBeneficiaryPayload(transfer('activeBeneficiary'));
    assert.equal(beneficiary.createdAt, null);
    assert.equal(parseCreateTransferResponse({ ...transfer('createResponse'), transfer: transfer('pendingTransfer') }).replayed, true);
    const transfers = parseTransfersResponse({ ...transfer('listResponse'), transfers: ['pendingTransfer', 'completedTransfer', 'failedTransfer'].map(transfer) });
    assert.deepEqual(transfers.transfers.map((item) => item.state), ['AWAITING_FUNDS', 'COMPLETED', 'FAILED']);
    assert.equal(transfers.transfers[0].sourceAmountMinor, '9007199254740993123');
    assert.equal(parseTransferPayload(transfer('completedTransfer')).completedAt, '2026-10-30T00:02:00.000Z');
    assert.equal(parseBeneficiariesResponse({ ok: true, beneficiaries: [beneficiary] }).beneficiaries.length, 1);
  });

  it('rejects unsafe numeric minor units and validates a documented domain-error envelope', () => {
    assert.throws(() => parseTransferPayload(transfer('invalidTransferNumber')), /minor units/);
    assert.deepEqual(parseFxDomainErrorResponse(transfer('transferDomainError')), corpus.transferDomainError);
  });

  it('validates actual FX-wallet route serializer output against shared beneficiary and transfer contracts', async () => {
    const wireTransfer = {
      id: 'transfer_contract_api', user_id: 'owner_contract_01', wallet_id: 'wallet_contract_01',
      fx_quote_id: null, beneficiary_id: 'beneficiary_contract_01', source_currency: 'GBP',
      source_amount_minor: '9007199254740993123', target_currency: 'EUR', target_amount_minor: '9007199254740993122',
      state: 'FUNDED', rail: 'internal_ledger', rail_ref: null, uetr: null, failure_code: null,
      failure_message: null, idempotency_key: 'transfer-contract-api', request_hash: null, tx_id: null,
      // Migration 433 — the memo projects verbatim through the serializer.
      memo: 'Rent — October',
      funded_at: null, completed_at: null, created_at: '2026-10-30T00:00:00.000Z', updated_at: '2026-10-30T00:01:00.000Z',
    };
    const wireBeneficiary = {
      id: 'beneficiary_contract_api', user_id: 'owner_contract_01', display_name: 'Main account',
      legal_name: null, country_code: 'GB', currency: 'GBP', account_type: 'sort_code',
      fields: { sortCode: '123456', accountNumber: '12345678' }, validation: { valid: true }, status: 'active',
      created_at: null, updated_at: '2026-10-30T00:00:00.000Z',
    };
    const db = {
      connect: async () => { throw new Error('GET regression must not open a write transaction'); },
      query: async (sql: string) => {
        if (sql.includes('to_regclass')) return { rows: [{ exists: true }], rowCount: 1 };
        if (sql.includes('FROM transfers')) return { rows: [wireTransfer], rowCount: 1 };
        if (sql.includes('FROM beneficiaries')) return { rows: [wireBeneficiary], rowCount: 1 };
        throw new Error(`Unexpected query in contract test: ${sql}`);
      },
    } as unknown as Pool;
    const app = Fastify({ logger: false });
    registerFxWalletRoutes({
      app, db, resolveAuthenticatedUserId: () => 'owner_contract_01',
      ensureWallet: async () => { throw new Error('unexpected'); },
      assertFxOperationsNotHalted: async () => undefined,
      evaluateWalletCapability: async () => ({ allowed: true }),
    });
    try {
      const transferResponse = await app.inject({ method: 'GET', url: '/transfers' });
      assert.equal(transferResponse.statusCode, 200);
      const parsedTransfers = parseTransfersResponse(transferResponse.json());
      assert.equal(parsedTransfers.transfers[0].sourceAmountMinor, '9007199254740993123');
      // Migration 433 — the memo survives the wire contract verbatim.
      assert.equal(parsedTransfers.transfers[0].memo, 'Rent — October');
      const beneficiaryResponse = await app.inject({ method: 'GET', url: '/users/owner_contract_01/beneficiaries' });
      assert.equal(beneficiaryResponse.statusCode, 200);
      const parsedBeneficiaries = parseBeneficiariesResponse(beneficiaryResponse.json());
      assert.equal(parsedBeneficiaries.beneficiaries[0].createdAt, null);
    } finally {
      await app.close();
    }
  });
});
