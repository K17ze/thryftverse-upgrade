/**
 * assetPickerLimits — the ceiling a picked asset must satisfy before it enters a
 * composition, declared once for every asset picker.
 *
 * Both media pickers (`creator/tools/MediaBrowser`, `creator/surfaces/pickers`)
 * enforce the same admission rule over the same device library, and each used to
 * declare its own copy of it. Two copies of a product limit drift: change one
 * and the other keeps accepting or rejecting what the first no longer does, and
 * the user finds out by having a selection refused. Following the precedent set
 * in `assetPickerModes.ts` — a rule two features need lives below both of them
 * — it is declared here, and each picker's own type module re-exports it so
 * every existing import path is unchanged.
 *
 * This is the *selection* limit. It is deliberately the same number as the
 * downstream ceilings it exists to protect: the page schema's
 * `durationMs.max(60000)` (`creator/core/projectStore/composition/pages.ts`),
 * the export gate (`creator/export/exportability.ts`,
 * `MAX_EXPORT_CLIP_DURATION_MS`) and the timeline gate
 * (`creator/poster/timeline/TimelineDurationGate.ts`,
 * `TIMELINE_CLIP_MAX_DURATION_MS`). Those are separate rules with their own
 * reasons and are not aliases of this one — refusing a clip at selection is what
 * stops a user building a composition that could never be exported, so if any of
 * them moves, this one has to be considered in the same pass.
 */

export const MAX_VIDEO_DURATION_MS = 60_000;
