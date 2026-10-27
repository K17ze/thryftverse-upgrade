-- 384: wallet_ledger.kind — admit 'CO_OWN_SYNDICATE'.
--
-- The syndicate escrow legs (routes/coOwnSyndicates.ts, wired by the
-- syndicate money task) write 'CO_OWN_SYNDICATE' on both sides of the
-- pooled-buy escrow: the contribution DEBIT out of a member's wallet and
-- the withdrawal CREDIT back into it. ref_type ('coown_syndicate_contribution'
-- / 'coown_syndicate_withdrawal') and metadata.leg distinguish the
-- directions — the same single-kind-per-domain convention CO_OWN_TRADE and
-- CO_OWN_DRIP already use. Without this admission every leg insert would
-- raise 23514 on a migrated database and roll back the money movement.
--
-- Full 363 list plus:
--   * 'CO_OWN_SYNDICATE'  both legs of a coown_syndicates escrow movement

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
      'BUY_1ZE',
      'CO_OWN_SYNDICATE'
    )
  );
