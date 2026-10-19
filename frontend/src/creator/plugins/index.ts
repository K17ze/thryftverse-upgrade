// Creator tool plugin contract + registry (D1 — snap_editor_api parity).
// See CreatorToolPlugin.ts header for the ADR mapping Snap's extension
// points to Thryftverse surfaces.

export type {
  CreatorToolPlugin,
  CreatorToolContribution,
  CreatorRailItemContribution,
  CreatorTimelineItemContribution,
  CreatorOverlayItemContribution,
  CreatorToolSlot,
  CreatorToolRailLane,
  CreatorToolEnv,
  CreatorGuardedAction,
  CreatorGuardVerdict,
  CreatorTimelineToolItem,
} from './CreatorToolPlugin';
export { GUARD_ALLOWED, guardVeto, DEFAULT_PLUGIN_ORDER } from './CreatorToolPlugin';
export { CreatorToolRegistry } from './CreatorToolRegistry';
