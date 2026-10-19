// Support action approval lifecycle (R11).
//
//   - confirm is atomic: state='proposed' AND expires_at > NOW() AND
//     resource_version = expected are all part of the same UPDATE, so expired
//     and stale-version approvals can never confirm — each failure surfaces a
//     distinct typed code
//   - executeActionProposal drives confirmed → executing → succeeded/failed
//     with a durable support_action_executions row + private case events
//   - duplicate execution replays the recorded outcome — the executor never
//     runs twice
//   - a thrown executor is recorded as 'failed', never swallowed
//
// Vitest dialect; matcher-driven fake pool, same convention as
// reportSafetyBridge.test.ts / ugcReportEvidence.test.ts.

import assert from 'node:assert/strict';
import { describe, expect, it, vi } from 'vitest';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import {
  confirmActionProposal,
  executeActionProposal,
  listActionExecutions,
} from '../support/actionBroker.js';

// ── Fake pool ────────────────────────────────────────────────────────────────

type QueryMatcher = (
  text: string,
  params: unknown[],
) => { rows: QueryResultRow[]; rowCount: number } | undefined;

function createMockDb(matcher: QueryMatcher) {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params: params ?? [] });
      const result = matcher(text, params ?? []);
      if (result === undefined) {
        return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
      }
      return result as QueryResult<T>;
    },
    async connect() {
      return {
        query: (text: string, params?: unknown[]) => db.query(text, params),
        release: () => {},
      };
    },
  };
  return db;
}

function rows(r: QueryResultRow[]) {
  return { rows: r, rowCount: r.length };
}

function empty() {
  return { rows: [], rowCount: 0 };
}

const FUTURE = '2999-01-01T00:00:00.000Z';
const PAST = '2020-01-01T00:00:00.000Z';

function proposalRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'act_1',
    conversation_id: 'conv_1',
    case_id: 'case_1',
    run_id: 'run_1',
    tool_name: 'order.refund',
    canonical_arguments: { orderId: 'ord_1', amountGbp: '10.00' },
    arguments_hash: 'hash',
    target_type: 'order',
    target_id: 'ord_1',
    consequence_summary: 'Refund £10.00',
    policy_decision_id: null,
    resource_version: '7',
    expires_at: FUTURE,
    state: 'proposed',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function executionRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'actexec_1',
    proposal_id: 'act_1',
    idempotency_key: 'exec-key-1',
    executed_by: 'user-me',
    result_state: 'succeeded',
    result_data: { refundId: 'ref_1' },
    created_at: '2026-01-01T00:05:00.000Z',
    ...overrides,
  };
}

// ── confirmActionProposal ────────────────────────────────────────────────────

describe('confirmActionProposal', () => {
  it('confirms atomically and records the actor + audit event', async () => {
    const db = createMockDb((text, params) => {
      if (/UPDATE support_action_proposals/i.test(text)) {
        // The atomic predicate must be part of the UPDATE itself.
        expect(text).toContain("state = 'proposed'");
        expect(text).toContain('expires_at > NOW()');
        expect(text).toContain('resource_version = $2');
        return rows([proposalRow({ state: 'confirmed' })]);
      }
      if (/INSERT INTO support_case_events/i.test(text)) {
        expect(params[2]).toBe('action_confirmed');
        expect(params[3]).toBe('user-me');
        expect(params[4]).toBe('customer');
        return rows([{ id: params[0] }]);
      }
      return empty();
    });

    const proposal = await confirmActionProposal(db as unknown as Pool, 'act_1', {
      expectedResourceVersion: '7',
      actorId: 'user-me',
      actorRole: 'customer',
    });
    expect(proposal.state).toBe('confirmed');
    // expectedResourceVersion bound as $2 of the UPDATE.
    const update = db.calls.find((c) => /UPDATE support_action_proposals/i.test(c.text));
    expect(update!.params[1]).toBe('7');
    expect(update!.params[2]).toBe('user-me');
    expect(db.calls.some((c) => c.text === 'COMMIT')).toBe(true);
  });

  it('rejects an expired proposal with ACTION_EXPIRED', async () => {
    const db = createMockDb((text) => {
      if (/UPDATE support_action_proposals/i.test(text)) return empty();
      if (/SELECT[\s\S]*FROM support_action_proposals/i.test(text) && /WHERE id = \$1/i.test(text)) {
        return rows([proposalRow({ expires_at: PAST })]);
      }
      return empty();
    });

    await expect(
      confirmActionProposal(db as unknown as Pool, 'act_1'),
    ).rejects.toMatchObject({ code: 'ACTION_EXPIRED', statusCode: 410 });
    expect(db.calls.some((c) => c.text === 'ROLLBACK')).toBe(true);
  });

  it('rejects a stale resource version with ACTION_RESOURCE_VERSION_MISMATCH', async () => {
    const db = createMockDb((text) => {
      if (/UPDATE support_action_proposals/i.test(text)) return empty();
      if (/FROM support_action_proposals/i.test(text)) {
        return rows([proposalRow({ resource_version: '7' })]);
      }
      return empty();
    });

    // The customer reviewed version 6; the proposal was minted against 7.
    await expect(
      confirmActionProposal(db as unknown as Pool, 'act_1', {
        expectedResourceVersion: '6',
      }),
    ).rejects.toMatchObject({
      code: 'ACTION_RESOURCE_VERSION_MISMATCH',
      statusCode: 409,
    });
  });

  it('replays a duplicate confirm against a consumed proposal', async () => {
    const db = createMockDb((text) => {
      if (/UPDATE support_action_proposals/i.test(text)) return empty();
      if (/FROM support_action_proposals/i.test(text)) {
        // Already executed AND past its expiry: the recorded outcome is the
        // proposal's terminal state — a duplicate confirm replays it, never
        // re-decides, and expiry cannot rewrite a decision already made.
        return rows([proposalRow({ state: 'succeeded', expires_at: PAST })]);
      }
      return empty();
    });

    const proposal = await confirmActionProposal(db as unknown as Pool, 'act_1', {
      expectedResourceVersion: '7',
    });
    expect(proposal.state).toBe('succeeded');
    // No state write and no duplicate audit event on the replay path.
    expect(
      db.calls.some((c) => /INSERT INTO support_case_events/i.test(c.text)),
    ).toBe(false);
  });

  it('rejects a replayed confirm that asserts a different resource version', async () => {
    const db = createMockDb((text) => {
      if (/UPDATE support_action_proposals/i.test(text)) return empty();
      if (/FROM support_action_proposals/i.test(text)) {
        return rows([proposalRow({ state: 'confirmed', resource_version: '7' })]);
      }
      return empty();
    });

    await expect(
      confirmActionProposal(db as unknown as Pool, 'act_1', {
        expectedResourceVersion: '6',
      }),
    ).rejects.toMatchObject({
      code: 'ACTION_RESOURCE_VERSION_MISMATCH',
      statusCode: 409,
    });
  });

  it('rejects confirm on a rejected proposal with ACTION_NOT_PROPOSED', async () => {
    const db = createMockDb((text) => {
      if (/UPDATE support_action_proposals/i.test(text)) return empty();
      if (/FROM support_action_proposals/i.test(text)) {
        return rows([proposalRow({ state: 'rejected' })]);
      }
      return empty();
    });

    await expect(
      confirmActionProposal(db as unknown as Pool, 'act_1'),
    ).rejects.toMatchObject({ code: 'ACTION_NOT_PROPOSED', statusCode: 409 });
  });
});

// ── executeActionProposal ────────────────────────────────────────────────────

describe('executeActionProposal', () => {
  it('drives confirmed → executing → succeeded with an execution row + audit', async () => {
    const phases: string[] = [];
    const db = createMockDb((text, params) => {
      if (/SELECT[\s\S]*FROM support_action_proposals[\s\S]*FOR UPDATE/i.test(text)) {
        return rows([proposalRow({ state: 'confirmed' })]);
      }
      if (/FROM support_action_executions/i.test(text)) return empty();
      if (/UPDATE support_action_proposals/i.test(text)) {
        if (/SET state = 'executing'/i.test(text)) return empty();
        return rows([proposalRow({ state: 'succeeded' })]);
      }
      if (/INSERT INTO support_action_executions/i.test(text)) {
        return rows([
          executionRow({ result_state: 'unknown_outcome', result_data: { phase: 'executing' } }),
        ]);
      }
      if (/UPDATE support_action_executions/i.test(text)) {
        return rows([executionRow({ id: params[0], result_state: params[1], result_data: params[2] })]);
      }
      if (/INSERT INTO support_case_events/i.test(text)) {
        phases.push(String(params[2]));
        return rows([{ id: params[0] }]);
      }
      return empty();
    });

    const executor = vi.fn(async () => ({
      state: 'succeeded' as const,
      result: { refundId: 'ref_1' },
    }));

    const outcome = await executeActionProposal(db as unknown as Pool, 'act_1', {
      executor,
      executedBy: 'user-me',
      actorRole: 'customer',
      idempotencyKey: 'exec-key-1',
      expectedResourceVersion: '7',
    });

    expect(outcome.replayed).toBe(false);
    expect(outcome.proposal.state).toBe('succeeded');
    expect(outcome.execution.resultState).toBe('succeeded');
    expect(executor).toHaveBeenCalledOnce();
    assert.deepEqual(phases, [
      'action_execution_started',
      'action_execution_completed',
    ]);
  });

  it('replays the recorded outcome on duplicate execution', async () => {
    const db = createMockDb((text) => {
      if (/SELECT[\s\S]*FROM support_action_proposals[\s\S]*FOR UPDATE/i.test(text)) {
        return rows([proposalRow({ state: 'succeeded' })]);
      }
      if (/FROM support_action_executions/i.test(text)) {
        return rows([executionRow()]);
      }
      return empty();
    });

    const executor = vi.fn(async () => ({ state: 'succeeded' as const }));
    const outcome = await executeActionProposal(db as unknown as Pool, 'act_1', {
      executor,
      idempotencyKey: 'exec-key-1',
    });

    expect(outcome.replayed).toBe(true);
    expect(outcome.execution.resultState).toBe('succeeded');
    expect(outcome.execution.resultData).toEqual({ refundId: 'ref_1' });
    // The tool never re-ran and no state write happened.
    expect(executor).not.toHaveBeenCalled();
    expect(
      db.calls.some((c) => /INSERT INTO support_action_executions/i.test(c.text)),
    ).toBe(false);
  });

  it('refuses to execute an unconfirmed proposal', async () => {
    const db = createMockDb((text) => {
      if (/FOR UPDATE/i.test(text)) return rows([proposalRow({ state: 'proposed' })]);
      return empty();
    });
    const executor = vi.fn();
    await expect(
      executeActionProposal(db as unknown as Pool, 'act_1', { executor }),
    ).rejects.toMatchObject({ code: 'ACTION_NOT_CONFIRMED', statusCode: 409 });
    expect(executor).not.toHaveBeenCalled();
  });

  it('refuses to execute an expired proposal', async () => {
    const db = createMockDb((text) => {
      if (/FOR UPDATE/i.test(text)) {
        return rows([proposalRow({ state: 'confirmed', expires_at: PAST })]);
      }
      return empty();
    });
    await expect(
      executeActionProposal(db as unknown as Pool, 'act_1', {
        executor: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: 'ACTION_EXPIRED', statusCode: 410 });
  });

  it('records executor failure as failed, never silently', async () => {
    const db = createMockDb((text, params) => {
      if (/FOR UPDATE/i.test(text)) return rows([proposalRow({ state: 'confirmed' })]);
      if (/INSERT INTO support_action_executions/i.test(text)) {
        return rows([executionRow({ result_state: 'unknown_outcome' })]);
      }
      if (/UPDATE support_action_executions/i.test(text)) {
        return rows([executionRow({ result_state: params[1], result_data: params[2] })]);
      }
      if (/UPDATE support_action_proposals/i.test(text)) {
        return rows([proposalRow({ state: 'failed' })]);
      }
      if (/INSERT INTO support_case_events/i.test(text)) return rows([{ id: params[0] }]);
      return empty();
    });

    const outcome = await executeActionProposal(db as unknown as Pool, 'act_1', {
      executor: async () => {
        throw new Error('payment rail down');
      },
    });

    expect(outcome.proposal.state).toBe('failed');
    expect(outcome.execution.resultState).toBe('failed');
    const failEvent = db.calls.find(
      (c) => /INSERT INTO support_case_events/i.test(c.text) && c.params[2] === 'action_execution_failed',
    );
    assert.ok(failEvent, 'failure audited on the case timeline');
  });
});

// ── listActionExecutions ────────────────────────────────────────────────────

describe('listActionExecutions', () => {
  it('returns recorded executions for the proposal', async () => {
    const db = createMockDb((text) => {
      if (/FROM support_action_executions/i.test(text)) return rows([executionRow()]);
      return empty();
    });
    const list = await listActionExecutions(db as unknown as Pool, 'act_1');
    expect(list).toHaveLength(1);
    expect(list[0].proposalId).toBe('act_1');
    expect(list[0].resultState).toBe('succeeded');
  });
});
