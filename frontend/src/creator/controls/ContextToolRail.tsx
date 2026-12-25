/**
 * ContextToolRail — horizontal, context-sensitive tool rail for the
 * creator department (Poster/Look composers). Adapts its visible tool
 * set based on the active ToolContext. Up to 4 primary actions are
 * visible; additional tools are revealed under a trailing "More" button.
 *
 * The rail no longer builds its grammar from positional array slices.
 * `buildRailContract` resolves one declared mode + group + item descriptors;
 * this component only maps those cells to ONE button renderer. Every cell
 * carries one selected state that feeds shape, accent and accessibility.
 *
 * Context labels keep tools recognizable. More stays outside the scroll strip.
 */
import React, { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, View, Text, type ViewStyle } from 'react-native';
import { Space } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ScrimChrome } from '../shared/scrimChrome';
import { CORE_TOKENS } from '../../theme/coreTokens.generated';
import { CreatorToolButton } from './CreatorToolButton';
import { buildRailContract, type RailCell } from './railContract';
import {
  RAIL_MAX_PRIMARY,
  deriveToolActiveState,
  getToolsForContext,
  type CompositionContext,
  type ToolContext,
  type ToolDefinition,
  type ToolGroup,
} from '../core/toolRegistry';
import type { ToolSessionState } from '../core/toolLifecycle';
import { isToolSelected } from '../core/toolLifecycle';
import { usePinnedTools } from '../core/personalization/usePinnedTools';
import { TypographyV2 } from '../../theme/typography.v2';
import { FontFamily } from '../../theme/fontFamily';

// ── Props ───────────────────────────────────────────────────────────

export interface ContextToolRailProps {
  /** The active context — determines which tool group is rendered. */
  context: ToolContext;
  /** Registered tool groups. The rail resolves the active context from here. */
  groups: ToolGroup[];
  /** Called when the "More" overflow button is pressed. */
  onOverflowPress?: () => void;
  /** Optional style override for the rail container. */
  style?: ViewStyle;
  /**
   * Optional cap on visible rail cells. May tighten the rail below
   * RAIL_MAX_PRIMARY; values above it are clamped to the shared ceiling
   * so both composers keep the same maximum density (pinned promotion
   * included).
   */
  primaryLimit?: number;
  /**
   * Optional composition context for deriving active states of persistent
   * tools (effects, cutout/mask, drawMode, cropMode, mute).
   */
  compositionContext?: CompositionContext;
  /**
   * D2 — explicit tool-session lifecycle states keyed by tool id. When a
   * tool's session is present it supersedes the composition-context
   * derivation for selection and adds the press veto while manipulating.
   */
  toolSessions?: Readonly<Record<string, ToolSessionState>>;
  /** Custom selection resolver, overriding the default derivation. */
  resolveSelected?: (tool: ToolDefinition) => boolean;
}

// ── Constants ───────────────────────────────────────────────────────

/** Badge diameter — sized to the meta line box the count now renders in. */
const BADGE_SIZE = 16;

// ── Single tool button ──────────────────────────────────────────────
// One renderer for every rail cell. The cell carries the declared mode,
// group, lane and selected state; this component never reconstructs any of
// them from the tool's position in an array. Extracted as a memo component
// so each tool owns its own press state without re-rendering siblings.

interface RailToolButtonProps {
  cell: RailCell;
  /** Spoken clarification that a promoted cell is pinned (localised at rail). */
  pinnedHint?: string;
  /** Called after the tool is pressed — used to record usage for personalization. */
  onToolUsed?: (toolId: string) => void;
}

const RailToolButton = React.memo(function RailToolButton({
  cell,
  pinnedHint,
  onToolUsed,
}: RailToolButtonProps) {
  const { tool, pinned, selected, pressVetoed } = cell;

  const handlePress = useCallback(() => {
    if (tool.disabled || tool.busy) return;
    // D2 lifecycle veto: while the tool's session is manipulating, a second
    // press must not re-arm or open a competing surface mid-edit (Snap's
    // "onTapPlayButton no-op due to mid-dragging" semantics). The cell
    // carries the derived flag so this handler never reconstructs state.
    if (pressVetoed) return;
    tool.onPress();
    // Record usage for personalization (pinning / recent tools).
    // Fire-and-forget — the hook persists asynchronously.
    if (onToolUsed) onToolUsed(tool.id);
  }, [tool, pressVetoed, onToolUsed]);

  // The pin dot is a status marker, never a press target. Announce what it
  // means so a promotion is not a silent, "dead" visual to a screen reader.
  const hint = pinned
    ? [tool.accessibilityHint, pinnedHint].filter(Boolean).join(' ')
    : tool.accessibilityHint;

  return (
    <View style={styles.toolBtnWrap}>
      <CreatorToolButton
        testID={`creator-rail-cell-${tool.id}`}
        glyph={tool.glyph}
        icon={tool.glyph ? undefined : tool.icon}
        label={tool.label}
        active={selected}
        pinned={pinned}
        disabled={tool.disabled}
        loading={tool.busy}
        onPress={handlePress}
        accessibilityLabel={tool.accessibilityLabel}
        accessibilityHint={hint}
      />
      {/* Badge — rendered as an overlay since CreatorToolButton doesn't
          include badge support (badges are rail-specific). */}
      {tool.badge !== undefined && tool.badge !== null && !tool.disabled && (
        <View style={styles.badgeOverlay}>
          <Badge badge={tool.badge} />
        </View>
      )}
    </View>
  );
});

// ── Badge (small count overlay) ─────────────────────────────────────

interface BadgeProps {
  badge: number | string;
  testID?: string;
}

function Badge({ badge, testID }: BadgeProps) {
  // One chip grammar for the whole rail. The rail floats over media on an
  // always-dark scrim (PosterToolRailDock), so the count chip uses the fixed
  // scrim chip + static scrim ink — the same treatment MoreCount uses. It must
  // not read colors.brand/textInverse: those flip with the app theme and would
  // render a near-black chip in light mode or warm-white-on-white in dark mode
  // over the viewfinder.
  return (
    <View testID={testID} style={[styles.badge, { backgroundColor: ScrimChrome.chip }]}>
      <Text
        style={[styles.badgeText, { color: CORE_TOKENS.color.dark.scrimTextPrimary }]}
        numberOfLines={1}
      >
        {badge}
      </Text>
    </View>
  );
}

// Count marker for More. The editor canvas is a dark room in both themes, so
// this marker uses the shared on-media scrim chip + the static dark scrim ink
// token instead of a themed hook: the rail stays transparent and the marker
// is independent of any surrounding ThemeProvider.
function MoreCount({ count }: { count: number }) {
  return (
    <View style={styles.badgeOverlay}>
      <View
        testID="creator-more-count"
        style={[styles.badge, { backgroundColor: ScrimChrome.chip }]}
      >
        <Text
          style={[styles.badgeText, { color: CORE_TOKENS.color.dark.scrimTextPrimary }]}
          numberOfLines={1}
        >
          {count}
        </Text>
      </View>
    </View>
  );
}

// ── "More" overflow button ──────────────────────────────────────────

interface MoreButtonProps {
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint: string;
  /** Number of tools revealed by More; marker appears only when > 0. */
  count: number;
}

const MoreButton = React.memo(function MoreButton({
  onPress,
  accessibilityLabel,
  accessibilityHint,
  count,
}: MoreButtonProps) {
  // The overflow "more" dot stays icon-only and transparent like every other
  // cell. Discoverability comes from a small count marker (the same badge
  // grammar the rail already uses) plus an a11y hint that names a tool More
  // will reveal — no second interaction band, no persistent filled chrome.
  return (
    <View style={styles.toolBtnWrap}>
      <CreatorToolButton
        testID="creator-rail-more"
        icon="ellipsis-horizontal"
        onPress={onPress}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
      />
      {count > 0 && <MoreCount count={count} />}
    </View>
  );
});

// ── ContextToolRail ─────────────────────────────────────────────────

export type ContextToolRailModel = ReturnType<typeof useContextToolRailModel>;

export function useContextToolRailModel({
  context,
  groups,
  primaryLimit = RAIL_MAX_PRIMARY,
  compositionContext,
  toolSessions,
  resolveSelected,
}: Pick<ContextToolRailProps, 'context' | 'groups' | 'primaryLimit' | 'compositionContext' | 'toolSessions' | 'resolveSelected'>) {
  const { pinned, recordUse, maxPinned, loading, loadFailed, reload, setToolPinned } = usePinnedTools();

  // RAIL_MAX_PRIMARY is the shared ceiling for every composer — a caller
  // may tighten the rail below it but never widen it. Look passes
  // Infinity so its injected rail items don't silently overflow the
  // strip; the clamp keeps pinned promotion inside the same budget the
  // registry already enforces for context tools.
  const effectivePrimaryLimit = Math.min(primaryLimit, RAIL_MAX_PRIMARY);

  // One declared contract owns mode, group, lanes, selected state, the
  // visible-cell cap and the overflow set. The component holds no parallel
  // copy of any of those decisions.
  const pinnedToolIds = useMemo(
    () => new Set(pinned.map((p) => p.toolId)),
    [pinned],
  );

  const selectedResolver = useMemo(() => {
    if (resolveSelected) return resolveSelected;
    // D2: an explicit tool-session map is the primary source — a tool whose
    // session exists renders selection from the machine. The composition
    // context remains the fallback for tools without a session.
    if (toolSessions && Object.keys(toolSessions).length > 0) {
      return (tool: ToolDefinition) => {
        const state = toolSessions[tool.id];
        if (state !== undefined && state !== 'idle') return isToolSelected(state);
        return tool.active === true
          || (compositionContext ? deriveToolActiveState(tool.id, compositionContext) : false);
      };
    }
    if (compositionContext) {
      return (tool: ToolDefinition) =>
        tool.active === true || deriveToolActiveState(tool.id, compositionContext);
    }
    return undefined;
  }, [resolveSelected, compositionContext, toolSessions]);

  const contract = useMemo(
    () => buildRailContract({
      context,
      groups,
      pinnedToolIds,
      primaryLimit: effectivePrimaryLimit,
      resolveSelected: selectedResolver,
    }),
    [context, groups, pinnedToolIds, effectivePrimaryLimit, selectedResolver],
  );

  // Record tool usage for personalization. Fire-and-forget — the hook
  // persists to AsyncStorage asynchronously.
  const handleToolUsed = useCallback((toolId: string) => {
    void recordUse(toolId);
  }, [recordUse]);

  const shortcutChoices = useMemo(() => {
    const availableTools = getToolsForContext(context, groups);
    const availableIds = new Set<string>();
    const choices: Array<{
      id: string;
      label?: string;
      icon?: string;
      glyph?: ToolDefinition['glyph'];
      canPin: boolean;
    }> = [];

    for (const tool of availableTools) {
      if (tool.disabled) continue;
      if (tool.glyph === 'delete') continue;
      if (tool.id === 'delete' || tool.id.endsWith('-delete')) continue;

      if (!availableIds.has(tool.id)) {
        availableIds.add(tool.id);
        choices.push({
          id: tool.id,
          label: tool.label,
          icon: tool.icon,
          glyph: tool.glyph,
          canPin: true,
        });
      }
    }

    const allToolDefs = groups.flatMap((group) => [...group.primary, ...group.overflow]);
    for (const pinnedId of pinnedToolIds) {
      if (availableIds.has(pinnedId)) continue;

      const toolDef = allToolDefs.find((t) => t.id === pinnedId);
      if (toolDef) {
        choices.push({
          id: toolDef.id,
          label: toolDef.label,
          icon: toolDef.icon,
          glyph: toolDef.glyph,
          canPin: false,
        });
      } else {
        choices.push({ id: pinnedId, canPin: false });
      }
    }

    return choices;
  }, [context, groups, pinnedToolIds]);

  return {
    contract,
    pinnedToolIds,
    recordUse: handleToolUsed,
    shortcuts: {
      choices: shortcutChoices,
      pinnedIds: pinnedToolIds,
      maxPinned,
      loading,
      loadFailed,
      reload,
      setPinned: setToolPinned,
    },
  };
}

export function ContextToolRail({
  context,
  groups,
  onOverflowPress,
  style,
  primaryLimit = RAIL_MAX_PRIMARY,
  compositionContext,
  toolSessions,
  resolveSelected,
}: ContextToolRailProps) {
  const model = useContextToolRailModel({
    context,
    groups,
    primaryLimit,
    compositionContext,
    toolSessions,
    resolveSelected,
  });

  return (
    <ResolvedContextToolRail
      model={model}
      onOverflowPress={onOverflowPress}
      style={style}
    />
  );
}

export function ResolvedContextToolRail({
  model,
  onOverflowPress,
  style,
  moreSummary,
}: {
  model: ContextToolRailModel;
  onOverflowPress?: () => void;
  style?: ViewStyle;
  moreSummary?: { count: number; firstLabel?: string };
}) {
  const { t } = useAppTranslation('creator');
  const { contract, recordUse } = model;

  // The pin dot is a status marker, not a button. Give screen-reader users
  // the same truthful promotion signal sighted users get from the dot.
  const pinnedHint = t('composer.pinnedToolHint', {
    defaultValue: 'Pinned tool, promoted to the front of the rail.',
  });

  // More's a11y hint keeps the existing key and appends the first tool the
  // sheet will actually reveal. No new catalogue key is introduced here:
  // tool labels are the already-translated names used in the sheet itself.
  const baseMoreHint = t('composer.moreOptionsHint');
  const firstLabel = moreSummary ? moreSummary.firstLabel : contract.firstOverflowLabel;
  const moreHint = firstLabel
    ? `${baseMoreHint} ${firstLabel}`
    : baseMoreHint;

  const hasSeparator =
    contract.primaryCells.length > 0 && contract.secondaryCells.length > 0;
  return (
    <View
      style={[styles.rail, style]}
      accessibilityRole="toolbar"
      accessibilityLabel={t('composer.toolRail')}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.toolStrip}
        contentContainerStyle={styles.railContent}
        accessibilityHint={t('composer.toolRailBottomHint')}
      >
        {contract.primaryCells.map((cell) => (
          <RailToolButton
            key={cell.id}
            cell={cell}
            pinnedHint={pinnedHint}
            onToolUsed={recordUse}
          />
        ))}
        {hasSeparator && <View style={styles.separator} />}
        {contract.secondaryCells.map((cell) => (
          <RailToolButton
            key={cell.id}
            cell={cell}
            pinnedHint={pinnedHint}
            onToolUsed={recordUse}
          />
        ))}
      </ScrollView>
      {onOverflowPress && (
        <MoreButton
          onPress={onOverflowPress}
          accessibilityLabel={t('composer.moreOptions')}
          accessibilityHint={moreHint}
          count={moreSummary?.count ?? contract.overflowCount}
        />
      )}
    </View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // ── Rail container ──
  // Transparent background — no card, no border, no glass (per spec).
  rail: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: Space.xs,
  },
  toolStrip: {
    flex: 1,
    minWidth: 0,
  },
  railContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs, // 4pt between tools
    paddingVertical: Space.xs,
  },
  // ── Tool button wrapper ──
  // CreatorToolButton provides its own 48pt hit target; this wrapper
  // positions the optional badge overlay relative to the button.
  toolBtnWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    // Cells live in a horizontal ScrollView: never compress them, or a
    // grown label gets squeezed back into truncation inside the rail.
    flexShrink: 0,
  },
  // ── Primary/secondary separator ──
  // A hairline vertical divider between the two declared lanes. Communicates
  // hierarchy without decorative chrome.
  separator: {
    width: StyleSheet.hairlineWidth,
    backgroundColor: ScrimChrome.hairline,
    height: Space.lg, // 24pt — spans the tool button visual height
    marginHorizontal: Space.xs, // 4pt — matches inter-tool gap
  },
  // ── Badge overlay ──
  // Positioned at the top-right corner of the tool button.
  badgeOverlay: {
    position: 'absolute',
    top: 2,
    right: 2,
    zIndex: 1,
  },
  // ── Badge ──
  badge: {
    minWidth: BADGE_SIZE,
    height: BADGE_SIZE,
    borderRadius: BADGE_SIZE / 2,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    // Badge counts are UI text — they take the smallest type rung (meta,
    // 12pt) rather than a sub-floor literal. The 600 weight rides the face
    // token, matching how the theme's weight authorities resolve. No
    // letterSpacing: tracking belongs to sentence-case meta copy and
    // would space the digits apart inside the pill.
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    textAlign: 'center',
  },
});

export default ContextToolRail;
