-- 380_return_request_reason_taxonomy.sql
--
-- `return_cases.reason` says why a case exists, and until now it held whatever a
-- client put there. The creation route accepted `reason: z.string().min(1).max(200)`
-- (backend src/routes/returns.ts), the merchant dashboard sent a category id from
-- category id from the picker its buyers already use
-- (web/src/lib/data/fixtures-commerce.ts RETURN_REASONS -> not_as_described, damaged,
-- wrong_item, authenticity, missing_contents, changed_mind), and the mobile app sent
-- the literal string 'return' for every case it opened
-- (frontend src/screens/OrderSupportScreen.tsx). A return opened because an item
-- arrived damaged and a return opened over a size were stored identically, so the
-- field could not be read back by anything: not the seller deciding, not a count of
-- what returns are about, not a surface naming a case to either party.
--
-- The reference treats this as server-owned vocabulary rather than a client list.
-- com.ebay.mobile.aftersales.rtn.wiremodel.ReturnReasonSelectionModule (verified
-- against the shipped base.apk: evidence_id
-- ev_329a6fdfb40d355902374c3b5d28dc832c75dc0b3b7a8ec9d338ea74d56280f0) carries one
-- domain field, `reasonsSelection: com.ebay.mobile.aftersales.common.wiremodel.
-- SelectionComponent`, composed into the return request by
-- aftersales.rtn.transformer.composable.ReturnReasonSelectionModuleTransformer, and
-- the evidence module beside it keys its guidance off the chosen reason
-- (PhotoModule.photoInstructionReturnReasons / photoRequiredReturnReasons,
-- ev_105b4798c0680bd2fe23bad782d6824b68cb560be405dfa607c80b5a11b1b379). The reason
-- is selected from a list the surface is given; the buyer's own words travel beside
-- it, the same way ReturnCloseRequestParams keeps `comments` apart from
-- `close_reason` (see 379_return_case_buyer_withdrawal.sql).
--
-- The vocabulary itself stays in routes/returns.ts as RETURN_REQUEST_REASONS, in
-- keeping with the decision recorded in 379: a reason list is not duplicated into a
-- CHECK, so adding a code means editing one place and not two. What this migration
-- does is make the stored record agree with it. Every case the app opened carried
-- the meaningless constant, so those rows move to the taxonomy's own catch-all —
-- which is honest, because the buyer's own account of those cases was never stored
-- in `reason` at all: it is in `description`, which is untouched. A row whose reason
-- says something this list does not name keeps its value and is read as unclassified
-- by the client rather than relabelled into a category it never claimed (§11).

UPDATE return_cases
   SET reason = 'changed_mind'
 WHERE reason IS NULL
    OR reason NOT IN (
      'not_as_described', 'damaged', 'wrong_item',
      'authenticity', 'missing_contents', 'changed_mind'
    );

COMMENT ON COLUMN return_cases.reason IS
  'Return-request reason code; see RETURN_REQUEST_REASONS in routes/returns.ts. '
  'Rows created before 380 hold their original text and read as unclassified. '
  'The buyer''s own account is in return_cases.description, never here.';
