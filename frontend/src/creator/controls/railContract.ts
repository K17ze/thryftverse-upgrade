/**
 * railContract — the single declared grammar for the creator tool rail.
 *
 * The rail used to decide its cells inside the component: primary was
 * `getPrimaryTools(...).slice(0, n)`, pinned tools were re-sliced, and the
 * remaining tools were split into two render arrays by array position.
 * That made "primary" a position rather than a property, and let more than
 * one place invent what "selected" means.
 *
 * This module is the one owner of that decision. It resolves the active
 * ToolGroup into a RailContract that declares:
 *   - one mode (the context-sensitive tool rail),
 *   - one group id,
 *   - one lane per cell (taken from the tool's authored `weight`),
 *   - one selected state per cell (taken from the tool's authored `active`).
 *
 * Every cell the rail renders is a RailCell built here; the component only
 * maps cells to one button renderer. No render-time slicing, no render-time
 * state reconstruction.
 *
 * Reference evidence (naming only, not behaviour/geometry):
 *   - Snapchat `ActionBarMode` — ev_05a2492e36441061f32fcb4fa87b933e03bd841161cda5da17c23776eb1a35ef
 *   - Snapchat `VerticalToolbarItem` / `VerticalToolbarItemType` — ev_9140c1c9d13e84a06675ecfd7482a6e155a23c5cfd1c35d54ed2bc02f1f93ef7
 *   - Instagram `CameraToolMenuItem` — ev_488bf534de13007dfee97a19f1d19b85f905a4db60c0f10385d57ea2f895dd97
 * Class names establish a declared item/mode vocabulary; they do not prove
 * motion, timing or layout. See the wave-9 report for the full evidence table.
 */
import {
  getOverflowTools,
  getPrimaryTools,
  getToolsForContext,
  type ToolContext,
  type ToolDefinition,
  type ToolGroup,
} from '../core/toolRegistry';
import { isToolPressVetoed, isToolSelected } from '../core/toolLifecycle';

/** The rail has exactly one mode — the context-sensitive tool rail. */
export type RailMode = 'context-tools';
export const RAIL_MODE: RailMode = 'context-tools';

/** A cell's lane, read from the tool's authored weight (never a position). */
export type RailLane = 'primary' | 'secondary';

/** One declared item in the rail. Every visible cell is one of these. */
export interface RailCell {
  id: string;
  tool: ToolDefinition;
  lane: RailLane;
  /** Declared mode carried on the cell — one grammar at every call site. */
  mode: RailMode;
  /** Declared group (context) the cell belongs to. */
  groupId: ToolContext;
  /** Backed by the pinned-tools store; drives the pin marker. */
  pinned: boolean;
  /** The single derived selected state: shape + accent + a11y all read this. */
  selected: boolean;
  /** True while the tool's session is manipulating — the rail must veto a
   *  second press (Snap mid-dragging no-op semantics). Derived from the
   *  explicit lifecycle state when the tool supplies one. */
  pressVetoed: boolean;
}

/** The complete, single source of truth for one rail render. */
export interface RailContract {
  mode: RailMode;
  groupId: ToolContext;
  /** Declared visible capacity (no more than four actions before More). */
  capacity: number;
  /** Canonical ordered cells, pinned first, then authored order. */
  cells: RailCell[];
  /**
   * Declared lane views of the same cells — partitions, not new state.
   * The rail renders primary cells, one separator, then secondary cells.
   */
  primaryCells: RailCell[];
  secondaryCells: RailCell[];
  /** Tools revealed by More, in the order the overflow sheet consumes. */
  overflow: ToolDefinition[];
  /** Discoverability count for the More marker. */
  overflowCount: number;
  /** First overflow label that More will actually reveal (already translated at source). */
  firstOverflowLabel?: string;
}

export interface BuildRailContractInput {
  context: ToolContext;
  groups: ToolGroup[];
  /** Pinned tool ids from the personalization store. */
  pinnedToolIds: ReadonlySet<string>;
  /** Caller cap; the rail clamps it to the shared ceiling before calling us. */
  primaryLimit: number;
  /**
   * Resolves the one selected state for a tool. Defaults to the tool's
   * authored `active` flag — composition-context derivation is owned by
   * `deriveToolActiveState` upstream and surfaced here as `active`.
   */
  resolveSelected?: (tool: ToolDefinition) => boolean;
}

/**
 * Build the rail's declared contract for one context. Pure: no hooks, no
 * theme, no rendering. Capability gating and dedup stay in the registry
 * selectors so the rail and the More sheet resolve the same tool set.
 */
export function buildRailContract({
  context,
  groups,
  pinnedToolIds,
  primaryLimit,
  resolveSelected = (tool) => tool.active === true,
}: BuildRailContractInput): RailContract {
  const capacity = Math.max(0, Math.floor(primaryLimit));
  const authoredPrimary = getPrimaryTools(context, groups).slice(0, capacity);
  const sheetOverflow = getOverflowTools(context, groups);

  // Pinned tools lead the rail. A pinned id resolves against the visible
  // authored primary first, then overflow, so a tool is never duplicated.
  const promoted: ToolDefinition[] = [];
  const promotedIds = new Set<string>();
  for (const id of pinnedToolIds) {
    if (promotedIds.has(id)) continue;
    const tool = authoredPrimary.find((t) => t.id === id)
      ?? sheetOverflow.find((t) => t.id === id);
    if (!tool) continue;
    promoted.push(tool);
    promotedIds.add(id);
  }

  const ordered: ToolDefinition[] = [];
  const seen = new Set<string>();
  for (const tool of [...promoted, ...authoredPrimary]) {
    if (seen.has(tool.id)) continue;
    seen.add(tool.id);
    ordered.push(tool);
  }
  const visible = ordered.slice(0, capacity);

  const visibleIds = new Set(visible.map((tool) => tool.id));

  // More mirrors the sheet's overflow set verbatim so the marker matches what
  // the sheet opens. A caller cap tighter than the registry ceiling can hide
  // an authored tool the sheet's own 4-cap does not spill; append it here so
  // no tool is ever lost between the rail and More. Dedupe by id.
  const sheetIds = new Set(sheetOverflow.map((tool) => tool.id));
  const hiddenByCap = getToolsForContext(context, groups).filter(
    (tool) => !visibleIds.has(tool.id) && !sheetIds.has(tool.id),
  );
  // A promoted tool is already one tap away; do not list it again in More.
  // Filtering here keeps the rail and overflow sheet mutually exclusive even
  // when personalization promotes an authored overflow action.
  const overflow = [
    ...sheetOverflow.filter((tool) => !visibleIds.has(tool.id)),
    ...hiddenByCap,
  ];

  const cells: RailCell[] = visible.map((tool) => ({
    id: tool.id,
    tool,
    lane: tool.weight === 'primary' ? 'primary' : 'secondary',
    mode: RAIL_MODE,
    groupId: context,
    pinned: promotedIds.has(tool.id),
    // Selection reads the explicit lifecycle state when the tool supplies
    // one (D2); otherwise it falls back to the authored `active` boolean.
    selected: tool.sessionState !== undefined
      ? isToolSelected(tool.sessionState)
      : resolveSelected(tool),
    pressVetoed: tool.sessionState !== undefined && isToolPressVetoed(tool.sessionState),
  }));

  // Name a tool More will actually reveal: skip an overflow tool already
  // promoted onto the rail so the hint never promises a duplicate.
  const revealed = overflow.find((tool) => !visibleIds.has(tool.id))
    ?? overflow[0];

  return {
    mode: RAIL_MODE,
    groupId: context,
    capacity,
    cells,
    primaryCells: cells.filter((cell) => cell.lane === 'primary'),
    secondaryCells: cells.filter((cell) => cell.lane === 'secondary'),
    overflow,
    overflowCount: overflow.length,
    firstOverflowLabel: revealed?.label,
  };
}
