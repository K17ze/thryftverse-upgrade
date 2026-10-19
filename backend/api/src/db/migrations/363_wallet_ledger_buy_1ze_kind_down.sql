-- Rollback for 363_wallet_ledger_buy_1ze_kind.
--
-- WARNING: LOSSY — 'BUY_1ZE' legs are remapped onto the closest pre-363 kind
-- ('MINT' for both the fiat debit and the 1ZE credit) so the tighter CHECK
-- can be re-applied. Semantics of the purchase pair are lost; only run this
-- before 363 has served live traffic or after reconciling those rows.

UPDATE wallet_ledger
   SET kind = 'MINT'
 WHERE kind = 'BUY_1ZE';

-- Restore the pre-363 wallet_ledger kind CHECK (migration-340 shape).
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
      'FX_FEE'
    )
  );
