-- 379_return_case_buyer_withdrawal.sql
--
-- A buyer could open a return, add evidence, send the item back, accept or
-- decline a remedy, and ask Thryft to step in. What they could not do was end a
-- return they had started. The only route to 'closed' from an unanswered request
-- belonged to an operator (POST /return-cases/:id/close), so a request the buyer
-- no longer wanted stayed open — holding the seller's 72-hour obligation with it
-- — until the seller answered, the buyer escalated, or someone on the platform
-- intervened. A buyer who changed their mind had no way to say so, and their
-- returns list kept showing a case they could not clear.
--
-- eBay treats the buyer-initiated close as a first-class call on the return
-- surface. ReturnCloseRequestParams carries `return_id`, a `close_reason` CODE
-- and separate free-text `comments` (verified against the shipped APK:
-- evidence_id ev_8322f028bd66e7cbc3f9b6d54d83c153319ddd0b64ce0df9b8eed01bee523759),
-- executed by ReturnRemoteDataSource$closeReturn$2
-- (ev_18b9f1f62f185342e6c80fdc899a6d5732fe5f13ecd32ed7f1c5ba4c75116709), with
-- the entry itself gated by a feature toggle and a `getCloseReturnView` read
-- ahead of it. The reason is structured so the counterparty learns WHY their
-- obligation ended without anyone parsing prose.
--
-- Same shape here. The case keeps its existing terminal 'closed' status — the
-- `return_case_status` enum is untouched — so every surface that already treats
-- closed as settled (orders classification, GET /users/me/return-cases, the
-- seller hub queue, the duplicate-request guard on return creation) drops the
-- case with no further change. These two columns state WHO ended it and WHY, in
-- machine-readable terms, which is the difference between a surface that can say
-- "withdrawn by you" and one that can only say "closed". `resolution_notes`
-- stays prose: it holds the buyer's own words when they gave any, and nothing is
-- invented into it.

ALTER TABLE return_cases
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS withdrawal_reason TEXT;

-- A reason with no withdrawal is a defect, not a state: the pair is written by
-- one transaction or not at all. The reason vocabulary itself lives in
-- routes/returns.ts rather than being duplicated in a CHECK, so adding a code
-- never means editing two places.
DO $$
BEGIN
  ALTER TABLE return_cases
    ADD CONSTRAINT return_cases_withdrawal_pair
    CHECK (withdrawal_reason IS NULL OR withdrawn_at IS NOT NULL);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON COLUMN return_cases.withdrawn_at IS
  'Set only by POST /return-cases/:id/withdraw. NULL on an operator or seller closure.';
COMMENT ON COLUMN return_cases.withdrawal_reason IS
  'Machine-readable reason code for a buyer-initiated withdrawal; see RETURN_WITHDRAWAL_REASONS.';
