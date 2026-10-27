-- Rollback for 384_wallet_ledger_coown_syndicate_kind.
--
-- WARNING: LOSSY — 'CO_OWN_SYNDICATE' legs are remapped onto the closest
-- pre-384 kind ('CO_OWN_TRADE', the co-own money-movement kind) so the
-- tighter CHECK can be re-applied. The escrow direction still survives in
-- ref_type/metadata, but the ledger kind grouping is lost; only run this
-- before 384 has served live traffic or after reconciling those rows.

UPDATE wallet_ledger
   SET kind = 'CO_OWN_TRADE'
 WHERE kind = 'CO_OWN_SYNDICATE';

-- Restore the pre-384 wallet_ledger kind CHECK (migration-363 shape).
ALTER TABLE wallet_ledger
  DROP CONSTRAINT IF EXISTS wallet_ledger_kind_check;

ALTER TABLE wallet_ledger
  ADD CONSTRAINT wallet_ledger_kind_check
  CHECK (
    kind IN (
      'CREDIT',
      'DEBIT',
      'TRANSFER_SEND',
      'TRANSFER_RECEIVE',
      'MINT',
      'BURN',
      'WITHDRAWAL_RESERVED',
      'WITHDRAWAL_SETTLED',
      'WITHDRAWAL_REVERSED',
      'WITHDRAWAL_FEE',
      'SALE',
      'PURCHASE',
      'CO_OWN_TRADE',
      'CO_OWN_DRIP',
      'FEE',
      'REDEMPTION',
      'ONEZE_REFUND',
      'CONVERT_TO_FIAT',
      'CREATOR_EARNING_PAYOUT',
      'CONVERT_FROM_1ZE',
      'FX_CONVERT_DEBIT',
      'FX_CONVERT_CREDIT',
      'FX_FEE',
      'BUY_1ZE'
    )
  );
