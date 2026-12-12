import type { CreatorDocument } from '../core/projectStore/composition';
import { projectTimeline } from '../core/playback';
import type { ProjectedClip } from '../core/playback';

export type CreatorPreviewFrame = {
  currentTimeMs: number;
  activeClip: ProjectedClip | null;
};

/** Resolve a deterministic still frame for the previewed page using the
 * canonical timeline and the saved editor playhead when it belongs to it. */
export function resolveCreatorPreviewFrame(
  document: CreatorDocument,
  pageIndex: number,
): CreatorPreviewFrame {
  const page = document.pages[pageIndex];
  if (!page) return { currentTimeMs: 0, activeClip: null };

  const timeline = projectTimeline(document);
  const activeClip = timeline.clips.find((clip) => clip.pageId === page.id) ?? null;
  if (activeClip) {
    const clipEndMs = activeClip.timelineStartMs + activeClip.durationMs;
    const savedTimeMs = document.metadata.playheadMs;
    const currentTimeMs = savedTimeMs != null
      && savedTimeMs >= activeClip.timelineStartMs
      && savedTimeMs < clipEndMs
      ? savedTimeMs
      : activeClip.timelineStartMs;
    return { currentTimeMs, activeClip };
  }

  // Static pages can still carry explicitly timed overlays. Their canonical
  // projected range is the only reliable page-local clock in that case.
  const firstOverlay = timeline.overlays.find((overlay) => overlay.pageId === page.id);
  return { currentTimeMs: firstOverlay?.timeRange.startMs ?? 0, activeClip: null };
}
