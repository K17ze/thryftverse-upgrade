import type { ThemeColors } from '../../theme/ThemeContext';

// Transfer-status tone grammar for the send-money surface — the send list
// states the same lifecycle the wallet ledger states for withdrawal rows,
// in the same tone family (resolveLedgerSettlement: awaiting is amber,
// settled is green, failed is red, canceled is quiet). REA grounding
// (Robinhood_2026.45.1.apk, rea 6.3.0 / JADX 0.7.1, sha256 310735c0…):
// the transfer lifecycle is a first-class module — transfers.lib carries
// its own ThreeDSecureActivity and the gateway ships RemoveWalletActivity —
// so a money movement is never a bare string in a concatenated line; it is
// a state the surface can show. Fail-closed: a state this build does not
// know renders quiet-neutral, never a guessed tone.

export type TransferStatusTone = keyof Pick<
  ThemeColors,
  'warningText' | 'successText' | 'dangerText' | 'textMuted' | 'textSecondary'
>;

/** Server transfer states (SCREAMING enums, transfersApi) → tone. Every
 *  state in TRANSFER_STATUS_KEYS has an entry; the map is the single place
 *  the send surface decides how loud a state is. */
const TRANSFER_STATUS_TONES: Record<string, TransferStatusTone> = {
  // In flight — money committed, bank leg not confirmed. Amber, never green.
  QUOTE: 'warningText',
  AWAITING_FUNDS: 'warningText',
  FUNDED: 'warningText',
  PROCESSING: 'warningText',
  // The pipeline completed what this surface can observe.
  CONVERTED: 'successText',
  PAID_OUT: 'successText',
  DELIVERED: 'successText',
  // Money that went wrong — must read as wrong, not as neutral history.
  BOUNCED: 'dangerText',
  FAILED: 'dangerText',
  // Ended without money lost — quiet, like a canceled ledger row.
  CANCELLED: 'textMuted',
  REFUNDED: 'textMuted' };

export function resolveTransferStatusTone(state: string): TransferStatusTone {
  return TRANSFER_STATUS_TONES[state] ?? 'textSecondary';
}