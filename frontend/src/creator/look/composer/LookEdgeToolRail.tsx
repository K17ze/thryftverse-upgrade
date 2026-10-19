/**
 * LookEdgeToolRail — the vertical right-edge tool rail of the Look composer.
 *
 * Geometry and composition are read off the shipping Snapchat editor rather
 * than invented: `.flagship/oct13-snapchat/04-capture-review.xml` (a
 * uiautomator dump of the preview screen, 1080×2254 px ≈ 411dp wide) shows a
 * uniform icon-only column pinned to the right edge —
 *
 *   cells        x=[955,1049]  → ~11dp right inset, ~34dp glyph box
 *   pitch        132px          → ~48dp between cell origins
 *   order        caption → draw → sticker → scissors → music → lenses →
 *                enhance → magic-eraser → attachment → crop → timer
 *   labels       none — labels only exist inside the expanded tool drawer
 *                (03-toolrail.xml tile captions: MENTION, SOUNDS, QUESTION…)
 *
 * Against the horizontal ContextToolRail this replaces for Look:
 *   - icon-only cells (the rail carries no labels; accessible names carry
 *     the meaning for TalkBack instead)
 *   - a uniform column — no primary/secondary separator; the evidence shows
 *     identical pitch and treatment top to bottom
 *   - a trailing "More" cell anchors the column's foot
 *   - a right-edge scrim (Scrim.edge grammar) keeps white glyphs legible
 *     over bright media instead of per-glyph shadows
 *
 * Pinned tools keep parity with ContextToolRail: a tool the user pinned is
 * surfaced at the top of the column ahead of the context defaults, and every
 * press records usage. Tools resolve through the same registry selectors
 * (getPrimaryTools / getOverflowTools / hasOverflow), so capability gating
 * and group authorship behave identically to the bottom rail.
 */

import React, { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, View, Text, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, { type useAnimatedStyle } from 'react-native-reanimated';

import { Scrim, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CreatorToolButton, type SelectedStyle } from '../../controls/CreatorToolButton';
import {
  getPrimaryTools,
  getOverflowTools,
  hasOverflow,
  type ToolContext,
  type ToolDefinition,
  type ToolGroup,
} from '../../core/toolRegistry';
import { usePinnedTools } from '../../core/personalization/usePinnedTools';

// ── Geometry (evidence: 04-capture-review.xml) ────────────────────────

/** Right inset between the cell edge and the screen edge — 31px ≈ 11–12dp. */
const RAIL_EDGE_INSET = Space.smMd;
/** Width of the scrim band behind the column: cell + inset + a small fade. */
const RAIL_BAND_WIDTH = 48 + RAIL_EDGE_INSET + Space.md;
/** Badge diameter (same overlay grammar as ContextToolRail). */
const BADGE_SIZE = 16;
const BADGE_FONT_SIZE = 10;

// ── Props ───────────────────────────────────────────────────────────

export interface LookEdgeToolRailProps {
  /** The active context — determines which tool group is rendered. */
  context: ToolContext;
  /** Registered tool groups. The rail resolves the active context from here. */
  groups: ToolGroup[];
  /** Called when the trailing "More" cell is pressed. */
  onOverflowPress?: () => void;
  /** Clearance above the column (status bar + top bar). */
  topInset: number;
  /** Clearance below the column (safe area + any bottom content). */
  bottomInset: number;
  /** Ignore touches while a layer is being manipulated. */
  isManipulating: boolean;
  /** Shared chrome-recede animated opacity. */
  chromeFadeStyle: ReturnType<typeof useAnimatedStyle>;
  /** Optional container style override. */
  style?: StyleProp<ViewStyle>;
}

// ── Single rail cell ────────────────────────────────────────────────
// Icon-only CreatorToolButton — identical press feedback, glyph family and
// active treatment to the bottom rail; the label is simply never passed.

interface RailCellProps {
  tool: ToolDefinition;
  onToolUsed: (toolId: string) => void;
}

const RailCell = React.memo(function RailCell({ tool, onToolUsed }: RailCellProps) {
  const handlePress = useCallback(() => {
    if (tool.disabled) return;
    tool.onPress();
    onToolUsed(tool.id);
  }, [tool, onToolUsed]);

  const selectedStyle: SelectedStyle = tool.selectedStyle ?? 'fill';

  return (
    <View style={styles.cellWrap}>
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
      {tool.badge !== undefined && tool.badge !== null && !tool.disabled && (
        <View style={styles.badgeOverlay} pointerEvents="none">
          <Badge badge={tool.badge} />
        </View>
      )}
    </View>
  );
});

// ── Badge (small count overlay, same grammar as ContextToolRail) ────

function Badge({ badge }: { badge: number | string }) {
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

// ── LookEdgeToolRail ────────────────────────────────────────────────

export function LookEdgeToolRail({
  context,
  groups,
  onOverflowPress,
  topInset,
  bottomInset,
  isManipulating,
  chromeFadeStyle,
  style,
}: LookEdgeToolRailProps) {
  const { t } = useAppTranslation('creator');
  const { pinned, recordUse } = usePinnedTools();

  const contextPrimaryTools = useMemo(
    () => getPrimaryTools(context, groups),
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

  // Pinned tools lead the column (same parity rule as ContextToolRail):
  // only pins that exist in the current context are surfaced, and the
  // remaining context primaries dedupe behind them.
  const primaryTools = useMemo(() => {
    if (pinned.length === 0) return contextPrimaryTools;
    const resolved: ToolDefinition[] = [];
    for (const p of pinned) {
      const tool = contextPrimaryTools.find((t) => t.id === p.toolId)
        ?? overflowTools.find((t) => t.id === p.toolId);
      if (tool) resolved.push(tool);
    }
    const pinnedIds = new Set(resolved.map((t) => t.id));
    return [...resolved, ...contextPrimaryTools.filter((t) => !pinnedIds.has(t.id))];
  }, [pinned, contextPrimaryTools, overflowTools]);

  const handleToolUsed = useCallback((toolId: string) => {
    void recordUse(toolId);
  }, [recordUse]);

  return (
    <Reanimated.View
      style={[
        styles.overlay,
        { paddingTop: topInset, paddingBottom: bottomInset },
        chromeFadeStyle,
        style,
      ]}
      pointerEvents={isManipulating ? 'none' : 'box-none'}
    >
      {/* Right-edge scrim band — Scrim.edge grammar keeps the white glyphs
          legible over bright media without per-glyph shadows or plates. */}
      <LinearGradient
        colors={['transparent', Scrim.edge.colors[0]]}
        locations={[0, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={styles.scrimBand}
        pointerEvents="none"
      />
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.column}
        accessibilityRole="toolbar"
        accessibilityLabel={t('composer.toolRail')}
        accessibilityHint={t('composer.toolRailHint')}
      >
        {primaryTools.map((tool) => (
          <RailCell key={tool.id} tool={tool} onToolUsed={handleToolUsed} />
        ))}
        {showMore && (
          <CreatorToolButton
            icon="ellipsis-horizontal"
            onPress={onOverflowPress}
            accessibilityLabel={t('composer.moreOptions')}
            accessibilityHint={t('composer.moreOptionsHint')}
          />
        )}
      </ScrollView>
    </Reanimated.View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // Full-height box-none overlay: only the right band takes touches.
  // (StyleSheet.absoluteFillObject is not in the react-native-web type
  // surface used by the test harness — spell it out.)
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: 90,
  },
  scrimBand: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: RAIL_BAND_WIDTH,
  },
  scroll: {
    flexGrow: 0,
    width: RAIL_BAND_WIDTH,
  },
  column: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'flex-end',
    paddingRight: RAIL_EDGE_INSET,
  },
  cellWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeOverlay: {
    position: 'absolute',
    top: 2,
    right: 2,
    zIndex: 1,
  },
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

export default LookEdgeToolRail;
