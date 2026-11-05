/**
 * Web agents service — mirrors frontend/src/services/botsApi.ts and the
 * backend contract in backend/api/src/routes/bots.ts:
 *
 *  - GET  /bots/system  → the public system-bot directory ('stock').
 *  - GET  /bots         → the caller's own custom bots ('own'). Auth required;
 *                         a guest 401 propagates — never masked as "empty".
 *  - POST /bots         → creates a custom bot. We always create drafts
 *                         (isDraft: true) with a real agentConfig, so the
 *                         published-agent validation (instructions ≥ 20 chars
 *                         + 'reply_in_chat' permission) is not silently 400ing
 *                         every create.
 *  - PATCH /bots/:id    → owner-only on custom bots; the status enum is
 *                         'available' | 'local-only' | 'backend-required' |
 *                         'disabled' — 'active'/'paused' do not exist.
 *
 * There is no user-level install on the wire: bots deploy into
 * conversations via POST /chat/conversations/:id/bots/:botId/deploy
 * (services/conversationAgents.ts). Display fields the wire doesn't carry
 * (install counts, automation triggers) stay on fixture rows only.
 */

import { fetchJson } from '../http';
import type {
  AgentBot,
  AgentBotStatus,
  AgentCapability,
  AgentModelId,
  AgentPurposeId,
  AgentRunEntry,
  AgentRunOutcome,
  AgentTriggerMode,
} from '@/lib/contracts/agents';
import {
  DEFAULT_MODEL,
  SUPPORTED_MODELS,
  isAgentCapability,
} from '@/lib/contracts/agents';

export * from './agentIntent';
export * from './agentMemory';

interface ApiAgentConfig {
  instructions?: string;
  model?: string;
  triggerMode?: string;
  responseLength?: string;
  tone?: string;
  reasoningEffort?: string;
  historyLimit?: number;
  starterPrompts?: string[];
}

interface ApiBotRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  commandHint?: string;
  category: 'moderation' | 'commerce' | 'automation' | 'assistant' | 'safety' | 'styling';
  type: 'system' | 'custom';
  status: string;
  runtimeMode?: string;
  isDraft: boolean;
  permissions?: unknown;
  icon?: string | null;
  agentConfig?: ApiAgentConfig | null;
  runtimeReady?: boolean;
  runtimeReadinessReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

const CATEGORY_MAP: Record<string, AgentBot['category']> = {
  moderation: 'safety',
  commerce: 'commerce',
  automation: 'automation',
  assistant: 'assistant',
  safety: 'safety',
  styling: 'styling',
};

const MODEL_IDS = new Set<string>(SUPPORTED_MODELS.map((m) => m.value));

function asModelId(value: unknown): AgentModelId | undefined {
  return typeof value === 'string' && MODEL_IDS.has(value)
    ? (value as AgentModelId)
    : undefined;
}

function asTriggerMode(value: unknown): AgentTriggerMode | undefined {
  return value === 'mention' || value === 'command' || value === 'always'
    ? value
    : undefined;
}

function asBotStatus(value: unknown): AgentBotStatus | undefined {
  return value === 'available' ||
    value === 'local-only' ||
    value === 'backend-required' ||
    value === 'disabled'
    ? value
    : undefined;
}

function permissionsToStrings(permissions: unknown): string[] {
  if (!Array.isArray(permissions)) return [];
  return permissions.filter((p): p is string => typeof p === 'string');
}

function permissionsToCapabilities(permissions: unknown): AgentCapability[] {
  return permissionsToStrings(permissions).filter(isAgentCapability);
}

function mapBotRow(row: ApiBotRow, origin: 'stock' | 'own'): AgentBot {
  const status = asBotStatus(row.status);
  const model = asModelId(row.agentConfig?.model);
  const triggerMode = asTriggerMode(row.agentConfig?.triggerMode);
  return {
    id: row.id,
    name: row.name,
    purpose: row.description || row.commandHint || row.name,
    description: row.description || '',
    category: CATEGORY_MAP[row.category] ?? 'automation',
    purposeId: null,
    ...(model ? { model } : {}),
    ...(triggerMode ? { triggerMode } : {}),
    creator: origin === 'stock' ? 'Thryftverse' : 'You',
    origin,
    capabilities: permissionsToCapabilities(row.permissions),
    permissions: permissionsToStrings(row.permissions),
    ...(status ? { status } : {}),
    enabled: status === 'available',
    isDraft: row.isDraft === true,
    // Only the owner of a custom bot can PATCH it — the directory is
    // read-only, so stock rows never get a status toggle.
    canToggle: origin === 'own',
    runtimeReady: row.runtimeReady,
    runtimeReadinessReason: row.runtimeReadinessReason ?? null,
    agentInstructions: row.agentConfig?.instructions ?? '',
    agentConfig: row.agentConfig ?? undefined,
    createdAt: row.createdAt ?? '',
  };
}

export async function fetchAgentBots(signal?: AbortSignal): Promise<AgentBot[]> {
  // Both legs reject honestly: /bots requires auth (a guest 401 surfaces as
  // the sign-in wall) and a failed /bots/system must not render as an
  // empty directory.
  const [system, custom] = await Promise.all([
    fetchJson<{ ok: true; items: ApiBotRow[] }>('/bots/system', undefined, { signal }),
    fetchJson<{ ok: true; items: ApiBotRow[] }>('/bots', undefined, { signal }),
  ]);
  return [
    ...system.items.map((r) => mapBotRow(r, 'stock')),
    ...custom.items.map((r) => mapBotRow(r, 'own')),
  ];
}

// ---------------------------------------------------------------------------
// Agent runs — GET /agent-runs (index.ts). Rows carry id, botId,
// conversationId, triggerType, status, errorMessage, token counts and
// timestamps. There is no action/target/botName on the wire: the action is
// derived from triggerType, the target is the conversation id, and the bot
// name is joined from the bots list at render time.
// ---------------------------------------------------------------------------

interface ApiAgentRunRow {
  id: string;
  botId?: string;
  conversationId?: string;
  triggerType?: string;
  status?: string;
  errorMessage?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  createdAt?: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

const RUN_STATUS_OUTCOME: Record<string, AgentRunOutcome> = {
  queued: 'queued',
  running: 'running',
  waiting_for_approval: 'awaiting_approval',
  waiting_for_input: 'waiting_for_input',
  succeeded: 'succeeded',
  completed: 'succeeded',
  failed: 'failed',
  timed_out: 'timed_out',
  cancelled: 'cancelled',
  unknown_outcome: 'unknown_outcome',
};

const TRIGGER_ACTION: Record<string, string> = {
  mention: 'Replied to a mention',
  command: 'Answered a command',
  always: 'Replied in chat',
};

export async function fetchAgentRuns(
  botId?: string,
  signal?: AbortSignal,
): Promise<AgentRunEntry[]> {
  const params = new URLSearchParams();
  if (botId) params.set('botId', botId);
  params.set('limit', '100');
  const payload = await fetchJson<{ ok: boolean; items: ApiAgentRunRow[] }>(
    `/agent-runs?${params.toString()}`,
    undefined,
    { signal },
  );
  return (payload.items ?? []).map((r) => ({
    id: r.id,
    botId: r.botId ?? '',
    ...(r.conversationId ? { conversationId: r.conversationId } : {}),
    action: TRIGGER_ACTION[r.triggerType ?? ''] ?? 'Ran',
    outcome: RUN_STATUS_OUTCOME[r.status ?? ''] ?? 'unknown_outcome',
    detail: r.errorMessage ?? undefined,
    at: r.createdAt ?? '',
  }));
}

// ---------------------------------------------------------------------------
// Bot writes — POST/PATCH/DELETE /bots. All bodies match the zod schemas in
// backend/api/src/routes/bots.ts exactly.
// ---------------------------------------------------------------------------

export async function createAgentBot(input: {
  name: string;
  /** Job description — becomes description plus the agent's instructions. */
  description: string;
  category: AgentBot['category'];
  /** Permission strings — 'reply_in_chat' is always included so the bot can
   *  pass publish validation later. */
  permissions?: string[];
  triggerMode?: AgentTriggerMode;
  purposeId?: AgentPurposeId | null;
}): Promise<AgentBot> {
  const instructions =
    `You are ${input.name}, a Thryftverse agent. ${input.description}`.slice(0, 8000);
  const commandHint = `/${
    input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'agent'
  }`;
  const permissions = [...new Set(['reply_in_chat', ...(input.permissions ?? [])])];

  const res = await fetchJson<{
    ok: true;
    id: string;
    slug: string;
    name: string;
    type: string;
    status: string;
    runtimeMode: string;
    isDraft: boolean;
    agentConfig?: ApiAgentConfig | null;
    runtimeReady?: boolean;
    runtimeReadinessReason?: string | null;
  }>('/bots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      description: input.description,
      commandHint,
      category: input.category,
      permissions,
      isDraft: true,
      agentConfig: {
        instructions,
        model: DEFAULT_MODEL,
        triggerMode: input.triggerMode ?? 'mention',
        responseLength: 'balanced',
        tone: 'focused',
        reasoningEffort: 'medium',
        historyLimit: 16,
        starterPrompts: [],
      },
    }),
  });

  const status = asBotStatus(res.status);
  const model = asModelId(res.agentConfig?.model);
  const triggerMode = asTriggerMode(res.agentConfig?.triggerMode);
  return {
    id: res.id,
    name: res.name,
    purpose: input.description,
    description: input.description,
    category: CATEGORY_MAP[input.category] ?? 'automation',
    purposeId: input.purposeId ?? null,
    ...(model ? { model } : {}),
    ...(triggerMode ? { triggerMode } : {}),
    creator: 'You',
    origin: 'own',
    capabilities: (input.permissions ?? []).filter(isAgentCapability),
    permissions,
    ...(status ? { status } : {}),
    enabled: status === 'available',
    isDraft: res.isDraft === true,
    canToggle: true,
    runtimeReady: res.runtimeReady,
    runtimeReadinessReason: res.runtimeReadinessReason ?? null,
    createdAt: '',
  };
}

export async function deleteAgentBot(botId: string): Promise<void> {
  await fetchJson(`/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' });
}

export interface UpdateAgentBotInput {
  name?: string;
  /** Job description — rewritten into the agent's instructions, as at create. */
  description?: string;
  category?: AgentBot['category'];
  permissions?: string[];
}

/** Command hint derived from the display name — mirrors createAgentBot. */
function commandHintFor(name: string): string {
  return `/${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'agent'
  }`;
}

function wireCategoryFor(category: AgentBot['category']): string | undefined {
  // Prefer the wire key that is spelled like the display category; only then
  // fall back to the first wire key that maps onto it (e.g. 'moderation' and
  // 'safety' both display as safety, and 'safety' is the honest choice).
  if (CATEGORY_MAP[category] === category) return category;
  const entry = Object.entries(CATEGORY_MAP).find(([, label]) => label === category);
  return entry?.[0];
}

/**
 * Edit an existing agent — `PATCH /bots/:botId` (backend/api/src/routes/bots.ts:1173).
 *
 * The browser could create, publish, version, roll back, playground and trace an
 * agent but had no way to change one; the owner had to delete and recreate it.
 *
 * Two details the route makes easy to get wrong:
 *  1. Instructions live in `agentConfig`, and create derives them from the name
 *     and description — so an edit has to rebuild them, or the agent keeps
 *     introducing itself with its old name.
 *  2. Sending `agentConfig` without `status`/`runtimeMode` makes the route force
 *     `status='available'` and `runtime_mode='ai'`. That would silently enable a
 *     draft, so the current values are sent explicitly alongside it.
 *
 * @param current the bot as the caller already holds it (from `fetchAgentBots`)
 */
export async function updateAgentBot(
  botId: string,
  current: AgentBot,
  input: UpdateAgentBotInput,
): Promise<void> {
  const name = input.name?.trim();
  const description = input.description?.trim();
  const category = input.category && input.category !== current.category
    ? wireCategoryFor(input.category)
    : undefined;

  const body: Record<string, unknown> = {};
  if (name && name !== current.name) {
    body.name = name;
    body.commandHint = commandHintFor(name);
  }
  if (description && description !== current.description) {
    body.description = description;
  }
  if (category) body.category = category;
  if (input.permissions) body.permissions = [...new Set(['reply_in_chat', ...input.permissions])];

  const nameChanged = body.name !== undefined;
  const descriptionChanged = body.description !== undefined;
  if ((nameChanged || descriptionChanged) && current.agentConfig) {
    const nextName = (body.name as string | undefined) ?? current.name;
    const nextDescription = (body.description as string | undefined) ?? current.description;
    body.agentConfig = {
      ...current.agentConfig,
      instructions: `You are ${nextName}, a Thryftverse agent. ${nextDescription}`.slice(0, 8000),
    };
    // Guard the route's silent enable: sending `agentConfig` without `status`
    // makes PATCH force `status='available'`. Restating the current status keeps
    // a draft or a disabled agent exactly where the owner left it.
    if (current.status) body.status = current.status;
  }

  if (Object.keys(body).length === 0) return;

  await fetchJson(`/bots/${encodeURIComponent(botId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Enable/disable a bot the caller owns — PATCH /bots/:botId with the real
 * status enum. The server 403s this on system bots and other people's bots;
 * callers must only offer the write when the row carries canToggle, and
 * must let the rejection propagate so the optimistic cache reverts.
 */
export async function setAgentBotEnabled(botId: string, enabled: boolean): Promise<void> {
  await fetchJson(`/bots/${encodeURIComponent(botId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: enabled ? 'available' : 'disabled' }),
  });
}

export interface AgentVersion {
  id: string;
  versionNumber: number;
  publisherId: string;
  configChecksum: string;
  permissionsChecksum: string;
  publishNotes: string | null;
  createdAt: string;
}

export interface AgentValidation {
  valid: boolean;
  validationError: string | null;
  checks: Array<{ key: string; passed: boolean }>;
  runtimeReady: boolean;
  runtimeReadinessReason: string | null;
}

export async function validateAgentBot(input: {
  name: string; description: string; category: AgentBot['category']; permissions: string[];
  agentConfig: ApiAgentConfig;
}): Promise<AgentValidation> {
  return fetchJson('/bots/validate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, type: 'custom', isDraft: false }),
  });
}

export async function publishAgentBot(botId: string, publishNotes?: string): Promise<{ versionId: string; versionNumber: number }> {
  return fetchJson(`/bots/${encodeURIComponent(botId)}/publish`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishNotes }),
  });
}

export async function fetchAgentVersions(botId: string, signal?: AbortSignal): Promise<AgentVersion[]> {
  const result = await fetchJson<{ items: AgentVersion[] }>(`/bots/${encodeURIComponent(botId)}/versions`, undefined, { signal });
  return result.items ?? [];
}

export async function rollbackAgentBot(botId: string, versionId: string): Promise<void> {
  await fetchJson(`/bots/${encodeURIComponent(botId)}/versions/${encodeURIComponent(versionId)}/rollback`, { method: 'POST' });
}

export interface AgentPlaygroundResult { runId: string; response: string; usage: { inputTokens: number; outputTokens: number; totalTokens: number } | null; confidence: number | null }
export async function runAgentPlayground(botId: string, message: string, signal?: AbortSignal): Promise<AgentPlaygroundResult> {
  return fetchJson(`/bots/${encodeURIComponent(botId)}/playground`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message, conversationContext: [] }),
  }, { signal });
}

export interface AgentRunTrace {
  runId: string;
  steps: Array<{ id: string; stepNumber: number; stepType: string; status: string; inputSummary: string | null; outputSummary: string | null; durationMs: number | null; errorMessage: string | null }>;
  approvals: Array<{ id: string; toolName: string; status: string; decidedAt: string | null }>;
}
export async function fetchAgentRunTrace(runId: string, signal?: AbortSignal): Promise<AgentRunTrace> {
  return fetchJson(`/agent-runs/${encodeURIComponent(runId)}/trace`, undefined, { signal });
}
export async function cancelAgentRun(runId: string): Promise<void> {
  await fetchJson(`/agent-runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
}
