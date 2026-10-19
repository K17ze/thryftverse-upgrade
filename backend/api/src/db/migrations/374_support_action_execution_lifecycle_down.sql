-- Rollback for 374_support_action_execution_lifecycle.

DROP INDEX IF EXISTS support_action_executions_proposal_idx2;

ALTER TABLE support_action_proposals
  DROP COLUMN IF EXISTS confirmed_by,
  DROP COLUMN IF EXISTS confirmed_at,
  DROP COLUMN IF EXISTS execution_result;
