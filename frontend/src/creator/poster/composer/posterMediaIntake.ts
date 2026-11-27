/**
 * posterMediaIntake — a one-shot "open the media picker" channel for the
 * Poster composer.
 *
 * Why a channel and not props: the canvas empty state's Add CTA lives in
 * PosterCanvasStage, while `setPickerMode` is owned by
 * usePosterLayerEditFlow and the picker sheet is mounted by
 * PosterEditorSurface — shared chrome this change cannot extend with a new
 * prop. The canvas CTA publishes a request here; the edit-flow hook (the
 * picker state's actual owner) subscribes and opens 'media' mode — the
 * exact entry point PosterTimelineEmptyDock already uses.
 *
 * Event semantics, not state: a request is consumed by firing listeners
 * synchronously. There is exactly one subscriber (the mounted composer's
 * edit flow), and "open the picker" is idempotent — a duplicate request
 * while the sheet is already open is a no-op.
 */

const listeners = new Set<() => void>();

/** Ask the mounted Poster composer to open its media asset picker. */
export function requestPosterMediaIntake(): void {
  for (const listener of listeners) listener();
}

/** Subscribe to intake requests; returns the unsubscribe function. */
export function subscribePosterMediaIntake(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
