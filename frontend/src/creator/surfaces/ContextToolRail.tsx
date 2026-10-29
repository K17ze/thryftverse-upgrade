/**
 * ContextToolRail — horizontal, context-sensitive tool rail for the
 * creator department (Poster/Look composers). Adapts its visible tool
 * set based on the active ToolContext. Up to 4 primary actions are
 * visible; additional tools are revealed under a trailing "More" button.
 *
 * Icon-only, like the reference composer rails it mirrors: the Snap
 * capture-review column (.flagship/oct13-snapchat/04-capture-review.xml)
 * carries glyphs with no captions — labels live only inside the expanded
 * tool drawer (our overflow sheet), and accessible names ride on
 * `accessibilityLabel` instead. Same grammar as LookEdgeToolRail.
 */

import React, { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, View, Text, type ViewStyle } from 'react-native';

import { Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ScrimChrome } from '../shared/scrimChrome';
import {
  CreatorToolButton,
  type SelectedStyle,
} from '../controls/CreatorToolButton';
import {
  getPrimaryTools,
  getOverflowTools,
  hasOverflow,
  type ToolContext,
  type ToolDefinition,
  type ToolGroup,
} from '../core/toolRegistry';
import { usePinnedTools } from '../core/personalization/usePinnedTools';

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
}

// ── Constants ───────────────────────────────────────────────────────

/** Maximum primary tools before overflow — context determines actual count. */
const MAX_PRIMARY = 4;
/** Badge diameter. */
const BADGE_SIZE = 16;
/** Badge text size. */
const BADGE_FONT_SIZE = 10;

// ── Single tool button ──────────────────────────────────────────────
// Wraps CreatorToolButton, wiring the tool definition's active state,
// selectedStyle, glyph/icon, and label. Extracted as a memo component so
// each tool owns its own press state without re-rendering siblings.

interface RailToolButtonProps {
  tool: ToolDefinition;
  /** Called after the tool is pressed — used to record usage for personalization. */
  onToolUsed?: (toolId: string) => void;
}

const RailToolButton = React.memo(function RailToolButton({
  tool,
  onToolUsed,
}: RailToolButtonProps) {
  const handlePress = useCallback(() => {
    if (tool.disabled) return;
    tool.onPress();
    // Record usage for personalization (pinning / recent tools).
    // Fire-and-forget — the hook persists asynchronously.
    if (onToolUsed) onToolUsed(tool.id);
  }, [tool, onToolUsed]);

  // Icon-only — the reference rail grammar carries no labels on the rail
  // itself (04-capture-review.xml: captions exist only inside the expanded
  // tool drawer). The tool's accessible name rides on `accessibilityLabel`;
  // `tool.label` still labels the row in the overflow sheet.

  // Resolve the selected style — default to 'fill' (backplate) per spec.
  const selectedStyle: SelectedStyle = tool.selectedStyle ?? 'fill';

  return (
    <View style={styles.toolBtnWrap}>
      <CreatorToolButton
        glyph={tool.glyph}
        icon={tool.glyph ? undefined : tool.icon}
        active={tool.active}
        selectedStyle={selectedStyle}
        disabled={tool.disabled}
        onPress={handlePress}
        accessibilityLabel={tool.accessibilityLabel}
        accessibilityHint={tool.accessibilityHint}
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
}

function Badge({ badge }: BadgeProps) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.badge, { backgroundColor: colors.brand }]}>
      <Text
        style={[styles.badgeText, { color: colors.textInverse }]}
        numberOfLines={1}
      >
        {badge}
      </Text>
    </View>
  );
}

// ── "More" overflow button ──────────────────────────────────────────

interface MoreButtonProps {
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint: string;
}

const MoreButton = React.memo(function MoreButton({
  onPress,
  accessibilityLabel,
  accessibilityHint,
}: MoreButtonProps) {
  // The overflow "more" dot — icon-only like every other cell on the rail.
  return (
    <CreatorToolButton
      icon="ellipsis-horizontal"
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    />
  );
});

// ── ContextToolRail ─────────────────────────────────────────────────

export function ContextToolRail({
  context,
  groups,
  onOverflowPress,
  style,
}: ContextToolRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const { pinned, recordUse } = usePinnedTools();

  // Resolve the active tool set from the registry.
  const contextPrimaryTools = useMemo(
    () => getPrimaryTools(context, groups).slice(0, MAX_PRIMARY),
    [context, groups],
  );
  const overflowTools = useMemo(
    () => getOverflowTools(context, groups),
    [context, groups],
  );
  const showMore = useMemo(
    () => overflowTools.length > 0 || hasOverflow(context, groups),
    [overflowTools.length, context, groups],
  );

  // ── Pinned tools personalization (Phase 9) ────────────────────────
  // Pinned tools from the personalization store are surfaced at the front
  // of the rail, ahead of the context-default tools. Only pinned tools
  // that exist in the current context (primary or overflow) are shown —
  // we never surface a pinned tool that isn't available in this context.
  const pinnedTools = useMemo(() => {
    if (pinned.length === 0) return [];
    // Resolve pinned tool ids to their ToolDefinitions from the current
    // context. A pinned tool that isn't available in this context is
    // skipped (it remains pinned for contexts where it is available).
    const resolved: ToolDefinition[] = [];
    for (const p of pinned) {
      const tool = contextPrimaryTools.find((t) => t.id === p.toolId)
        ?? overflowTools.find((t) => t.id === p.toolId);
      if (tool) resolved.push(tool);
    }
    return resolved;
  }, [pinned, contextPrimaryTools, overflowTools]);

  // De-duplicate: pinned tools appear at the front, then context tools
  // that aren't already pinned fill the remaining slots up to MAX_PRIMARY.
  const primaryTools = useMemo(() => {
    const pinnedIds = new Set(pinnedTools.map((t) => t.id));
    const remaining = contextPrimaryTools.filter((t) => !pinnedIds.has(t.id));
    const combined = [...pinnedTools, ...remaining];
    return combined.slice(0, MAX_PRIMARY);
  }, [pinnedTools, contextPrimaryTools]);

  // Record tool usage for personalization. Fire-and-forget — the hook
  // persists to AsyncStorage asynchronously.
  const handleToolUsed = useCallback((toolId: string) => {
    void recordUse(toolId);
  }, [recordUse]);

  // Colors are resolved inside CreatorToolButton (theme-aware).
  // Active state is driven by `tool.active` and `tool.selectedStyle`.

  const handleOverflow = useCallback(() => {
    if (onOverflowPress) {
      onOverflowPress();
    }
  }, [onOverflowPress]);

  // Split primary tools into weighted primary and secondary groups.
  // A hairline separator is rendered between the two when both exist,
  // giving the rail a clear visual hierarchy without decorative chrome.
  const { weightedPrimary, weightedSecondary } = useMemo(() => {
    const primary: ToolDefinition[] = [];
    const secondary: ToolDefinition[] = [];
    for (const tool of primaryTools) {
      if (tool.weight === 'primary') primary.push(tool);
      else secondary.push(tool);
    }
    return { weightedPrimary: primary, weightedSecondary: secondary };
  }, [primaryTools]);

  const hasSeparator = weightedPrimary.length > 0 && weightedSecondary.length > 0;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.rail, style]}
      contentContainerStyle={styles.railContent}
      accessibilityRole="toolbar"
      accessibilityLabel={t('composer.toolRail')}
      accessibilityHint={t('composer.toolRailBottomHint')}
    >
      {weightedPrimary.map((tool) => (
        <RailToolButton
          key={tool.id}
          tool={tool}
          onToolUsed={handleToolUsed}
        />
      ))}
      {hasSeparator && <View style={[styles.separator, { backgroundColor: ScrimChrome.hairline }]} />}
      {weightedSecondary.map((tool) => (
        <RailToolButton
          key={tool.id}
          tool={tool}
          onToolUsed={handleToolUsed}
        />
      ))}
      {showMore && (
        <MoreButton
          onPress={handleOverflow}
          accessibilityLabel={t('composer.moreOptions')}
          accessibilityHint={t('composer.moreOptionsHint')}
        />
      )}
    </ScrollView>
  );
}

// ── Styles ──────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // ── Rail container ──
  // Transparent background — no card, no border, no glass (per spec).
  rail: {
    // Transparent by default; callers may override via `style` prop.
  },
  railContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md, // 16pt horizontal padding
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
  },
  // ── Primary/secondary separator ──
  // A hairline vertical divider between weighted-primary and weighted-
  // secondary tools. Communicates hierarchy without decorative chrome.
  separator: {
    width: StyleSheet.hairlineWidth,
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
    fontSize: BADGE_FONT_SIZE,
    fontWeight: '600',
    lineHeight: BADGE_FONT_SIZE + 2,
    textAlign: 'center',
  },
});

export default ContextToolRail;
