// ─────────────────────────────────────────────────────────────────────────────
// Action executor registry — maps a proposal's `tool_name` to the function
// that actually performs it inside executeActionProposal's lifecycle.
//
// The registry is deliberately in-process and explicit: a confirmed action
// can only execute when a real executor is registered for its tool. With no
// executor the route refuses (501) and nothing is recorded — an unexecutable
// approval never masquerades as a completed or failed run.
// ─────────────────────────────────────────────────────────────────────────────

import type { ActionExecutor } from './actionBroker.js';

const executors = new Map<string, ActionExecutor>();

/** Registers the executor for a tool name. Later registrations replace earlier ones. */
export function registerActionExecutor(
  toolName: string,
  executor: ActionExecutor,
): void {
  executors.set(toolName, executor);
}

/** Returns the executor registered for `toolName`, or null. */
export function resolveActionExecutor(toolName: string): ActionExecutor | null {
  return executors.get(toolName) ?? null;
}

/** Test hook — clears every registration. */
export function clearActionExecutors(): void {
  executors.clear();
}
