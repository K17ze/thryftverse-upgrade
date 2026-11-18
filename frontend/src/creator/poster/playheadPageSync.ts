/** Keeps the playhead/page sync pending while inline text editing owns the canvas. */
export function resolvePlayheadPageSync(
  currentTimeMs: number,
  lastSyncedTimeMs: number,
  editingTextLayerId: string | null,
): { shouldSync: boolean; nextSyncedTimeMs: number } {
  if (editingTextLayerId || currentTimeMs === lastSyncedTimeMs) {
    return { shouldSync: false, nextSyncedTimeMs: lastSyncedTimeMs };
  }
  return { shouldSync: true, nextSyncedTimeMs: currentTimeMs };
}
