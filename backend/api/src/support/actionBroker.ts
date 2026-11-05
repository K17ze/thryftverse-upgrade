import crypto from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { logger } from '../lib/logger.js';
import type {
  ActionProposalState,
  CaseEventActorRole,
  SupportActionProposal,
} from './contracts.js';

// ── Row types (snake_case, matches DB) ──

interface SupportActionProposalRow {
  id: string;
  conversation_id: string;
  case_id: string | null;
  run_id: string | null;
  tool_name: string;
  canonical_arguments: Record<string, unknown>;
  arguments_hash: string;
  target_type: string;
  target_id: string;
  consequence_summary: string;
  policy_decision_id: string | null;
  resource_version: string;
  expires_at: string;
  state: ActionProposalState;
  created_at: string;
  updated_at: string;
}

interface SupportActionExecutionRow {
  id: string;
  proposal_id: string;
  idempotency_key: string;
  executed_by: string | null;
  result_state: 'succeeded' | 'failed' | 'unknown_outcome';
  result_data: Record<string, unknown>;
  created_at: string;
}

const PROPOSAL_COLUMNS = `
  id, conversation_id, case_id, run_id, tool_name, canonical_arguments,
  arguments_hash, target_type, target_id, consequence_summary,
  policy_decision_id, resource_version, expires_at, state,
  created_at, updated_at
`;

const EXECUTION_COLUMNS = `
  id, proposal_id, idempotency_key, executed_by, result_state,
  result_data, created_at
`;

// ── Serialized contracts ──

/**
 * One execution attempt against a confirmed proposal. The row is the durable
 * record of an approval's outcome — a duplicate execution call resolves and
 * replays it instead of re-running the underlying tool.
 */
export interface SupportActionExecution {
  id: string;
  proposalId: string;
  idempotencyKey: string;
  executedBy: string | null;
  resultState: 'succeeded' | 'failed' | 'unknown_outcome';
  resultData: Record<string, unknown>;
  createdAt: string;
}

/** The terminal outcome an executor reports for a claimed proposal. */
export interface ActionExecutionOutcome {
  state: 'succeeded' | 'failed' | 'unknown_outcome';
  result?: Record<string, unknown>;
}

export type ActionExecutor = (
  proposal: SupportActionProposal,
) => Promise<ActionExecutionOutcome> | ActionExecutionOutcome;

export type ActionBrokerErrorCode =
  | 'ACTION_NOT_FOUND'
  | 'ACTION_NOT_PROPOSED'
  | 'ACTION_NOT_CONFIRMED'
  | 'ACTION_NOT_EXECUTING'
  | 'ACTION_EXPIRED'
  | 'ACTION_RESOURCE_VERSION_MISMATCH'
  | 'ACTION_IDEMPOTENCY_CONFLICT';

function actionError(
  code: ActionBrokerErrorCode,
  statusCode: number,
  message: string,
): Error {
  return Object.assign(new Error(message), { code, statusCode });
}

// ── Serializers ──

function serializeActionProposal(
  row: SupportActionProposalRow,
): SupportActionProposal {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    caseId: row.case_id,
    runId: row.run_id,
    toolName: row.tool_name,
    canonicalArguments: row.canonical_arguments,
    argumentsHash: row.arguments_hash,
    targetType: row.target_type,
    targetId: row.target_id,
    consequenceSummary: row.consequence_summary,
    policyDecisionId: row.policy_decision_id,
    resourceVersion: row.resource_version,
    expiresAt: row.expires_at,
    state: row.state,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeExecution(row: SupportActionExecutionRow): SupportActionExecution {
  return {
    id: row.id,
    proposalId: row.proposal_id,
    idempotencyKey: row.idempotency_key,
    executedBy: row.executed_by,
    resultState: row.result_state,
    resultData: row.result_data,
    createdAt: row.created_at,
  };
}

// ── Helpers ──

function hashArguments(argumentsJson: string): string {
  return crypto.createHash('sha256').update(argumentsJson).digest('hex');
}

function isExpired(row: Pick<SupportActionProposalRow, 'expires_at'>): boolean {
  return new Date(row.expires_at).getTime() <= Date.now();
}

/**
 * Audit trail: every approval/execution transition lands on the case's
 * event-sourced timeline as a private event, in the same transaction as the
 * state write. Proposals without a linked case still leave the durable
 * `support_action_executions` row + `confirmed_by`/`confirmed_at` columns.
 */
async function appendActionCaseEvent(
  client: PoolClient,
  caseId: string | null,
  eventType: string,
  actorId: string | null,
  actorRole: CaseEventActorRole,
  payload: Record<string, unknown>,
): Promise<void> {
  if (!caseId) {
    return;
  }
  await client.query(
    `INSERT INTO support_case_events
       (id, case_id, event_type, actor_id, actor_role, payload, is_public)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, FALSE)`,
    [
      `cevt_${crypto.randomUUID()}`,
      caseId,
      eventType,
      actorId,
      actorRole,
      JSON.stringify(payload),
    ],
  );
}

// ── Public API ──

/**
 * Creates a new action proposal record in the 'proposed' state. The proposal
 * records the tool the AI agent wants to invoke, the canonical arguments, the
 * target entity, and a human-readable consequence summary. The proposal must
 * be confirmed by the customer before execution.
 */
export async function createActionProposal(
  db: Pool,
  input: {
    conversationId: string;
    caseId?: string | null;
    runId?: string | null;
    toolName: string;
    canonicalArguments: Record<string, unknown>;
    targetType: string;
    targetId: string;
    consequenceSummary: string;
    policyDecisionId?: string | null;
    resourceVersion?: string;
    expiresAt?: string | null;
  },
): Promise<SupportActionProposal> {
  const id = `act_${crypto.randomUUID()}`;
  const argumentsJson = JSON.stringify(input.canonicalArguments);
  const argumentsHash = hashArguments(argumentsJson);
  const resourceVersion = input.resourceVersion ?? '1';
  const expiresAt = input.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const result = await db.query<SupportActionProposalRow>(
    `
      INSERT INTO support_action_proposals
        (id, conversation_id, case_id, run_id, tool_name, canonical_arguments,
         arguments_hash, target_type, target_id, consequence_summary,
         policy_decision_id, resource_version, expires_at, state)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, 'proposed')
      RETURNING ${PROPOSAL_COLUMNS}
    `,
    [
      id,
      input.conversationId,
      input.caseId ?? null,
      input.runId ?? null,
      input.toolName,
      argumentsJson,
      argumentsHash,
      input.targetType,
      input.targetId,
      input.consequenceSummary,
      input.policyDecisionId ?? null,
      resourceVersion,
      expiresAt,
    ],
  );

  return serializeActionProposal(result.rows[0]);
}

/**
 * Returns an action proposal by id, regardless of caller identity. The route
 * layer is responsible for verifying conversation ownership.
 */
export async function getActionProposal(
  db: Pool,
  proposalId: string,
): Promise<SupportActionProposal | null> {
  const result = await db.query<SupportActionProposalRow>(
    `SELECT ${PROPOSAL_COLUMNS} FROM support_action_proposals WHERE id = $1`,
    [proposalId],
  );

  if (result.rows.length === 0) {
    return null;
  }

  return serializeActionProposal(result.rows[0]);
}

/** Conversation-scoped action proposals for customer clients. Route handlers
 * must verify the caller's conversation membership before exposing these. */
export async function listActionProposalsForConversation(db: Pool, conversationId: string): Promise<SupportActionProposal[]> {
  const result = await db.query<SupportActionProposalRow>(
    `SELECT ${PROPOSAL_COLUMNS} FROM support_action_proposals WHERE conversation_id = $1 ORDER BY created_at ASC`,
    [conversationId],
  );
  return result.rows.map(serializeActionProposal);
}

/**
 * Lists recorded executions for a proposal, oldest first. Normally at most
 * one row exists — the executor/result lifecycle writes it once and replays
 * it on duplicate execution attempts.
 */
export async function listActionExecutions(
  db: Pool,
  proposalId: string,
): Promise<SupportActionExecution[]> {
  const result = await db.query<SupportActionExecutionRow>(
    `SELECT ${EXECUTION_COLUMNS}
     FROM support_action_executions
     WHERE proposal_id = $1
     ORDER BY created_at ASC`,
    [proposalId],
  );
  return result.rows.map(serializeExecution);
}

/**
 * Transitions a proposal from 'proposed' to 'confirmed'.
 *
 * The UPDATE's WHERE clause is the whole validation — expiry
 * (`expires_at > NOW()`) and the caller-asserted resource version are
 * checked in the same atomic statement as the state transition, so an
 * approval can never confirm on stale terms or after its deadline, even
 * under a concurrent state change. A zero-row outcome is classified by a
 * follow-up read into an explicit, typed rejection.
 *
 * Confirm is idempotent: once the proposal has left 'proposed' the decision
 * is durable, so a duplicate confirm replays the recorded outcome (the
 * confirmed proposal, or the terminal execution state) instead of failing
 * or re-deciding. A replayed confirm still enforces the caller-asserted
 * resource version — consent can never be replayed against a version other
 * than the one on record.
 *
 * `expectedResourceVersion` is the version the confirmer reviewed — it must
 * equal the version the proposal was created against, or the consent is for
 * a different resource state (ACTION_RESOURCE_VERSION_MISMATCH).
 */
export async function confirmActionProposal(
  db: Pool,
  proposalId: string,
  input: {
    expectedResourceVersion?: string | null;
    actorId?: string | null;
    actorRole?: CaseEventActorRole;
  } = {},
): Promise<SupportActionProposal> {
  const expectedVersion = input.expectedResourceVersion ?? null;
  const actorId = input.actorId ?? null;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query<SupportActionProposalRow>(
      `
        UPDATE support_action_proposals
        SET state = 'confirmed',
            confirmed_by = $3,
            confirmed_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
          AND state = 'proposed'
          AND expires_at > NOW()
          AND ($2::text IS NULL OR resource_version = $2)
        RETURNING ${PROPOSAL_COLUMNS}
      `,
      [proposalId, expectedVersion, actorId],
    );

    if (result.rows.length === 0) {
      // Classify the rejection precisely — the same failure must surface a
      // distinct code so callers can tell "already decided" from "expired"
      // from "the resource changed under the confirmation dialog".
      const current = await client.query<SupportActionProposalRow>(
        `SELECT ${PROPOSAL_COLUMNS} FROM support_action_proposals WHERE id = $1`,
        [proposalId],
      );
      await client.query('ROLLBACK');
      const row = current.rows[0];
      if (!row) {
        throw actionError('ACTION_NOT_FOUND', 404, 'Action proposal not found');
      }
      if (row.state === 'proposed') {
        // Still undecided — the atomic UPDATE only missed because the expiry
        // deadline passed or the caller's asserted version drifted.
        if (isExpired(row)) {
          throw actionError('ACTION_EXPIRED', 410, 'Action proposal has expired');
        }
        throw actionError(
          'ACTION_RESOURCE_VERSION_MISMATCH',
          409,
          'The target resource changed since this action was proposed',
        );
      }
      if (row.state === 'rejected') {
        throw actionError(
          'ACTION_NOT_PROPOSED',
          409,
          `Action proposal cannot be confirmed from state '${row.state}'`,
        );
      }
      // Past 'proposed' the approval was already decided — replay the
      // recorded outcome (confirmed, or the terminal execution state) rather
      // than re-deciding. The asserted version is still enforced: consent
      // must never replay against a version other than the one on record.
      if (expectedVersion != null && row.resource_version !== expectedVersion) {
        throw actionError(
          'ACTION_RESOURCE_VERSION_MISMATCH',
          409,
          'The target resource changed since this action was proposed',
        );
      }
      logger.info(
        { proposalId, state: row.state },
        '[actionBroker] duplicate confirm replayed',
      );
      return serializeActionProposal(row);
    }

    const confirmed = result.rows[0];
    await appendActionCaseEvent(
      client,
      confirmed.case_id,
      'action_confirmed',
      actorId,
      input.actorRole ?? 'system',
      {
        actionId: proposalId,
        toolName: confirmed.tool_name,
        targetType: confirmed.target_type,
        targetId: confirmed.target_id,
      },
    );
    await client.query('COMMIT');

    logger.info(
      { proposalId, actorId },
      '[actionBroker] action proposal confirmed',
    );

    return serializeActionProposal(confirmed);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Transitions a proposal from 'proposed' to 'rejected'. Only proposals in the
 * 'proposed' state can be rejected. Returns the updated proposal.
 */
export async function rejectActionProposal(
  db: Pool,
  proposalId: string,
  input: {
    actorId?: string | null;
    actorRole?: CaseEventActorRole;
  } = {},
): Promise<SupportActionProposal> {
  const actorId = input.actorId ?? null;

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<SupportActionProposalRow>(
      `
        UPDATE support_action_proposals
        SET state = 'rejected', updated_at = NOW()
        WHERE id = $1 AND state = 'proposed'
        RETURNING ${PROPOSAL_COLUMNS}
      `,
      [proposalId],
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      throw actionError(
        'ACTION_NOT_PROPOSED',
        409,
        'Action proposal not found or not in proposed state',
      );
    }

    const rejected = result.rows[0];
    await appendActionCaseEvent(
      client,
      rejected.case_id,
      'action_rejected',
      actorId,
      input.actorRole ?? 'system',
      { actionId: proposalId, toolName: rejected.tool_name },
    );
    await client.query('COMMIT');

    logger.info(
      { proposalId, actorId },
      '[actionBroker] action proposal rejected',
    );

    return serializeActionProposal(rejected);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Executes a confirmed proposal through the supplied executor, driving the
 * full lifecycle: confirmed → executing → succeeded/failed/unknown_outcome.
 *
 * Phase 1 claims the proposal atomically (row lock + state/expiry/version
 * checks + execution row + audit event, one transaction). The executor then
 * runs outside the transaction — a crash between phases leaves the proposal
 * 'executing' with an 'unknown_outcome' execution row, which is exactly the
 * unresolved state the contract names. Phase 3 records the outcome and the
 * audit event in a second transaction.
 *
 * Duplicate execution — same proposal, or the same idempotency key — replays
 * the recorded execution instead of re-running the tool.
 */
export async function executeActionProposal(
  db: Pool,
  proposalId: string,
  input: {
    executor: ActionExecutor;
    executedBy?: string | null;
    actorRole?: CaseEventActorRole;
    idempotencyKey?: string | null;
    expectedResourceVersion?: string | null;
  },
): Promise<{
  proposal: SupportActionProposal;
  execution: SupportActionExecution;
  replayed: boolean;
}> {
  const executedBy = input.executedBy ?? null;
  const actorRole = input.actorRole ?? 'system';

  // ── Phase 1: atomic claim ──
  const client = await db.connect();
  let claimed: SupportActionProposalRow;
  let executionRow: SupportActionExecutionRow;
  try {
    await client.query('BEGIN');

    const proposalResult = await client.query<SupportActionProposalRow>(
      `SELECT ${PROPOSAL_COLUMNS} FROM support_action_proposals WHERE id = $1 FOR UPDATE`,
      [proposalId],
    );
    const proposal = proposalResult.rows[0];
    if (!proposal) {
      await client.query('ROLLBACK');
      throw actionError('ACTION_NOT_FOUND', 404, 'Action proposal not found');
    }

    // Replay check runs before any state validation: a duplicate attempt
    // returns the recorded outcome even though the proposal has long since
    // moved past 'confirmed'.
    const existingResult = await client.query<SupportActionExecutionRow>(
      `SELECT ${EXECUTION_COLUMNS}
       FROM support_action_executions
       WHERE proposal_id = $1 OR idempotency_key = $2
       ORDER BY created_at ASC
       LIMIT 1`,
      [proposalId, input.idempotencyKey ?? null],
    );
    const prior = existingResult.rows[0];
    if (prior) {
      await client.query('COMMIT');
      if (prior.proposal_id !== proposalId) {
        throw actionError(
          'ACTION_IDEMPOTENCY_CONFLICT',
          409,
          'Idempotency key already belongs to a different action execution',
        );
      }
      logger.info(
        { proposalId, executionId: prior.id },
        '[actionBroker] duplicate execution replayed',
      );
      return {
        proposal: serializeActionProposal(proposal),
        execution: serializeExecution(prior),
        replayed: true,
      };
    }

    if (proposal.state !== 'confirmed') {
      await client.query('ROLLBACK');
      throw actionError(
        'ACTION_NOT_CONFIRMED',
        409,
        `Action proposal cannot execute from state '${proposal.state}'`,
      );
    }
    if (isExpired(proposal)) {
      await client.query('ROLLBACK');
      throw actionError('ACTION_EXPIRED', 410, 'Action proposal has expired');
    }
    if (
      input.expectedResourceVersion != null &&
      proposal.resource_version !== input.expectedResourceVersion
    ) {
      await client.query('ROLLBACK');
      throw actionError(
        'ACTION_RESOURCE_VERSION_MISMATCH',
        409,
        'The target resource changed since this action was proposed',
      );
    }

    await client.query(
      `UPDATE support_action_proposals
       SET state = 'executing', updated_at = NOW()
       WHERE id = $1`,
      [proposalId],
    );

    const executionId = `actexec_${crypto.randomUUID()}`;
    const inserted = await client.query<SupportActionExecutionRow>(
      `INSERT INTO support_action_executions
         (id, proposal_id, idempotency_key, executed_by, result_state, result_data)
       VALUES ($1, $2, $3, $4, 'unknown_outcome', $5::jsonb)
       RETURNING ${EXECUTION_COLUMNS}`,
      [
        executionId,
        proposalId,
        input.idempotencyKey ?? executionId,
        executedBy,
        JSON.stringify({ phase: 'executing' }),
      ],
    );
    executionRow = inserted.rows[0];
    claimed = { ...proposal, state: 'executing' };

    await appendActionCaseEvent(
      client,
      proposal.case_id,
      'action_execution_started',
      executedBy,
      actorRole,
      {
        actionId: proposalId,
        executionId,
        toolName: proposal.tool_name,
        targetType: proposal.target_type,
        targetId: proposal.target_id,
      },
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    // The replay pre-check runs under the proposal's row lock, but two
    // executions of *different* proposals can still race on the same
    // idempotency key — translate the unique-violation into the same typed
    // conflict a pre-check hit would have produced.
    if ((error as { code?: string }).code === '23505') {
      throw actionError(
        'ACTION_IDEMPOTENCY_CONFLICT',
        409,
        'Idempotency key already belongs to a different action execution',
      );
    }
    throw error;
  } finally {
    client.release();
  }

  // ── Phase 2: run the executor outside the transaction ──
  let outcome: ActionExecutionOutcome;
  try {
    outcome = await input.executor(serializeActionProposal(claimed));
  } catch (error) {
    outcome = {
      state: 'failed',
      result: {
        error: error instanceof Error ? error.message : String(error),
      },
    };
  }
  const resultData = outcome.result ?? {};

  // ── Phase 3: record the outcome + audit ──
  const finish = await db.connect();
  try {
    await finish.query('BEGIN');

    const execUpdate = await finish.query<SupportActionExecutionRow>(
      `UPDATE support_action_executions
       SET result_state = $2, result_data = $3::jsonb
       WHERE id = $1
       RETURNING ${EXECUTION_COLUMNS}`,
      [executionRow.id, outcome.state, JSON.stringify(resultData)],
    );
    executionRow = execUpdate.rows[0] ?? executionRow;

    const proposalUpdate = await finish.query<SupportActionProposalRow>(
      `UPDATE support_action_proposals
       SET state = $2, execution_result = $3::jsonb, updated_at = NOW()
       WHERE id = $1 AND state = 'executing'
       RETURNING ${PROPOSAL_COLUMNS}`,
      [proposalId, outcome.state, JSON.stringify(resultData)],
    );
    const finalProposal = proposalUpdate.rows[0]
      ?? (await finish.query<SupportActionProposalRow>(
        `SELECT ${PROPOSAL_COLUMNS} FROM support_action_proposals WHERE id = $1`,
        [proposalId],
      )).rows[0];

    await appendActionCaseEvent(
      finish,
      claimed.case_id,
      outcome.state === 'succeeded'
        ? 'action_execution_completed'
        : 'action_execution_failed',
      executedBy,
      actorRole,
      {
        actionId: proposalId,
        executionId: executionRow.id,
        toolName: claimed.tool_name,
        resultState: outcome.state,
      },
    );
    await finish.query('COMMIT');

    logger.info(
      { proposalId, executionId: executionRow.id, resultState: outcome.state },
      '[actionBroker] action execution recorded',
    );

    return {
      proposal: serializeActionProposal(finalProposal),
      execution: serializeExecution(executionRow),
      replayed: false,
    };
  } catch (error) {
    await finish.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    finish.release();
  }
}

/**
 * Records the execution result of an in-flight proposal. Kept for callers
 * that own their own claim path; results may only be recorded from the
 * 'executing' state so the lifecycle can never skip the claim phase.
 */
export async function recordExecutionResult(
  db: Pool,
  proposalId: string,
  resultState: 'succeeded' | 'failed' | 'unknown_outcome',
  executionResult?: Record<string, unknown>,
): Promise<SupportActionProposal> {
  const result = await db.query<SupportActionProposalRow>(
    `
      UPDATE support_action_proposals
      SET state = $2,
          execution_result = COALESCE($3::jsonb, execution_result),
          updated_at = NOW()
      WHERE id = $1 AND state = 'executing'
      RETURNING ${PROPOSAL_COLUMNS}
    `,
    [proposalId, resultState, executionResult ? JSON.stringify(executionResult) : null],
  );

  if (result.rows.length === 0) {
    throw actionError(
      'ACTION_NOT_EXECUTING',
      409,
      'Action proposal not found or not currently executing',
    );
  }

  logger.info(
    { proposalId, resultState },
    '[actionBroker] execution result recorded',
  );

  return serializeActionProposal(result.rows[0]);
}

export { logger };
