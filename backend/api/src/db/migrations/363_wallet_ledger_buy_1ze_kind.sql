-- 363: wallet_ledger.kind — admit 'BUY_1ZE'.
--
-- /wallet/buy-1ze (index.ts) writes two legs with kind 'BUY_1ZE' — the fiat
-- debit and the 1ZE mint. The kind predates this migration in code but was
-- never admitted by the CHECK: 015 created the constraint without it, 324
-- widened around it, and 340 re-stated the full list still without it. Every
-- buy-1ze call on a migrated database therefore failed with 23514 at the
-- first applyWalletLedgerDelta insert, rolling back the whole purchase.
--
-- The static contract test missed this because its kind-literal scan used
-- [A-Z_]+ — 'BUY_1ZE' and 'CONVERT_FROM_1ZE' contain a digit and matched
-- nothing. The scan now uses [A-Z0-9_]+ so digit-bearing kinds cannot slip
-- through again.
--
-- Full 340 list plus:
--   * 'BUY_1ZE'   both legs of a fiat-balance → 1ZE purchase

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
