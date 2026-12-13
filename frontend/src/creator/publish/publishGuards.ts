// ── Publish send-veto seam ──────────────────────────────────────────
// Snap's `ISnapEditorActionGuard` analog (research §B.3 —
// `MusicSendGuardPlugin`): a mid-edit tool can **veto send** while its
// state is unresolved. Tools register a veto check here; the publish
// workflow checks these guards before starting a publication attempt.

export type PublishVetoReason =
  /** A registered tool reported unresolved state (recording, render,
   *  mid-edit tool — Snap's guard contract). */
  | 'tool_busy'
  /** A producer's document state is outside the sendable contract —
   *  e.g. a timeline clip beyond the persisted duration window. The
   *  guard carries the concrete reason in `message`. */
  | 'invalid_duration';

export interface PublishVeto {
  /** Who vetoed — a tool id, or 'upload-manager' for the built-in guard. */
  sourceId: string;
  reason: PublishVetoReason;
  /** Optional machine-readable detail (job id, tool state). Never shown
   *  to the user directly — the sheet maps `reason` to i18n copy. */
  detail?: string;
  /** User-facing copy authored by the vetoing tool — shown verbatim when
   *  present (the tool knows the concrete bound or state it blocked on).
   *  When absent, the sheet falls back to its i18n copy for `reason`. */
  message?: string;
}

/** Returns a veto while the tool's state is unresolved, else null. */
export type PublishVetoCheck = () => PublishVeto | null | undefined;

const registry = new Map<string, PublishVetoCheck>();

/**
 * Register a send-veto check for a mid-edit tool. Returns the
 * unregister function — call it when the tool unmounts or resolves.
 * Re-registering the same sourceId replaces the previous check.
 */
export function registerPublishVeto(
  sourceId: string,
  check: PublishVetoCheck,
): () => void {
  registry.set(sourceId, check);
  return () => {
    registry.delete(sourceId);
  };
}

/** Evaluate every registered veto check. An empty array means send may proceed. */
export function evaluatePublishVetos(): PublishVeto[] {
  const vetos: PublishVeto[] = [];
  for (const check of registry.values()) {
    try {
      const veto = check();
      if (veto) vetos.push(veto);
    } catch {
      // A throwing check is a broken guard, not a veto — never let it
      // block send on its own.
    }
  }
  return vetos;
}

/** Test hook — clears all registered vetoes. */
export function clearPublishVetos(): void {
  registry.clear();
}
