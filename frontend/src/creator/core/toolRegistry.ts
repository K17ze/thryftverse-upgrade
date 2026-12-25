/**
 * Tool Registry — Context-sensitive tool definitions for the creator department.
 *
 * The creator department (Poster/Look composers) previously used static tool
 * docks that showed the same tools regardless of context. This registry
 * provides a context-sensitive system that adapts the visible tool set based
 * on:
 *
 *   1. What's selected (no selection = default tools, media selected = media
 *      tools, text selected = text tools, etc.)
 *   2. The editor mode (Poster photo vs Poster video vs Look)
 *
 * Each {@link ToolContext} maps to a {@link ToolGroup} containing up to 4
 * primary actions (always visible on the rail) and an overflow list (revealed
 * under the "More" button). The {@link ContextToolRail} surface consumes
 * these groups to render the appropriate tool set.
 *   - AGENTS.md §4: composition and hierarchy over decoration
 *   - AGENTS.md §11: every visible control must perform a truthful action
 */

import type React from 'react';
import type { Ionicons } from '@expo/vector-icons';
import type { CreatorGlyphName } from '../controls/CreatorGlyph';
import { isCapabilitySupported } from '../capabilities/registry';
import type { ToolSessionState } from './toolLifecycle';
import { isToolSelected } from './toolLifecycle';

// ── Context identifiers ─────────────────────────────────────────────
// A ToolContext encodes both the editor mode and the current selection
// state. The rail resolves the active context to a ToolGroup and renders
// its primary + overflow tools.

export type ToolContext =
  | 'poster-photo-default'
  | 'poster-video-default'
  | 'poster-media-selected'
  | 'poster-text-selected'
  | 'poster-sticker-selected'
  | 'poster-product-selected'
  | 'poster-quiz-selected'
  | 'poster-question-selected'
  | 'poster-countdown-selected'
  | 'poster-emojiSlider-selected'
  | 'poster-draw-selected'
  | 'poster-gif-selected'
  | 'poster-music-selected'
  | 'poster-link-selected'
  | 'poster-location-selected'
  | 'poster-hashtag-selected'
  | 'poster-vote-selected'
  | 'poster-mention-selected'
  | 'poster-decorative-selected'
  | 'poster-look-selected'
  | 'poster-multi-select'
  | 'look-default'
  | 'look-media-selected'
  | 'look-text-selected'
  | 'look-product-selected'
  | 'look-multi-select'
  | 'look-sticker-selected';

// ── Tool definition ─────────────────────────────────────────────────
// A single tool action rendered as an icon + label inside the rail.

export interface ToolDefinition {
  /** Stable unique id used for React keys and analytics. */
  id: string;
  /** Human-readable label shown beneath the icon. */
  label: string;
  /** Ionicons glyph name (for universally understood actions). */
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /**
   * Optional creator-specific glyph (custom SVG from CreatorGlyph).
   * When provided, the rail renders this glyph instead of the Ionicons icon.
   * Use for ambiguous creative tools (trim, split, cutout, keyframe, etc.).
   */
  glyph?: CreatorGlyphName;
  /** Press handler — must perform a truthful action (AGENTS.md §11). */
  onPress: () => void;
  /** VoiceOver / TalkBack label. */
  accessibilityLabel: string;
  /** Optional accessibility hint describing the outcome. */
  accessibilityHint?: string;
  /** Haptic intensity fired on press. Defaults to 'light' at the rail level. */
  hapticFeedback?: 'light' | 'medium' | 'heavy';
  /** Optional badge — a small count or short string on the icon corner. */
  badge?: number | string;
  /** When true, the tool renders at 40% opacity and ignores presses. */
  disabled?: boolean;
  /**
   * True while the tool's own async work is in flight (pixel analysis,
   * segmentation, transcription, an export).
   *
   * This exists because `onPress` is `() => void` — the contract cannot
   * await, so a tool that kicks off real work has no way to tell the rail
   * it is busy. Without this flag the rail renders the tool as idle, the
   * press is swallowed by the handler's own re-entrancy guard, and the user
   * gets no feedback at all: a control that looks tappable and does nothing
   * (AGENTS.md §13 — "a button that does nothing while async work runs is
   * broken"). The rail renders it with the button's loading treatment and
   * declines the press.
   *
   * Distinct from `disabled`: `disabled` is a permanent "not available here"
   * state; `busy` is temporary "working on it". A busy tool is not
   * unavailable, it is occupied.
   */
  busy?: boolean;
  /**
   * NEW: whether the tool is currently active/selected in the composition.
   * Drives the selected-state visual treatment via `selectedStyle`.
   */
  active?: boolean;
  /**
   * The tool session's explicit lifecycle state (D2 — "every tool is a
   * state machine"). When supplied, this is the single source of truth for
   * the tool's position: `idle` / `armed` / `manipulating`. It supersedes
   * the `active` boolean for selection rendering and adds the press veto
   * while manipulating (a second tap must not re-arm or open a competing
   * surface mid-edit). Tools that have not migrated yet omit it and keep
   * the legacy `active`-only behavior — migration is deliberate, per tool.
   */
  sessionState?: ToolSessionState;
  /**
   * NEW: how to visually represent the active/selected state.
   * - 'fill': filled backplate with accent (default)
   * - 'accent': accent-colored glyph, no backplate
   * - 'indicator': small dot indicator below the glyph
   */
  selectedStyle?: 'fill' | 'accent' | 'indicator';
  /**
   * Optional capability-registry ID that gates this tool's visibility.
   * When provided, the tool is only rendered if
   * `isCapabilitySupported(capabilityId)` returns true. This enforces
   * AGENTS.md §6.4 / acceptance gate 6: "Tools are generated from
   * capability truth, not screen-local assumptions."
   *
   * Tools without a `capabilityId` are always visible (e.g. navigation,
   * layers, preview, settings — these are editor infrastructure, not
   * media capabilities).
   */
  capabilityId?: string;
  /**
   * Visual weight within the rail. 'primary' tools are the dominant
   * actions for the current context; 'secondary' tools recede. Tools
   * without an explicit weight default to 'secondary'. The rail may use
   * this to insert a separator between primary and secondary tools.
   */
  weight?: 'primary' | 'secondary';
}

// ── Tool group ──────────────────────────────────────────────────────
// A context maps to one group. Primary tools are always visible on the
// rail (max 4); overflow tools are revealed under the "More" button.

/**
 * The rail's primary-tool capacity — the number of context tools the
 * horizontal rail can carry before the rest must live under "More".
 * Shared by both composers: `ContextToolRail` defaults `primaryLimit`
 * to it and the selectors below spill anything past it into overflow,
 * so a group that authors a fifth primary never silently loses the tool.
 */
export const RAIL_MAX_PRIMARY = 4;

export type ToolGroup = {
  /** The context this group serves. */
  context: ToolContext;
  /** Primary actions — always visible. Capped at 4 by the rail. */
  primary: ToolDefinition[];
  /** Overflow actions — revealed under "More". */
  overflow: ToolDefinition[];
};

// ── Capability gating ───────────────────────────────────────────────
//
// Acceptance gate 6: "Tools are generated from capability truth, not
// screen-local assumptions." Tools that declare a `capabilityId` are
// filtered by the capability registry — if the capability is not
// supported (editor, viewer, backend, platform), the tool is silently
// dropped from the rail. Tools without a `capabilityId` are editor
// infrastructure (layers, preview, settings, navigation) and are always
// visible.

/**
 * Returns true if a tool should be visible based on its capability gate.
 * Tools without a `capabilityId` always pass.
 */
export function isToolCapabilityVisible(tool: ToolDefinition): boolean {
  if (!tool.capabilityId) return true;
  return isCapabilitySupported(tool.capabilityId);
}

/**
 * Filters an array of tool definitions, dropping any whose capability
 * gate is not satisfied.
 */
export function filterToolsByCapability(tools: ToolDefinition[]): ToolDefinition[] {
  return tools.filter(isToolCapabilityVisible);
}

// ── Selectors ───────────────────────────────────────────────────────
// Pure helpers that resolve a context to its tool set. The rail calls
// these to split primary vs overflow rendering. All selectors apply
// capability gating before returning — tools whose `capabilityId` is
// not supported are dropped.

/**
 * Returns the full tool list (primary + overflow) for a context,
 * filtered by capability. Returns an empty array when no group is
 * registered for the context.
 */
export function getToolsForContext(
  context: ToolContext,
  groups: ToolGroup[],
): ToolDefinition[] {
  const group = groups.find((g) => g.context === context);
  if (!group) return [];
  // A tool may be authored in both lanes (e.g. `layers` sitting in primary
  // and again inside shared overflow). The rail-visible copy wins; the
  // duplicate id is dropped so consumers never render the same tool twice.
  const seen = new Set<string>();
  return filterToolsByCapability([...group.primary, ...group.overflow])
    .filter((tool) => {
      if (seen.has(tool.id)) return false;
      seen.add(tool.id);
      return true;
    });
}

/**
 * Returns the primary tools for a context, filtered by capability and
 * capped at 4. The rail renders these as always-visible icon+label
 * buttons.
 */
export function getPrimaryTools(
  context: ToolContext,
  groups: ToolGroup[],
): ToolDefinition[] {
  const group = groups.find((g) => g.context === context);
  if (!group) return [];
  return filterToolsByCapability(group.primary).slice(0, RAIL_MAX_PRIMARY);
}

/**
 * Returns the overflow tools for a context, filtered by capability.
 * The rail reveals these under the "More" button.
 *
 * Two invariants are enforced here so no authored tool is ever lost or
 * doubled:
 *
 *   1. Spill — primary tools past {@link RAIL_MAX_PRIMARY} are appended
 *      ahead of the authored overflow list. A group that authors five
 *      primaries (e.g. poster-photo-default's `product`) keeps the tool
 *      reachable instead of having `slice(0, 4)` silently drop it.
 *   2. Dedup — an overflow entry whose id is already rail-visible (or
 *      already spilled) is dropped. Authored duplication like `layers`
 *      living in both `primary` and `sharedOverflow` resolves to the
 *      rail copy only.
 */
export function getOverflowTools(
  context: ToolContext,
  groups: ToolGroup[],
): ToolDefinition[] {
  const group = groups.find((g) => g.context === context);
  if (!group) return [];
  const visiblePrimary = filterToolsByCapability(group.primary);
  const railPrimary = visiblePrimary.slice(0, RAIL_MAX_PRIMARY);
  const railPrimaryIds = new Set(railPrimary.map((tool) => tool.id));
  const spilledPrimary = visiblePrimary
    .slice(RAIL_MAX_PRIMARY)
    .filter((tool) => !railPrimaryIds.has(tool.id));
  const spilledIds = new Set(spilledPrimary.map((tool) => tool.id));
  const seen = new Set<string>([...railPrimaryIds, ...spilledIds]);
  const overflow = filterToolsByCapability(group.overflow).filter((tool) => {
    if (seen.has(tool.id)) return false;
    seen.add(tool.id);
    return true;
  });
  return [...spilledPrimary, ...overflow];
}

/**
 * Returns true when a context has any overflow tools (after capability
 * filtering). Used by the rail to decide whether to render the "More"
 * button.
 */
export function hasOverflow(
  context: ToolContext,
  groups: ToolGroup[],
): boolean {
  return getOverflowTools(context, groups).length > 0;
}

// ── Active-state derivation ──────────────────────────────────────────
// Determines whether a tool should show its active/selected state based on
// the current composition context. This is a pure function — the rail calls
// it to resolve `active` for each tool before rendering.

/**
 * A snapshot of the current composition state used to derive tool active
 * states. All fields are optional; missing fields default to inactive.
 */
export interface CompositionContext {
  /** Whether any effect is applied to the current composition (effect stack non-empty). */
  hasEffects?: boolean;
  /** Whether a mask/cutout is attached to the current layer. */
  hasMask?: boolean;
  /** Current audio volume (0 = muted). */
  volume?: number;
  /** Whether the safe-zone overlay is visible. */
  safeZoneVisible?: boolean;
  /** Whether the grid overlay is visible. */
  gridVisible?: boolean;
  /** Whether the flash/torch is on. */
  flashOn?: boolean;
  /** The id of the currently active tool (if any tool is explicitly active). */
  activeToolId?: string;
  // ── Interactive sticker presence flags ──
  hasMusic?: boolean;
  hasCountdown?: boolean;
  hasQuiz?: boolean;
  hasQuestion?: boolean;
  hasEmojiSlider?: boolean;
  hasLink?: boolean;
  hasLocation?: boolean;
  hasHashtag?: boolean;
  hasVote?: boolean;
  hasDraw?: boolean;
  hasGif?: boolean;
  // ── Mode-persistent surface flags ──
  // Unlike the presence flags above (which describe what the composition
  // contains), these describe which editing mode/surface is currently
  // open. A tool that owns the open mode renders its selected state so
  // the rail reads as a mode indicator, not just an action launcher.
  /** The freehand draw workspace is open. */
  drawMode?: boolean;
  /** The crop editor is open for the selected media. */
  cropMode?: boolean;
  /** The cutout (segmentation) preview is open for the selected media. */
  cutoutPreview?: boolean;
  /**
   * Explicit tool-session lifecycle states, keyed by tool id — the D2
   * migration of "every tool is a state machine". When a tool's session is
   * present here it supersedes both the authored `active` boolean and the
   * composition-context derivation: the rail then renders selection from
   * `isToolSelected(state)` and vetoes a second press while the session is
   * manipulating (Snap mid-dragging no-op semantics). Tools without an
   * entry keep the legacy derivation until their migration lands.
   */
  toolSessions?: Readonly<Record<string, ToolSessionState>>;
}

/**
 * Derives whether a tool should show its active/selected state from the
 * current composition context.
 *
 * Mapping:
 *   - effects  → active when effect stack is non-empty
 *   - cutout   → active when a mask is attached or the cutout preview is open
 *   - mute     → active when volume is 0
 *   - safe-zone → active while visible
 *   - grid     → active while visible
 *   - flash    → active while on
 *   - draw     → active when a draw layer exists or the draw workspace is open
 *   - crop     → active while the crop editor is open
 *   - any tool → active when its id matches `activeToolId`
 *
 * Tools that don't match any of the above default to inactive.
 */
export function deriveToolActiveState(
  toolId: string,
  ctx: CompositionContext,
): boolean {
  // Explicit tool-session lifecycle states take precedence over every
  // derived flag (D2): a tool whose session exists renders selection from
  // the machine, not from booleans. `manipulating` counts as selected;
  // `idle` falls through to the legacy derivation so a tool that has only
  // ever been armed-and-disarmed still reads truthfully.
  const sessionState = ctx.toolSessions?.[toolId];
  if (sessionState !== undefined && sessionState !== 'idle') {
    return isToolSelected(sessionState);
  }
  // Explicit active tool id takes precedence.
  if (ctx.activeToolId !== undefined && toolId === ctx.activeToolId) {
    return true;
  }

  switch (toolId) {
    case 'effects':
    case 'effect':
      return ctx.hasEffects === true;
    case 'cutout':
    case 'mask':
      return ctx.hasMask === true || ctx.cutoutPreview === true;
    case 'mute':
    case 'audio-mute':
      return ctx.volume === 0;
    case 'safe-zone':
      return ctx.safeZoneVisible === true;
    case 'grid':
      return ctx.gridVisible === true;
    case 'flash':
    case 'torch':
      return ctx.flashOn === true;
    case 'music':
      return ctx.hasMusic === true;
    case 'countdown':
      return ctx.hasCountdown === true;
    case 'quiz':
      return ctx.hasQuiz === true;
    case 'question':
      return ctx.hasQuestion === true;
    case 'emojiSlider':
      return ctx.hasEmojiSlider === true;
    case 'link':
      return ctx.hasLink === true;
    case 'location':
      return ctx.hasLocation === true;
    case 'hashtag':
      return ctx.hasHashtag === true;
    case 'vote':
      return ctx.hasVote === true;
    case 'draw':
      return ctx.hasDraw === true || ctx.drawMode === true;
    case 'gif':
      return ctx.hasGif === true;
    case 'crop':
      return ctx.cropMode === true;
    default:
      return false;
  }
}
