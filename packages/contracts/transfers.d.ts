export type BeneficiaryAccountType =
  | 'iban'
  | 'sort_code'
  | 'aba'
  | 'ifsc'
  | 'swift_code'
  | 'local_account';

export interface BeneficiaryFieldCheck {
  field: string;
  result: 'pass' | 'fail';
  detail: string;
}

/** Mirror of serializeBeneficiary — createdAt/updatedAt can be null when
 *  a timestamp can't be normalised. */
export interface BeneficiaryPayload {
  id: string;
  userId: string;
  displayName: string;
  legalName: string | null;
  countryCode: string;
  currency: string;
  accountType: string;
  fields: Record<string, unknown>;
  validation: Record<string, unknown>;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BeneficiariesResponse {
  ok: true;
  beneficiaries: BeneficiaryPayload[];
}

export interface BeneficiaryResponse {
  ok: true;
  beneficiary: BeneficiaryPayload;
}

export interface FxDomainErrorResponse { ok: false; error: string; code: string; details?: unknown }

export interface CreateBeneficiaryInput {
  displayName: string;
  legalName?: string;
  countryCode: string;
  currency: string;
  accountType: BeneficiaryAccountType;
  fields: Record<string, unknown>;
}

/** Mirror of serializeTransfer — minor units are strings end-to-end.
 *  `state` is rendered verbatim; TRANSFER_CANCELLABLE_STATES below is the
 *  server-side gate (fxWallet.ts) mirrored for the cancel affordance. */
export interface TransferPayload {
  id: string;
  userId: string;
  walletId: string;
  fxQuoteId: string | null;
  beneficiaryId: string | null;
  sourceCurrency: string;
  sourceAmountMinor: string;
  targetCurrency: string;
  targetAmountMinor: string;
  state: string;
  rail: string | null;
  railRef: string | null;
  uetr: string | null;
  failureCode: string | null;
  failureMessage: string | null;
  /** Migration 433 — the sender's short memo for the wire, verbatim as
   *  written. Optional on the type because pre-migration rows carry no value;
   *  the server projects null when there is none. */
  memo?: string | null;
  idempotencyKey: string | null;
  txId: string | null;
  fundedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransfersResponse {
  ok: true;
  transfers: TransferPayload[];
}

export interface TransferResponse {
  ok: true;
  transfer: TransferPayload;
}
export function parseTransferPayload(value: unknown): TransferPayload;
export function parseCreateTransferResponse(value: unknown): CreateTransferResponse;
export function parseTransfersResponse(value: unknown): TransfersResponse;
export function parseTransferResponse(value: unknown): TransferResponse;
export function parseBeneficiaryPayload(value: unknown): BeneficiaryPayload;
export function parseBeneficiaryResponse(value: unknown): BeneficiaryResponse;
export function parseBeneficiariesResponse(value: unknown): BeneficiariesResponse;
export function parseBeneficiaryOrFxError(value: unknown): BeneficiaryResponse | FxDomainErrorResponse;
export function parseBeneficiariesOrFxError(value: unknown): BeneficiariesResponse | FxDomainErrorResponse;
export function parseFxDomainErrorResponse(value: unknown): FxDomainErrorResponse;
export function parseTransferOrFxError(value: unknown): TransferResponse | FxDomainErrorResponse;
export function parseCreateTransferOrFxError(value: unknown): CreateTransferResponse | FxDomainErrorResponse;
export function parseTransfersOrFxError(value: unknown): TransfersResponse | FxDomainErrorResponse;

export interface CreateTransferResponse {
  ok: true;
  /** true when the idempotency key replayed an already-committed row —
   *  no money moved twice. */
  replayed: boolean;
  transfer: TransferPayload;
}

/** States the server accepts POST /transfers/:id/cancel for
 *  (fxWallet.ts TRANSFER_CANCELLABLE_STATES). Funded rows are refunded
 *  to the target-currency pocket on cancel. */
