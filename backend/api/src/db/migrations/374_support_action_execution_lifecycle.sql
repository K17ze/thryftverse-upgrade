-- 374: Support action approval lifecycle columns.
--
-- confirmActionProposal/executeActionProposal now enforce expiry and
-- resource_version atomically and drive proposals through an explicit
-- confirmed → executing → succeeded/failed/unknown_outcome lifecycle. These
-- columns record who confirmed and when, plus the final recorded outcome.
--
-- `execution_result` also repairs a latent write: recordExecutionResult has
-- always written this column, which was never created by migration 151.

ALTER TABLE support_action_proposals
  ADD COLUMN IF NOT EXISTS confirmed_by TEXT,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS execution_result JSONB;

-- One execution row per proposal (replays resolve it) and fast lookup of
-- in-flight executions for reconciliation sweeps.
CREATE INDEX IF NOT EXISTS support_action_executions_proposal_idx2
  ON support_action_executions (proposal_id, created_at DESC);
