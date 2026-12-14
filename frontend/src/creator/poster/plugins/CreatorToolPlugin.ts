/**
 * CreatorToolPlugin — the tool-plugin contract for the creator editor.
 *
 * ── ADR: delta D1 (docs/research/uiux-parity-2026-10/121-editor-and-media-upload-evidence.md §A.2) ──
 *
 * Decision: introduce a typed plugin contract + registry instead of the
 * current per-screen tool wiring, where every tool is an inline `mk(...)`
 * closure inside `posterToolRailConfig.ts` / `lookToolRailConfig.ts`.
 * Snap's editor is a plugin host: `SnapEditorPluginBase` /
 * `SnapPlaybackAndEditorPluginBase` expose 10 render slots a tool can
 * fill, plus `snapDocMigrator`, `postSnapdocConversionProcessor`,
 * `ISnapEditorActionGuard`, and `ISnapEditorOrdered`. This file is the
 * Thryftverse analog, pruned to what this codebase actually has.
 *
 * Status: accepted. Scope of this change is the contract, the registry,
 * and one migrated tool (safe-zone). Everything else stays wired as-is;
 * tools migrate deliberately, not in a big-bang rewrite.
 *
 * Snap extension point → Thryftverse mapping:
 *
 * | snap_editor_api member                 | Thryftverse surface                          | Verdict |
 * |----------------------------------------|----------------------------------------------|---------|
 * | SnapEditorPluginBase /                 | CreatorToolPlugin + CreatorToolRegistry      | Adopted |
 * | SnapPlaybackAndEditorPluginBase        | (this file)                                  |         |
 * | verticalToolbarItem /                  | 'railItem' contribution → ContextToolRail    | Adopted |
 * | previewVerticalToolbarItem             | primary/overflow lanes                       |         |
 * | timelineToolbarItem                    | 'timelineToolbarItem' contribution →         | Contracted — TimelineToolbar keeps its hardcoded row until a clip tool migrates (D3 lane) |
 * |                                        | TimelineToolbar tools row                    |         |
 * | overlayItem                            | 'overlayItem' contribution → canvas overlays | Contracted — SafeZoneOverlay/SafeZone guides stay screen-rendered for now |
 * | entityPlugin                           | Closed CreatorLayer union + LayerRenderer    | Snap-only for now — opening the layer union is a separate refactor |
 * | infoItem                               | TimelineToolbar metaRow readouts             | Snap-only for now — reserved |
 * | timelineTStackItemPlugin /             | TimelineTrack / OverlayTrack rendering       | Snap-only — timeline rendering stays internal to the timeline module |
 * | timelineFloatingItemPlugin             |                                              |         |
 * | bottomFloatingToolbarItem              | bottomSurface union ('tools'/'timeline'/     | Snap-only — covered by bottomSurface state, not a plugin slot |
 * |                                        | 'effects') → PosterToolRailDock              |         |
 * | topFloatingActionBarItem               | PosterTopBar (undo/redo/overflow/save)       | Snap-only for now — top bar stays screen-owned |
 * | floatingEditingUIItem                  | LayerFloatingMenu / InlineTextEditor         | Snap-only for now — reserved |
 * | ISnapEditorActionGuard                 | actionGuard → evaluateGuards() for           | Contracted — 'send' (MusicSendGuardPlugin analog) and 'export' (complements exportability) are typed and tested; no plugin registers a guard yet and no composer calls evaluateGuards yet. There is no 'exit' guard: composer back handling (usePosterTopBarActions / useLookBackGuard) plus useAutosave already close the unsaved-work window, so the RecoveryExitGuard analog that once lived here was removed as duplicate machinery (2026-12-14). |
 * | (MusicSendGuardPlugin)                 | 'send' / 'export'                            |         |
 * | ISnapEditorOrdered                     | `order` on plugin + contribution             | Adopted — deterministic ordering, not array position |
 * | snapDocMigrator                        | migrateDocument hook                         | Contracted — ProjectMigrations stays the single writer; plugins may chain per-tool migrations through the registry |
 * | postSnapdocConversionProcessor         | viewerAdapters / renderedViewDocument        | Snap-only — export projection stays centralized |
 * | SnapEditorStateUpdateAction /          | CreatorGuardedAction union only; UI dispatch | Partial — closures stay; only the guard pipeline is typed |
 * | UiControlAction / PlaybackActionType   | stays ToolDefinition.onPress closures        |         |
 *
 * Consequences:
 *  - A new tool gets rail, timeline, overlay, guard, ordering and
 *    lifecycle surfaces by registering one object — this is why Snap's
 *    editor carries ~35 tools coherently.
 *  - The composer consumes the registry through `resolveSlotItems`; the
 *    ToolGroup/ToolDefinition model is unchanged, so ContextToolRail and
 *    the overflow surface need no edits.
 */

import type { ReactNode } from 'react';
import type { ToolContext, ToolDefinition } from '../../core/toolRegistry';
import type { CreatorLayer, CreatorDocument } from '../../core/projectStore/composition';

// ── Slots ───────────────────────────────────────────────────────────
// The render surfaces a tool may fill. Mirrors Snap's slot members,
// pruned to surfaces this codebase has (see the ADR table above).

export type CreatorToolSlot =
  /** Rail item inside ContextToolRail (Snap: verticalToolbarItem). */
  | 'railItem'
  /** Tool button inside the clip timeline toolbar (Snap: timelineToolbarItem). */
  | 'timelineToolbarItem'
  /** Canvas overlay contribution (Snap: overlayItem). */
  | 'overlayItem';

/** ContextToolRail lanes — primary is always visible (cap 4), overflow under "More". */
export type CreatorToolRailLane = 'primary' | 'overflow';

/**
 * Environment a contribution's `build` is evaluated against. Resolved
 * once per rail-context resolution — cheap, snapshot-consistent with
 * the ToolGroup memo it feeds.
 */
export interface CreatorToolEnv {
  /** The active rail context being resolved. */
  context: ToolContext;
  /** The selected layer for *-selected contexts, when available. */
  selectedLayer?: CreatorLayer | null;
}

// ── Guarded actions ─────────────────────────────────────────────────
// ISnapEditorActionGuard analog. Actions a plugin may veto while its
// own state is unresolved (e.g. a music tool mid-pick vetoes 'send').

export type CreatorGuardedAction =
  /** Publishing / send sheet commit. Snap: MusicSendGuardPlugin vetoes send. */
  | 'send'
  /** Draft or authored export. Complements the exportability gate. */
  | 'export';
  // No 'exit' member: leaving the composer is guarded by the composers'
  // own back handling (dirty → Save Draft / Discard / Keep Editing sheet)
  // plus autosave and the unmount flush — a plugin-level exit veto would
  // duplicate shipped policy (see the ADR table above).

/** The verdict a plugin's actionGuard returns for a guarded action. */
export type CreatorGuardVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

/** Shared allow verdict — cheap constant for guard implementations. */
export const GUARD_ALLOWED: CreatorGuardVerdict = { allowed: true };

/** Builds a typed veto verdict. The reason is user- or log-facing. */
export function guardVeto(reason: string): CreatorGuardVerdict {
  return { allowed: false, reason };
}

// ── Ordering ────────────────────────────────────────────────────────
// ISnapEditorOrdered analog. Lower sorts first; ties break by plugin id
// so ordering is total and deterministic regardless of register order.

export const DEFAULT_PLUGIN_ORDER = 1000;

// ── Timeline toolbar item ───────────────────────────────────────────
// The contract-level shape of a clip toolbar button. TimelineToolbar
// does not consume this yet — the type exists so a clip tool can
// declare its contribution now and migrate without a contract change.

export interface CreatorTimelineToolItem {
  /** Stable id (React key + analytics). */
  id: string;
  /** Short label under the icon. */
  label: string;
  /** AppIcon glyph name. */
  icon?: string;
  onPress: () => void;
  /** Danger styling + heavy haptic (matches TimelineToolbar's danger row). */
  danger?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}

// ── Contributions ───────────────────────────────────────────────────
// A plugin declares what it puts into each slot. A contribution is
// inert data + a `build` evaluated against the composer host — the same
// closure-capture pattern the existing mk(...) helpers use, so
// migrating a tool is mechanical.

interface CreatorContributionBase {
  /**
   * The rail contexts this contribution may render in. Explicit, not
   * 'all' — availability is a product decision per context, matching
   * today's per-context ToolGroup authoring.
   */
  contexts: readonly ToolContext[];
  /** Ordering within the slot (ISnapEditorOrdered). Default: plugin order. */
  order?: number;
}

/** ContextToolRail contribution — produces a standard ToolDefinition. */
export interface CreatorRailItemContribution<THost> extends CreatorContributionBase {
  slot: 'railItem';
  /** Which lane the item lands in. */
  lane: CreatorToolRailLane;
  /** Build the item for this resolution pass; return null to withhold it. */
  build: (host: THost, env: CreatorToolEnv) => ToolDefinition | null;
}

/** TimelineToolbar contribution — produces a clip tool item. */
export interface CreatorTimelineItemContribution<THost> extends CreatorContributionBase {
  slot: 'timelineToolbarItem';
  build: (host: THost, env: CreatorToolEnv) => CreatorTimelineToolItem | null;
}

/** Canvas overlay contribution — produces renderable overlay content. */
export interface CreatorOverlayItemContribution<THost> extends CreatorContributionBase {
  slot: 'overlayItem';
  build: (host: THost, env: CreatorToolEnv) => ReactNode;
}

export type CreatorToolContribution<THost> =
  | CreatorRailItemContribution<THost>
  | CreatorTimelineItemContribution<THost>
  | CreatorOverlayItemContribution<THost>;

// ── The plugin ──────────────────────────────────────────────────────

/**
 * A creator editor tool, self-describing.
 *
 * THost is the composer's handler bag (e.g. BuildPosterToolRailInput) —
 * the same surface today's mk(...) closures capture. Keeping it a type
 * parameter means the contract is composer-agnostic while each plugin
 * stays fully typed against the host that registers it.
 */
export interface CreatorToolPlugin<THost = unknown> {
  /** Stable unique id. Registration of a duplicate id throws. */
  readonly id: string;
  /** ISnapEditorOrdered — lower sorts first across plugins. Default 1000. */
  readonly order?: number;
  /** Slot contributions (rail, timeline toolbar, overlay). */
  readonly contributions?: readonly CreatorToolContribution<THost>[];
  /**
   * ISnapEditorActionGuard — veto a guarded action while this tool's
   * state is unresolved. Evaluated in registry order; first veto wins.
   *
   * Status: contracted and unit-tested, but no production plugin
   * registers a guard yet — the first expected user is a media-pick
   * tool that must block 'send' mid-pick. Do not wire a call site
   * speculatively; the registry method and this field are the whole
   * surface until a real guard lands.
   */
  readonly actionGuard?: (action: CreatorGuardedAction, host: THost) => CreatorGuardVerdict;
  /** Tool session began (e.g. an editing mode opened). */
  readonly onActivate?: (host: THost) => void;
  /** Tool session ended. */
  readonly onDeactivate?: (host: THost) => void;
  /**
   * snapDocMigrator analog — migrate this tool's slice of the document
   * from an older schema version. Reserved: ProjectMigrations remains
   * the single writer until a tool owns document state worth migrating.
   */
  readonly migrateDocument?: (doc: CreatorDocument, fromVersion: number) => CreatorDocument;
}
