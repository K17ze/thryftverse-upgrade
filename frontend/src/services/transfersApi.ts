import {ApiRequestError,fetchJson} from '../lib/apiClient';
import type {BeneficiariesResponse,BeneficiaryResponse,CreateBeneficiaryInput,TransfersResponse,TransferResponse,CreateTransferResponse} from '../../../packages/contracts/transfers';
import {parseCreateTransferResponse,parseTransferResponse,parseTransfersResponse} from '../../../packages/contracts/transfers';
export type * from '../../../packages/contracts/transfers';
export const TRANSFER_CANCELLABLE_STATES:ReadonlySet<string>=new Set(['QUOTE','AWAITING_FUNDS','FUNDED','PROCESSING']);
function assertFxOk<T extends {ok:true}>(value:T):T{if(value.ok!==true)throw new ApiRequestError('Transfer request failed',409,value);return value;}
export async function getBeneficiaries(userId: string, signal?: AbortSignal) {
  const payload = await fetchJson<BeneficiariesResponse>(
    `/users/${encodeURIComponent(userId)}/beneficiaries`,
    undefined,
    { signal },
  );
  return assertFxOk(payload);
}

export async function createBeneficiary(
  userId: string,
  input: CreateBeneficiaryInput,
) {
  const payload = await fetchJson<BeneficiaryResponse>(
    `/users/${encodeURIComponent(userId)}/beneficiaries`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        displayName: input.displayName,
        legalName: input.legalName,
        countryCode: input.countryCode,
        currency: input.currency,
        accountType: input.accountType,
        fields: input.fields,
      }),
    },
    // The route has no idempotency key — a retry would mint a duplicate
    // recipient row, so never auto-replay this write.
    { maxRetries: 0 },
  );
  return assertFxOk(payload);
}

export async function deleteBeneficiary(userId: string, beneficiaryId: string) {
  const payload = await fetchJson<BeneficiaryResponse>(
    `/users/${encodeURIComponent(userId)}/beneficiaries/${encodeURIComponent(beneficiaryId)}`,
    { method: 'DELETE' },
    { maxRetries: 0 },
  );
  return assertFxOk(payload);
}

export async function getTransfers(limit = 50, signal?: AbortSignal) {
  const payload = await fetchJson<TransfersResponse>(
    `/transfers?limit=${encodeURIComponent(limit)}`,
    undefined,
    { signal },
  );
  return parseTransfersResponse(assertFxOk(payload));
}

/**
 * Create a transfer. Either `quoteId` (cross-currency — the quote's
 * targetCurrency must equal the beneficiary currency; the embedded FX
 * executes inside the transfer transaction) or `sourceCurrency` +
 * `sourceAmountMinor` (same-currency only).
 *
 * The caller owns `idempotencyKey`: retries after a dropped response MUST
 * reuse it so the server replays the committed row instead of debiting
 * twice (replayed → { replayed: true }).
 */
export async function createTransfer(input: {
  beneficiaryId: string;
  quoteId?: string;
  sourceCurrency?: string;
  /** Minor units as a decimal string. */
  sourceAmountMinor?: string;
  idempotencyKey?: string;
  /** Migration 433 — the sender's optional memo (bank-reference band, max
   *  140 characters). Part of the server's request identity: a replay under
   *  the same idempotency key with a different memo is rejected, so the
   *  durable attempt command carries it too. */
  memo?: string;
}) {
  const payload = await fetchJson<CreateTransferResponse>(
    '/transfers',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        beneficiaryId: input.beneficiaryId,
        quoteId: input.quoteId,
        sourceCurrency: input.sourceCurrency,
        sourceAmountMinor: input.sourceAmountMinor,
        idempotencyKey: input.idempotencyKey,
        // An empty/whitespace memo is no memo — the server stores NULL.
        memo: input.memo?.trim() || undefined,
      }),
    },
    // Money write — never an automatic fresh retry.
    { maxRetries: 0 },
  );
  return parseCreateTransferResponse(assertFxOk(payload));
}

export async function cancelTransfer(transferId: string) {
  const payload = await fetchJson<TransferResponse>(
    `/transfers/${encodeURIComponent(transferId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    },
    { maxRetries: 0 },
  );
  return parseTransferResponse(assertFxOk(payload));
}
