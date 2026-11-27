/**
 * progressSignal — a tiny external store for in-flight composer export/save
 * work that must surface in chrome living in a different subtree.
 *
 * Why a signal and not props: the poster draft-export chip sits inside
 * PosterCanvasStage, three components below the screen that owns
 * `usePosterDraftExport` — the intermediate surfaces are shared chrome that
 * cannot grow a prop without touching files outside this change. The Look
 * overflow row has the same shape: `useLookVideoSave` lives in the composer
 * controller while the row renders inside LookOverflowMenu's group list.
 * A module-level signal keeps the plumbing inside the two files that
 * actually own the work and the surface that displays it.
 *
 * One composer screen mounts at a time, so a single snapshot per signal is
 * truthful — there is never a second poster draft export or look save
 * competing for the chip/row.
 *
 * Publish contract:
 *   - `active: true` the moment work starts (before the first progress
 *     event), `progress: null` until the producer reports a real 0..1.
 *   - `active: false` in the same place the owning hook clears its
 *     in-flight flag, so the chip/row can never outlive the work.
 *
 * Future unified pass (task 1c): publish/upload progress already has its
 * own determinate surface — `useCreatorPublishWorkflow` drives
 * `progressWidth` (a Reanimated shared value fed by `uploadManager.progress`
 * in `usePublishUploadMonitor`, rendered as the progress bar +
 * `publish.uploadingPct` label in `CreatorPublishStates.tsx`). It does NOT
 * flow through this signal because it is a sheet-owned animation, not a
 * floating affordance; if the grammar is ever unified, UploadManager's
 * `progress` events are the seam to subscribe at, not this module.
 */

import { useSyncExternalStore } from 'react';

export interface ProgressSignalSnapshot {
  /** True while the tracked operation is in flight. */
  active: boolean;
  /**
   * Determinate 0..1 progress when the producer reports it; `null` while
   * the phase is indeterminate (prepare stages, engines that only report
   * milestones). Consumers must treat null as "show activity, no percent".
   */
  progress: number | null;
}

export interface ProgressSignal {
  /** Current snapshot — stable reference between publishes (required by
   *  useSyncExternalStore). */
  getSnapshot: () => ProgressSignalSnapshot;
  /** Subscribe to publishes; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Replace the snapshot and notify subscribers. */
  publish: (next: ProgressSignalSnapshot) => void;
}

const IDLE: ProgressSignalSnapshot = { active: false, progress: null };

export function createProgressSignal(): ProgressSignal {
  let snapshot: ProgressSignalSnapshot = IDLE;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    publish: (next) => {
      // Skip no-op publishes: producers re-publish on every state tick and
      // a consumer's useSyncExternalStore compares snapshot identity, so a
      // fresh object carrying identical values would still force a render.
      if (
        next.active === snapshot.active &&
        next.progress === snapshot.progress
      ) {
        return;
      }
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

/**
 * Subscribe a component to a signal's snapshot. Re-renders only when
 * `publish` replaces the snapshot — progress ticks are event-rate
 * (pipeline milestones), not frame-rate, so this stays cheap.
 */
export function useProgressSignal(signal: ProgressSignal): ProgressSignalSnapshot {
  return useSyncExternalStore(signal.subscribe, signal.getSnapshot, signal.getSnapshot);
}

// ── Domain singletons ────────────────────────────────────────────────
// Declared here (not beside each consumer) so producer and consumer import
// the same instance. See the module doc for why props cannot carry this.

/** Poster composer → canvas export chip. Published by usePosterDraftExport,
 *  read by PosterCanvasStage. */
export const posterDraftExportSignal = createProgressSignal();

/** Look composer → overflow save row. Published by useLookVideoSave,
 *  read by LookOverflowMenu. */
export const lookVideoSaveSignal = createProgressSignal();
